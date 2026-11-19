const express = require('express');
const db = require('../db');
const audit = require('../baiduAudit');
const { requireAuth } = require('../auth');
const { asyncHandler, legacyClean, normalizeScanned, rateLimit } = require('../utils');
const turnstile = require('../turnstile');
const { sweepArchived } = require('./events');

const router = express.Router();

// 公开前端配置（登录页 / 登记页据此决定是否渲染人机验证组件）
router.get('/public/config', (req, res) => {
  res.json({ turnstile_site_key: turnstile.SITE_KEY });
});

// ===== 公开 CN 登记（无需登录） =====
// POST /api/public/cn
// { ticket_data? | ticket_number?, coser_name?, event_id? }
// coser_name 为空 → 查询当前登记；非空 → 登记/更新
router.post('/public/cn', rateLimit({ windowMs: 60000, max: 30 }), asyncHandler(async (req, res) => {
  const { ticket_data, ticket_number, coser_name, event_id } = req.body || {};
  if (!ticket_data && !ticket_number) {
    return res.json({ error: true, description: '请提供票二维码数据或票号' });
  }
  await sweepArchived();
  let events;
  if (event_id) {
    events = await db.query("SELECT * FROM events WHERE id = ? AND status = 'active'", [event_id]);
  } else {
    events = await db.query("SELECT * FROM events WHERE status = 'active' ORDER BY id");
  }
  if (!events.length) return res.json({ error: true, description: '当前没有进行中的活动' });

  let ticket = null;
  let event = null;
  for (const e of events) {
    if (ticket_data) {
      const data = normalizeScanned(ticket_data);
      if (data.length > 255) continue;
      ticket = await db.one('SELECT * FROM tickets WHERE event_id = ? AND ticket_data = ?', [e.id, data]);
      if (!ticket) {
        const cleaned = legacyClean(data);
        if (cleaned && cleaned !== data) {
          ticket = await db.one('SELECT * FROM tickets WHERE event_id = ? AND ticket_data = ?', [e.id, cleaned]);
        }
      }
    } else {
      ticket = await db.one('SELECT * FROM tickets WHERE event_id = ? AND ticket_number = ?', [e.id, normalizeScanned(ticket_number).toUpperCase()]);
    }
    if (ticket) { event = e; break; }
  }
  if (!ticket) {
    return res.json({ error: true, description: '未找到该票，请检查票数据或票号是否正确' });
  }

  const current = ticket.coser_name || '';
  const name = coser_name === undefined || coser_name === null ? '' : String(coser_name).trim();

  // 查询模式
  if (!name) {
    return res.json({
      error: false,
      ticket_number: ticket.ticket_number,
      coser_name: current || event.default_coser_name || '星际旅人',
      registered: !!current,
      event_name: event.name,
    });
  }

  // 登记/更新必须凭不可枚举的二维码数据；票号是顺序编号可被枚举，仅允许查询
  if (!ticket_data) {
    return res.json({ error: true, description: '票号仅支持查询圈名；登记或更新请扫描门票二维码，使用二维码数据提交' });
  }

  // 写入圈名前通过人机验证（查询模式不要求）
  const cf = await turnstile.verify(req.body && req.body.cfToken, req.ip);
  if (!cf.ok) return res.json({ error: true, description: cf.reason });

  // 登记模式：基础 sanitization（长度/控制字符）。
  // 如需内容审核（如旧版百度文本审核），可在此处接入审核服务后再写库。
  if (name.length > 24) return res.json({ error: true, description: '圈名最长 24 个字符' });
  // eslint-disable-next-line no-control-regex -- 有意拦截控制字符，正则本身就是清洗逻辑
  if (/[\u0000-\u001f\u007f]/.test(name)) return res.json({ error: true, description: '圈名包含非法字符' });

  // 内容审核（旧版同款方案：百度文本审核，同步执行，不过审不写库）
  if (audit.enabled()) {
    let verdict;
    try {
      verdict = await audit.auditText(name);
    } catch (err) {
      console.error('[cn-audit] 审核服务调用失败:', err.message);
      return res.json({ error: true, description: '内容审核服务暂时不可用，请稍后再试' });
    }
    if (!verdict.pass) {
      await db.execute('INSERT INTO cn_logs (ticket_id, old_name, new_name, ip) VALUES (?, ?, ?, ?)',
        [ticket.id, current || null, '[未过审] ' + name, String(req.ip || '').slice(0, 64)]);
      return res.json({ error: true, description: '提交的圈名未通过内容审核：' + verdict.message });
    }
  }

  await db.execute('UPDATE tickets SET coser_name = ? WHERE id = ?', [name, ticket.id]);
  await db.execute('INSERT INTO cn_logs (ticket_id, old_name, new_name, ip) VALUES (?, ?, ?, ?)',
    [ticket.id, current || null, name, String(req.ip || '').slice(0, 64)]);
  res.json({ error: false, ticket_number: ticket.ticket_number, coser_name: name, registered: true, event_name: event.name });
}));

// 公开活动列表（登记页选择活动用）
router.get('/public/events', asyncHandler(async (req, res) => {
  await sweepArchived();
  const rows = await db.query("SELECT id, name FROM events WHERE status = 'active' ORDER BY id");
  res.json({ rows });
}));

// ===== 管理端 CN 管理 =====
router.get('/events/:eventId/cosers', requireAuth('admin'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = 20;
  const where = ['t.event_id = ?', 't.coser_name IS NOT NULL'];
  const params = [eventId];
  if (req.query.q) {
    where.push('(t.coser_name LIKE ? OR t.ticket_number LIKE ?)');
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }
  const whereSql = where.join(' AND ');
  const total = (await db.one(`SELECT COUNT(*) AS c FROM tickets t WHERE ${whereSql}`, params)).c;
  const rows = await db.query(
    `SELECT t.id, t.ticket_number, t.coser_name, t.state, t.updated_at, tt.name AS type_name
     FROM tickets t LEFT JOIN ticket_types tt ON t.type_id = tt.id
     WHERE ${whereSql} ORDER BY t.updated_at DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  res.json({ rows, total, page, pageSize });
}));

router.get('/cn-logs', requireAuth('admin'), asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = 20;
  const where = [];
  const params = [];
  if (req.query.event_id) {
    where.push('t.event_id = ?');
    params.push(parseInt(req.query.event_id, 10));
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = (await db.one(`SELECT COUNT(*) AS c FROM cn_logs l JOIN tickets t ON l.ticket_id = t.id ${whereSql}`, params)).c;
  const rows = await db.query(
    `SELECT l.*, t.ticket_number, t.event_id FROM cn_logs l JOIN tickets t ON l.ticket_id = t.id
     ${whereSql} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  res.json({ rows, total, page, pageSize });
}));

module.exports = router;