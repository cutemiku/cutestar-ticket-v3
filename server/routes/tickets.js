const express = require('express');
const db = require('../db');
const bus = require('../bus');
const { requireAuth } = require('../auth');
const { asyncHandler, HttpError, newTicketData, buildCsv, parseIntSafe } = require('../utils');

const router = express.Router();

// 计算某票种下一个票号序号（兼容导入的旧票号）
async function nextSequence(typeId, prefix) {
  const rows = await db.query('SELECT ticket_number FROM tickets WHERE type_id = ?', [typeId]);
  let max = 0;
  for (const r of rows) {
    const m = String(r.ticket_number).match(/(\d+)\s*$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max + 1;
}

function padSeq(n) {
  return String(n).padStart(4, '0');
}

async function getEventOrFail(id) {
  const event = await db.one('SELECT * FROM events WHERE id = ?', [id]);
  if (!event) throw new HttpError(404, '活动不存在');
  return event;
}

// ===== 门票列表（管理端） =====
router.get('/events/:eventId/tickets', requireAuth('admin'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  await getEventOrFail(eventId);
  const page = Math.max(1, parseIntSafe(req.query.page, 1));
  const pageSize = Math.min(100, Math.max(1, parseIntSafe(req.query.pageSize, 20)));
  const where = ['t.event_id = ?'];
  const params = [eventId];
  if (req.query.state !== undefined && req.query.state !== '') {
    where.push('t.state = ?');
    params.push(parseIntSafe(req.query.state));
  }
  if (req.query.type_id) {
    where.push('t.type_id = ?');
    params.push(parseIntSafe(req.query.type_id));
  }
  if (req.query.q) {
    where.push('(t.ticket_number LIKE ? OR t.ticket_data LIKE ? OR t.coser_name LIKE ? OR t.note LIKE ?)');
    const like = `%${req.query.q}%`;
    params.push(like, like, like, like);
  }
  const whereSql = where.join(' AND ');
  const total = (await db.one(`SELECT COUNT(*) AS c FROM tickets t WHERE ${whereSql}`, params)).c;
  const rows = await db.query(
    `SELECT t.*, tt.name AS type_name, tt.prefix AS type_prefix, tt.color AS type_color, u.username AS sold_by_name
     FROM tickets t
     LEFT JOIN ticket_types tt ON t.type_id = tt.id
     LEFT JOIN users u ON t.sold_by = u.id
     WHERE ${whereSql} ORDER BY t.id LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  const countRows = await db.query('SELECT state, COUNT(*) AS c FROM tickets WHERE event_id = ? GROUP BY state', [eventId]);
  const counts = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const r of countRows) counts[r.state] = r.c;
  res.json({ rows, total, page, pageSize, counts });
}));

// ===== 批量生成 =====
router.post('/events/:eventId/tickets/generate', requireAuth('admin'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  const event = await getEventOrFail(eventId);
  if (event.status === 'archived') throw new HttpError(400, '已归档活动不能生成门票');
  const { type_id, count } = req.body || {};
  const type = await db.one('SELECT * FROM ticket_types WHERE id = ? AND event_id = ?', [type_id, eventId]);
  if (!type) throw new HttpError(400, '请选择有效的票种');
  const n = parseIntSafe(count, 0);
  if (n < 1 || n > 5000) throw new HttpError(400, '单次生成数量需在 1-5000 之间');

  const created = await db.transaction(async (conn) => {
    const [existing] = await conn.query('SELECT ticket_number FROM tickets WHERE type_id = ?', [type.id]);
    let max = 0;
    for (const r of existing) {
      const m = String(r.ticket_number).match(/(\d+)\s*$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    let first = null, last = null;
    for (let i = 1; i <= n; i++) {
      const number = type.prefix + padSeq(max + i);
      const data = newTicketData();
      await conn.execute(
        'INSERT INTO tickets (event_id, type_id, ticket_number, ticket_data, state, source) VALUES (?, ?, ?, ?, 3, ?)',
        [eventId, type.id, number, data, 'generated']
      );
      if (!first) first = number;
      last = number;
    }
    return { created: n, first_number: first, last_number: last };
  });
  res.json(created);
}));

// ===== 手动添加单张 =====
router.post('/events/:eventId/tickets', requireAuth('admin'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  const event = await getEventOrFail(eventId);
  if (event.status === 'archived') throw new HttpError(400, '已归档活动不能添加门票');
  const { type_id, ticket_number, ticket_data, state, coser_name, note } = req.body || {};
  const type = await db.one('SELECT * FROM ticket_types WHERE id = ? AND event_id = ?', [type_id, eventId]);
  if (!type) throw new HttpError(400, '请选择有效的票种');
  const number = ticket_number ? String(ticket_number).trim().slice(0, 32) : type.prefix + padSeq(await nextSequence(type.id, type.prefix));
  const data = ticket_data ? String(ticket_data).trim().slice(0, 255) : newTicketData();
  const st = [0, 1, 2, 3].includes(Number(state)) ? Number(state) : 3;
  const dup = await db.one('SELECT id FROM tickets WHERE event_id = ? AND ticket_data = ?', [eventId, data]);
  if (dup) throw new HttpError(400, '票数据已存在');
  const result = await db.execute(
    'INSERT INTO tickets (event_id, type_id, ticket_number, ticket_data, state, coser_name, note, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [eventId, type.id, number, data, st, coser_name ? String(coser_name).slice(0, 64) : null, String(note || '').slice(0, 255), 'manual']
  );
  res.json({ id: result.insertId, ticket_number: number, ticket_data: data });
}));

// ===== 单票查询（售票/检票终端用） =====
router.get('/events/:eventId/tickets/lookup', requireAuth('admin', 'seller', 'checker'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  const data = req.query.data ? String(req.query.data).trim() : '';
  const number = req.query.number ? String(req.query.number).trim().toUpperCase() : '';
  if (!data && !number) throw new HttpError(400, '请提供票数据或票号');
  let ticket = null;
  if (data) {
    ticket = await db.one('SELECT * FROM tickets WHERE event_id = ? AND ticket_data = ?', [eventId, data]);
  } else {
    ticket = await db.one('SELECT * FROM tickets WHERE event_id = ? AND ticket_number = ?', [eventId, number]);
  }
  if (!ticket) throw new HttpError(404, '未找到该票');
  const type = await db.one('SELECT name, prefix, color FROM ticket_types WHERE id = ?', [ticket.type_id]);
  res.json({ ticket: { ...ticket, type_name: type ? type.name : '', type_prefix: type ? type.prefix : '' } });
}));

// ===== 单票操作 =====
router.patch('/tickets/:id', requireAuth('admin', 'seller'), asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const ticket = await db.one(
    'SELECT t.*, e.status AS event_status FROM tickets t JOIN events e ON t.event_id = e.id WHERE t.id = ?', [id]
  );
  if (!ticket) throw new HttpError(404, '门票不存在');
  const { action, value } = req.body || {};
  const isAdmin = req.user.role === 'admin';
  const isSeller = req.user.role === 'seller';

  if (ticket.event_status === 'archived' && !['cn', 'note'].includes(action)) {
    throw new HttpError(400, '已归档活动的门票为只读历史数据');
  }

  switch (action) {
    case 'sell':
      if (ticket.state !== 3) throw new HttpError(400, '只有未售出的票可以售出');
      await db.execute('UPDATE tickets SET state = 0, sold_at = NOW(), sold_by = ? WHERE id = ?', [req.user.id, id]);
      break;
    case 'refund':
      if (ticket.state !== 0) throw new HttpError(400, '只有已售未检的票可以退票');
      await db.execute('UPDATE tickets SET state = 3, sold_at = NULL, sold_by = NULL WHERE id = ?', [id]);
      break;
    case 'check':
      if (!isAdmin) throw new HttpError(403, '仅管理员可手动补检');
      if (ticket.state !== 0) throw new HttpError(400, '只有已售未检的票可以手动检票');
      await db.execute('UPDATE tickets SET state = 1, entry_time = NOW() WHERE id = ?', [id]);
      bus.emit('checkin', { ticket_id: id, event_id: ticket.event_id, manual: true });
      break;
    case 'uncheck':
      if (!isAdmin) throw new HttpError(403, '仅管理员可撤销检票');
      if (ticket.state !== 1) throw new HttpError(400, '只有已检的票可以撤销');
      await db.execute('UPDATE tickets SET state = 0, entry_time = NULL WHERE id = ?', [id]);
      break;
    case 'blacklist':
      if (!isAdmin) throw new HttpError(403, '仅管理员可设置黑名单');
      await db.execute('UPDATE tickets SET state = 2 WHERE id = ?', [id]);
      break;
    case 'unblacklist': {
      if (!isAdmin) throw new HttpError(403, '仅管理员可解除黑名单');
      if (ticket.state !== 2) throw new HttpError(400, '该票不在黑名单中');
      const restore = ticket.sold_at ? 0 : 3;
      await db.execute('UPDATE tickets SET state = ? WHERE id = ?', [restore, id]);
      break;
    }
    case 'cn':
      await db.execute('UPDATE tickets SET coser_name = ? WHERE id = ?', [value ? String(value).trim().slice(0, 64) || null : null, id]);
      break;
    case 'note':
      if (!isAdmin) throw new HttpError(403, '仅管理员可修改备注');
      await db.execute('UPDATE tickets SET note = ? WHERE id = ?', [String(value || '').slice(0, 255), id]);
      break;
    default:
      throw new HttpError(400, '无效的操作');
  }
  const updated = await db.one(
    `SELECT t.*, tt.name AS type_name, tt.prefix AS type_prefix FROM tickets t
     LEFT JOIN ticket_types tt ON t.type_id = tt.id WHERE t.id = ?`, [id]
  );
  res.json({ ok: true, ticket: updated });
}));

// ===== 删除（仅限未售出，归档哲学下不鼓励删除） =====
router.delete('/tickets/:id', requireAuth('admin'), asyncHandler(async (req, res) => {
  const ticket = await db.one('SELECT * FROM tickets WHERE id = ?', [req.params.id]);
  if (!ticket) throw new HttpError(404, '门票不存在');
  if (ticket.state !== 3) throw new HttpError(400, '只能删除未售出的门票');
  await db.execute('DELETE FROM tickets WHERE id = ?', [ticket.id]);
  res.json({ ok: true });
}));

// ===== CSV 导出 =====
// format=legacy: 旧版制票三列 ticket_data,ticket_number,ticket_name
// format=full:   旧版数据库完整导出格式（可直接被本系统重新导入）
router.get('/events/:eventId/export', requireAuth('admin'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  const event = await getEventOrFail(eventId);
  const where = ['t.event_id = ?'];
  const params = [eventId];
  if (req.query.state !== undefined && req.query.state !== '') {
    where.push('t.state = ?');
    params.push(parseIntSafe(req.query.state));
  }
  if (req.query.type_id) {
    where.push('t.type_id = ?');
    params.push(parseIntSafe(req.query.type_id));
  }
  const rows = await db.query(
    `SELECT t.*, tt.name AS type_name, tt.prefix AS type_prefix FROM tickets t
     LEFT JOIN ticket_types tt ON t.type_id = tt.id WHERE ${where.join(' AND ')} ORDER BY t.id`,
    params
  );
  const format = req.query.format === 'full' ? 'full' : 'legacy';
  let csv;
  if (format === 'legacy') {
    csv = buildCsv(['ticket_data', 'ticket_number', 'ticket_name'], rows.map((r) => [r.ticket_data, r.ticket_number, r.type_name]));
  } else {
    csv = buildCsv(
      ['id', 'ticket_name', 'ticket_type', 'ticket_number', 'ticket_data', 'ticket_state', 'entry_time', 'special', 'entry_count', 'coser_name'],
      rows.map((r) => [r.id, r.type_name, r.type_prefix, r.ticket_number, r.ticket_data, r.state, r.entry_time || 'NULL', 0, r.state === 1 ? 1 : 0, r.coser_name || 'NULL'])
    );
  }
  const filename = `${event.name}_${format === 'legacy' ? '制票数据' : '完整导出'}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(csv);
}));

// ===== 统计 =====
router.get('/events/:eventId/stats', requireAuth('admin', 'seller', 'checker'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  await getEventOrFail(eventId);
  const countRows = await db.query('SELECT state, COUNT(*) AS c FROM tickets WHERE event_id = ? GROUP BY state', [eventId]);
  const counts = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const r of countRows) counts[r.state] = r.c;
  const byType = await db.query(
    `SELECT tt.id, tt.name, tt.prefix, tt.color,
       COUNT(t.id) AS total,
       SUM(t.state = 1) AS checked,
       SUM(t.state = 0) AS sold_unchecked,
       SUM(t.state = 3) AS unsold,
       SUM(t.state = 2) AS blacklist
     FROM ticket_types tt LEFT JOIN tickets t ON t.type_id = tt.id
     WHERE tt.event_id = ? GROUP BY tt.id ORDER BY tt.id`,
    [eventId]
  );
  const timeline = await db.query(
    `SELECT DATE_FORMAT(entry_time, '%Y-%m-%d %H:00') AS hour, COUNT(*) AS c
     FROM tickets WHERE event_id = ? AND entry_time IS NOT NULL
     GROUP BY hour ORDER BY hour`,
    [eventId]
  );
  const today = await db.one(
    'SELECT COUNT(*) AS c FROM check_logs WHERE event_id = ? AND result = ? AND created_at >= CURDATE()',
    [eventId, 'ok']
  );
  const recent = await db.query(
    `SELECT l.*, t.ticket_number FROM check_logs l LEFT JOIN tickets t ON l.ticket_id = t.id
     WHERE l.event_id = ? ORDER BY l.id DESC LIMIT 10`,
    [eventId]
  );
  res.json({ counts, by_type: byType, timeline, today_checked: today.c, recent });
}));

module.exports = router;
module.exports.nextSequence = nextSequence;
module.exports.padSeq = padSeq;