// 外部发券申请单：外部系统（自由行申报台）提单 → 管理员人工审批 → 逐条建票
// 开放接口（X-API-Key，scope=request）：提单 / 查单 / 超时找回 / 撤单
// 管理端接口（管理员 JWT）：列表 / 详情 / 审批（整批或勾选，多轮）/ 驳回 / 重试失败项
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { requireAuth, resolveApiKey } = require('../auth');
const { asyncHandler, HttpError, newTicketData, parseIntSafe } = require('../utils');
const { padSeq } = require('./tickets');
const { sweepArchived } = require('./events');

const openRouter = express.Router();
const adminRouter = express.Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERSON_KEY_RE = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_ITEMS = 2000;

// external_ref：报名 id + 人员标识 + 日期，保证同一人同一天不重复出票
function externalRef(item) {
  return `${item.application_id}:${item.person_key}:${item.date}`;
}

function newRequestNo() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `TR-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function findRequest(where, params) {
  return db.one(`SELECT * FROM ticket_requests WHERE ${where}`, params);
}

// 明细 + 已出票的票数据（供外部系统展示二维码 / 核销）
async function loadItems(requestId) {
  return db.query(
    `SELECT i.id, i.application_id, i.person_key, i.holder_name, i.type_id, i.type_name, i.date,
       i.status, i.ticket_id, i.ticket_number, i.error, i.reviewed_at,
       CASE WHEN i.status = 'issued' THEN t.ticket_data ELSE NULL END AS ticket_data
     FROM ticket_request_items i LEFT JOIN tickets t ON i.ticket_id = t.id
     WHERE i.request_id = ? ORDER BY i.date, i.application_id, i.person_key, i.id`,
    [requestId]
  );
}

async function loadDetail(request) {
  const items = await loadItems(request.id);
  const rounds = await db.query('SELECT * FROM ticket_request_rounds WHERE request_id = ? ORDER BY round, id', [request.id]);
  const event = await db.one('SELECT id, name FROM events WHERE id = ?', [request.event_id]);
  return { request: { ...request, event_name: event ? event.name : '' }, items, rounds };
}

// 按明细状态汇总单头计数与状态（cancelled 不参与重算）
async function recompute(conn, requestId) {
  const q = conn || db;
  const rows = await q.query('SELECT status, COUNT(*) AS c FROM ticket_request_items WHERE request_id = ? GROUP BY status', [requestId]);
  const counts = { pending: 0, approved: 0, issued: 0, rejected: 0, failed: 0 };
  for (const r of rows) counts[r.status] = r.c;
  const total = counts.pending + counts.approved + counts.issued + counts.rejected + counts.failed;
  const pending = counts.pending + counts.approved; // approved=已批准待出票（处理中瞬态）
  let status;
  if (pending > 0) status = 'pending';
  else if (counts.failed > 0) status = 'failed';
  else if (counts.issued === total) status = 'approved';
  else if (counts.rejected === total) status = 'rejected';
  else status = 'partial';
  await q.execute(
    `UPDATE ticket_requests SET status = ?, total_items = ?, pending_items = ?, issued_items = ?, rejected_items = ?, failed_items = ?
     WHERE id = ? AND status <> 'cancelled'`,
    [status, total, pending, counts.issued, counts.rejected, counts.failed, requestId]
  );
  if (counts.pending === 0) {
    await q.execute(
      "UPDATE admin_alerts SET read_at = NOW() WHERE kind = 'ticket_request_overdue' AND ref_id = ? AND read_at IS NULL",
      [requestId]
    );
  }
  return { status, total, pending, issued: counts.issued, rejected: counts.rejected, failed: counts.failed };
}

// 单条明细独立事务建票：锁票种行 → 生成票号 → 插入 state=0 / source=external
// 唯一键冲突视为已发过券，回查后标 issued，不影响整单
async function issueOne(request, item) {
  const ref = externalRef(item);
  try {
    return await db.transaction(async (conn) => {
      const [types] = await conn.query('SELECT * FROM ticket_types WHERE id = ? FOR UPDATE', [item.type_id]);
      if (!types.length) throw new Error('票种不存在或已删除');
      const type = types[0];
      if (type.event_id !== request.event_id) throw new Error('票种不属于该活动');
      const [dup] = await conn.query(
        'SELECT id, ticket_number FROM tickets WHERE event_id = ? AND external_ref = ?',
        [request.event_id, ref]
      );
      if (dup.length) {
        await conn.execute(
          "UPDATE ticket_request_items SET status = 'issued', ticket_id = ?, ticket_number = ?, error = '' WHERE id = ?",
          [dup[0].id, dup[0].ticket_number, item.id]
        );
        return { issued: true, duplicate: true, ticket_number: dup[0].ticket_number };
      }
      const [existing] = await conn.query('SELECT ticket_number FROM tickets WHERE type_id = ?', [type.id]);
      let max = 0;
      for (const r of existing) {
        const m = String(r.ticket_number).match(/(\d+)\s*$/);
        if (m) max = Math.max(max, parseInt(m[1], 10));
      }
      const number = type.prefix + padSeq(max + 1);
      const note = `发券申请 ${request.request_no} · ${item.date}`;
      const [ins] = await conn.execute(
        `INSERT INTO tickets (event_id, type_id, ticket_number, ticket_data, state, coser_name, note, source, sold_at, external_ref)
         VALUES (?, ?, ?, ?, 0, ?, ?, 'external', NOW(), ?)`,
        [request.event_id, type.id, number, newTicketData(), String(item.holder_name).slice(0, 64), note.slice(0, 255), ref]
      );
      await conn.execute(
        "UPDATE ticket_request_items SET status = 'issued', ticket_id = ?, ticket_number = ?, error = '' WHERE id = ?",
        [ins.insertId, number, item.id]
      );
      return { issued: true, ticket_number: number };
    });
  } catch (err) {
    // 并发下唯一键冲突：回查已出的票，标 issued
    if (err && err.code === 'ER_DUP_ENTRY' && String(err.message).includes('uq_event_external')) {
      const dup = await db.one('SELECT id, ticket_number FROM tickets WHERE event_id = ? AND external_ref = ?', [request.event_id, ref]);
      if (dup) {
        await db.execute(
          "UPDATE ticket_request_items SET status = 'issued', ticket_id = ?, ticket_number = ?, error = '' WHERE id = ?",
          [dup.id, dup.ticket_number, item.id]
        );
        return { issued: true, duplicate: true, ticket_number: dup.ticket_number };
      }
    }
    const message = String((err && err.message) || err).slice(0, 255);
    await db.execute("UPDATE ticket_request_items SET status = 'failed', error = ? WHERE id = ?", [message, item.id]);
    return { issued: false, error: message };
  }
}

// 逐条出票并收尾（审批 / 重试共用）
async function processItems(request, items, _operator) {
  let issued = 0;
  let failed = 0;
  let duplicated = 0;
  for (const item of items) {
    const r = await issueOne(request, item);
    if (r.issued) { issued++; if (r.duplicate) duplicated++; } else failed++;
  }
  const summary = await recompute(null, request.id);
  return { issued, failed, duplicated, summary };
}

/* ========================= 开放接口（scope=request） ========================= */

// 提交申请单（按 client_request_id 幂等）
openRouter.post('/', asyncHandler(async (req, res) => {
  await resolveApiKey(req, 'request');
  const body = req.body || {};
  const clientRequestId = String(body.client_request_id || '').trim();
  if (!clientRequestId || clientRequestId.length > 64) throw new HttpError(400, 'client_request_id 必填且不超过 64 字符');

  const existing = await findRequest('client_request_id = ?', [clientRequestId]);
  if (existing) {
    const detail = await loadDetail(existing);
    return res.json({ ...detail, duplicate: true });
  }

  const eventId = parseIntSafe(body.event_id, 0);
  const event = await db.one('SELECT * FROM events WHERE id = ?', [eventId]);
  if (!event) throw new HttpError(400, 'event_id 对应的活动不存在');
  if (event.status === 'archived') throw new HttpError(400, '已归档活动不能提交发券申请');

  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) throw new HttpError(400, 'items 不能为空');
  if (items.length > MAX_ITEMS) throw new HttpError(400, `单张申请单明细不能超过 ${MAX_ITEMS} 条`);

  const types = await db.query('SELECT id, name FROM ticket_types WHERE event_id = ?', [eventId]);
  const typeMap = new Map(types.map((t) => [t.id, t.name]));
  const seen = new Set();
  const normalized = items.map((raw, i) => {
    const applicationId = String(raw.application_id || '').trim();
    const personKey = String(raw.person_key || '').trim();
    const holderName = String(raw.holder_name || '').trim();
    const typeId = parseIntSafe(raw.type_id, 0);
    const date = String(raw.date || '').trim();
    if (!applicationId || applicationId.length > 64) throw new HttpError(400, `第 ${i + 1} 条明细缺少有效的 application_id`);
    if (!PERSON_KEY_RE.test(personKey)) throw new HttpError(400, `第 ${i + 1} 条明细 person_key 无效（字母/数字/_-，≤32 字符）`);
    if (!holderName || holderName.length > 64) throw new HttpError(400, `第 ${i + 1} 条明细缺少有效的 holder_name`);
    if (!typeMap.has(typeId)) throw new HttpError(400, `第 ${i + 1} 条明细 type_id 不属于该活动`);
    if (!DATE_RE.test(date) || Number.isNaN(Date.parse(date))) throw new HttpError(400, `第 ${i + 1} 条明细 date 需为 YYYY-MM-DD`);
    const key = `${applicationId}|${personKey}|${date}`;
    if (seen.has(key)) throw new HttpError(400, `明细重复：同一报名同一人员同一天只能出现一次（${applicationId} / ${personKey} / ${date}）`);
    seen.add(key);
    return { applicationId, personKey, holderName, typeId, typeName: typeMap.get(typeId), date };
  });

  const source = String(body.source || '').slice(0, 64);
  const remark = String(body.remark || '').slice(0, 255);
  let request;
  for (let attempt = 0; ; attempt++) {
    const requestNo = newRequestNo();
    try {
      request = await db.transaction(async (conn) => {
        const [ins] = await conn.execute(
          `INSERT INTO ticket_requests (client_request_id, request_no, event_id, status, total_items, pending_items, source, remark)
           VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`,
          [clientRequestId, requestNo, eventId, normalized.length, normalized.length, source, remark]
        );
        for (const it of normalized) {
          await conn.execute(
            `INSERT INTO ticket_request_items (request_id, application_id, person_key, holder_name, type_id, type_name, date)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [ins.insertId, it.applicationId, it.personKey, it.holderName, it.typeId, it.typeName, it.date]
          );
        }
        return { id: ins.insertId, request_no: requestNo };
      });
      break;
    } catch (err) {
      if (err && err.code === 'ER_DUP_ENTRY' && String(err.message).includes('uq_client_request')) {
        // 并发幂等：另一请求已落库
        const dup = await findRequest('client_request_id = ?', [clientRequestId]);
        if (dup) {
          const detail = await loadDetail(dup);
          return res.json({ ...detail, duplicate: true });
        }
      }
      if (err && err.code === 'ER_DUP_ENTRY' && String(err.message).includes('uq_request_no') && attempt < 5) continue;
      throw err;
    }
  }
  const row = await findRequest('id = ?', [request.id]);
  const detail = await loadDetail(row);
  res.status(201).json({ ...detail, duplicate: false });
}));

// 超时找回：按 client_request_id 查单
openRouter.get('/', asyncHandler(async (req, res) => {
  await resolveApiKey(req, 'request');
  const clientRequestId = String(req.query.client_request_id || '').trim();
  if (!clientRequestId) throw new HttpError(400, '请提供 client_request_id');
  const row = await findRequest('client_request_id = ?', [clientRequestId]);
  if (!row) throw new HttpError(404, '未找到该申请单');
  res.json(await loadDetail(row));
}));

// 提单元数据：可选活动与票种（供发起方下拉选择，免手动查 ID）
// 注意：须注册在 /:requestNo 之前，避免 "events" 被当作单号
openRouter.get('/events', asyncHandler(async (req, res) => {
  await resolveApiKey(req, 'request');
  await sweepArchived();
  const events = await db.query(
    "SELECT id, name, status, start_time, end_time FROM events WHERE status <> 'archived' ORDER BY id DESC"
  );
  const types = await db.query('SELECT id, event_id, name, prefix FROM ticket_types ORDER BY id');
  const byEvent = new Map();
  for (const t of types) {
    if (!byEvent.has(t.event_id)) byEvent.set(t.event_id, []);
    byEvent.get(t.event_id).push({ id: t.id, name: t.name, prefix: t.prefix });
  }
  const rows = events.map((e) => ({ ...e, types: byEvent.get(e.id) || [] }));
  res.json({ rows });
}));

// 查单与明细
openRouter.get('/:requestNo', asyncHandler(async (req, res) => {
  await resolveApiKey(req, 'request');
  const row = await findRequest('request_no = ?', [String(req.params.requestNo).trim()]);
  if (!row) throw new HttpError(404, '申请单不存在');
  res.json(await loadDetail(row));
}));

// 撤单：仅限还没有任何审批轮次的待审单
openRouter.post('/:requestNo/cancel', asyncHandler(async (req, res) => {
  await resolveApiKey(req, 'request');
  const row = await findRequest('request_no = ?', [String(req.params.requestNo).trim()]);
  if (!row) throw new HttpError(404, '申请单不存在');
  if (row.status === 'cancelled') throw new HttpError(400, '该申请单已撤销');
  if (row.status !== 'pending' || row.round > 0) throw new HttpError(400, '该申请单已进入审批流程，不能撤销');
  const r = await db.execute("UPDATE ticket_requests SET status = 'cancelled' WHERE id = ? AND status = 'pending' AND round = 0", [row.id]);
  if (!r.affectedRows) throw new HttpError(409, '申请单状态已变化，请刷新后重试');
  await db.execute(
    "UPDATE admin_alerts SET read_at = NOW() WHERE kind = 'ticket_request_overdue' AND ref_id = ? AND read_at IS NULL",
    [row.id]
  );
  res.json({ ok: true, status: 'cancelled' });
}));

/* ========================= 管理端接口（管理员 JWT） ========================= */

adminRouter.use(requireAuth('admin'));

// 待审角标 + 超时提醒摘要
adminRouter.get('/summary', asyncHandler(async (req, res) => {
  const row = await db.one(
    "SELECT COUNT(*) AS pending_requests, COALESCE(SUM(pending_items), 0) AS pending_items FROM ticket_requests WHERE status IN ('pending', 'processing')"
  );
  const failed = await db.one("SELECT COUNT(*) AS c FROM ticket_requests WHERE status = 'failed'");
  const alerts = await db.one(
    `SELECT COUNT(*) AS c FROM admin_alerts a
     INNER JOIN ticket_requests r ON r.id = a.ref_id
     WHERE a.kind = 'ticket_request_overdue' AND a.read_at IS NULL AND r.status = 'pending' AND r.pending_items > 0`
  );
  res.json({
    pendingRequests: Number(row.pending_requests),
    pendingItems: Number(row.pending_items),
    failedRequests: Number(failed.c),
    unreadAlerts: Number(alerts.c),
  });
}));

// 站内提醒列表 / 标记已读
adminRouter.get('/alerts', asyncHandler(async (req, res) => {
  const rows = await db.query(
    `SELECT a.*, r.request_no FROM admin_alerts a INNER JOIN ticket_requests r ON a.ref_id = r.id
     WHERE a.kind = 'ticket_request_overdue' AND a.read_at IS NULL AND r.status = 'pending' AND r.pending_items > 0
     ORDER BY a.id DESC LIMIT 50`
  );
  res.json({ rows });
}));

adminRouter.post('/alerts/read', asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map((n) => parseIntSafe(n, 0)).filter(Boolean) : [];
  if (ids.length) {
    await db.query(`UPDATE admin_alerts SET read_at = NOW() WHERE kind = 'ticket_request_overdue' AND read_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, ids);
  } else {
    await db.execute("UPDATE admin_alerts SET read_at = NOW() WHERE kind = 'ticket_request_overdue' AND read_at IS NULL");
  }
  res.json({ ok: true });
}));

// 列表（支持 status / event_id 筛选）
adminRouter.get('/', asyncHandler(async (req, res) => {
  const page = Math.max(1, parseIntSafe(req.query.page, 1));
  const pageSize = Math.min(100, Math.max(1, parseIntSafe(req.query.pageSize, 20)));
  const where = ['1=1'];
  const params = [];
  if (req.query.status) { where.push('r.status = ?'); params.push(String(req.query.status)); }
  if (req.query.event_id) { where.push('r.event_id = ?'); params.push(parseIntSafe(req.query.event_id)); }
  const whereSql = where.join(' AND ');
  const total = (await db.one(`SELECT COUNT(*) AS c FROM ticket_requests r WHERE ${whereSql}`, params)).c;
  const rows = await db.query(
    `SELECT r.*, e.name AS event_name, u.display_name AS reviewed_by_name
     FROM ticket_requests r LEFT JOIN events e ON r.event_id = e.id LEFT JOIN users u ON r.reviewed_by = u.id
     WHERE ${whereSql} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  const countRows = await db.query('SELECT status, COUNT(*) AS c FROM ticket_requests GROUP BY status');
  const counts = {};
  for (const r of countRows) counts[r.status] = r.c;
  res.json({ rows, total, page, pageSize, counts });
}));

async function getRequestOrFail(id) {
  const row = await findRequest('id = ?', [parseIntSafe(id, 0)]);
  if (!row) throw new HttpError(404, '申请单不存在');
  return row;
}

// 详情（含明细与审批轮次）
adminRouter.get('/:id', asyncHandler(async (req, res) => {
  const row = await getRequestOrFail(req.params.id);
  res.json(await loadDetail(row));
}));

// 审批通过：整批或勾选明细；未勾选的保持 pending，单头回到 pending 等待下一轮
adminRouter.post('/:id/approve', asyncHandler(async (req, res) => {
  const row = await getRequestOrFail(req.params.id);
  if (['cancelled', 'approved', 'rejected'].includes(row.status)) throw new HttpError(400, '该申请单已结单，不能审批');
  const ids = Array.isArray(req.body && req.body.item_ids)
    ? req.body.item_ids.map((n) => parseIntSafe(n, 0)).filter(Boolean)
    : [];
  let items;
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    items = await db.query(`SELECT * FROM ticket_request_items WHERE request_id = ? AND status = 'pending' AND id IN (${marks})`, [row.id, ...ids]);
    if (items.length !== ids.length) throw new HttpError(400, '勾选的明细中存在非待审项，请刷新后重试');
  } else {
    items = await db.query("SELECT * FROM ticket_request_items WHERE request_id = ? AND status = 'pending'", [row.id]);
  }
  if (!items.length) throw new HttpError(400, '没有待审批的明细');

  // 乐观锁：防止两个管理员同时审批同一张单
  const lock = await db.execute("UPDATE ticket_requests SET status = 'processing' WHERE id = ? AND status <> 'processing'", [row.id]);
  if (!lock.affectedRows) throw new HttpError(409, '该申请单正在出票中，请稍后刷新');

  try {
    const marks = items.map(() => '?').join(',');
    await db.query(
      `UPDATE ticket_request_items SET status = 'approved', reviewed_by = ?, reviewed_at = NOW() WHERE id IN (${marks})`,
      [req.user.id, ...items.map((i) => i.id)]
    );
    const result = await processItems(row, items, req.user);
    const round = row.round + 1;
    await db.execute(
      'UPDATE ticket_requests SET round = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?',
      [round, req.user.id, row.id]
    );
    await db.execute(
      `INSERT INTO ticket_request_rounds (request_id, round, action, approved_count, rejected_count, issued_count, failed_count, operator_id, operator_name)
       VALUES (?, ?, 'approve', ?, 0, ?, ?, ?, ?)`,
      [row.id, round, items.length, result.issued, result.failed, req.user.id, req.user.display_name || req.user.username]
    );
    const fresh = await getRequestOrFail(row.id);
    res.json({ ok: true, ...result, request: fresh });
  } catch (err) {
    await recompute(null, row.id).catch(() => {});
    throw err;
  }
}));

// 驳回：整批或勾选待审明细（必填原因）
adminRouter.post('/:id/reject', asyncHandler(async (req, res) => {
  const row = await getRequestOrFail(req.params.id);
  if (['cancelled', 'approved', 'rejected'].includes(row.status)) throw new HttpError(400, '该申请单已结单，不能审批');
  if (row.status === 'processing') throw new HttpError(409, '该申请单正在出票中，请稍后刷新');
  const reason = String((req.body && req.body.reason) || '').trim().slice(0, 255);
  if (!reason) throw new HttpError(400, '请填写驳回原因');
  const ids = Array.isArray(req.body && req.body.item_ids)
    ? req.body.item_ids.map((n) => parseIntSafe(n, 0)).filter(Boolean)
    : [];
  let items;
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    items = await db.query(`SELECT * FROM ticket_request_items WHERE request_id = ? AND status = 'pending' AND id IN (${marks})`, [row.id, ...ids]);
    if (items.length !== ids.length) throw new HttpError(400, '勾选的明细中存在非待审项，请刷新后重试');
  } else {
    items = await db.query("SELECT * FROM ticket_request_items WHERE request_id = ? AND status = 'pending'", [row.id]);
  }
  if (!items.length) throw new HttpError(400, '没有待审批的明细');

  const marks = items.map(() => '?').join(',');
  await db.query(
    `UPDATE ticket_request_items SET status = 'rejected', error = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id IN (${marks})`,
    [reason, req.user.id, ...items.map((i) => i.id)]
  );
  const summary = await recompute(null, row.id);
  const round = row.round + 1;
  await db.execute(
    'UPDATE ticket_requests SET round = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?',
    [round, req.user.id, row.id]
  );
  await db.execute(
    `INSERT INTO ticket_request_rounds (request_id, round, action, approved_count, rejected_count, issued_count, failed_count, operator_id, operator_name)
     VALUES (?, ?, 'reject', 0, ?, 0, 0, ?, ?)`,
    [row.id, round, items.length, req.user.id, req.user.display_name || req.user.username]
  );
  const fresh = await getRequestOrFail(row.id);
  res.json({ ok: true, rejected: items.length, summary, request: fresh });
}));

// 重试：只处理失败明细（含出票中断遗留的 approved 项），不新增审批轮次
adminRouter.post('/:id/retry', asyncHandler(async (req, res) => {
  const row = await getRequestOrFail(req.params.id);
  if (!['failed', 'processing'].includes(row.status)) throw new HttpError(400, '仅失败或出票中断的申请单可重试');
  const items = await db.query("SELECT * FROM ticket_request_items WHERE request_id = ? AND status IN ('failed', 'approved')", [row.id]);
  if (!items.length) throw new HttpError(400, '没有可重试的明细');
  await db.execute("UPDATE ticket_requests SET status = 'processing' WHERE id = ?", [row.id]);
  try {
    const marks = items.map(() => '?').join(',');
    await db.query(`UPDATE ticket_request_items SET status = 'approved', error = '' WHERE id IN (${marks})`, items.map((i) => i.id));
    const result = await processItems(row, items, req.user);
    await db.execute('UPDATE ticket_requests SET reviewed_by = ?, reviewed_at = NOW() WHERE id = ?', [req.user.id, row.id]);
    const fresh = await getRequestOrFail(row.id);
    res.json({ ok: true, ...result, request: fresh });
  } catch (err) {
    await recompute(null, row.id).catch(() => {});
    throw err;
  }
}));

/* ========================= 超时未审提醒 ========================= */

function startReminderLoop() {
  const minutes = Math.max(1, parseInt(process.env.TICKET_REQUEST_REMIND_MINUTES || '120', 10));
  async function tick() {
    const rows = await db.query(
      `SELECT id, request_no, pending_items FROM ticket_requests
       WHERE status = 'pending' AND pending_items > 0 AND reminded_at IS NULL AND created_at < NOW() - INTERVAL ? MINUTE`,
      [minutes]
    );
    for (const r of rows) {
      // 标记与提醒同事务落库，并重新检查状态，避免审批完成后补写过期提醒。
      await db.transaction(async (conn) => {
        const [marked] = await conn.execute(
          "UPDATE ticket_requests SET reminded_at = NOW() WHERE id = ? AND reminded_at IS NULL AND status = 'pending' AND pending_items > 0",
          [r.id]
        );
        if (!marked.affectedRows) return;
        await conn.execute(
          `INSERT INTO admin_alerts (kind, ref_id, message)
           SELECT 'ticket_request_overdue', id,
             CONCAT('发券申请 ', request_no, ' 提交已超过 ', ?, ' 分钟仍有待审明细（待审 ', pending_items, ' 条）')
           FROM ticket_requests WHERE id = ?`,
          [minutes, r.id]
        );
      });
    }
  }
  setInterval(() => tick().catch((err) => console.error('[ticket-requests] 提醒任务失败:', err.message)), 60 * 1000).unref();
  tick().catch(() => {});
}

module.exports = { openRouter, adminRouter, startReminderLoop };
