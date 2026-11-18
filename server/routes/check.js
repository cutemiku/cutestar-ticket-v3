const express = require('express');
const db = require('../db');
const bus = require('../bus');
const { requireAuth, resolveCheckAuth } = require('../auth');
const { asyncHandler, HttpError, legacyClean, normalizeScanned } = require('../utils');
const { sweepArchived } = require('./events');

const router = express.Router();

// 服务器延迟检测（无需认证，兼容旧版 ping.php 用途）
router.get('/ping', (req, res) => {
  res.json({ pong: true, time: new Date().toISOString() });
});

// 确定检票目标活动：显式指定 > 密钥绑定 > 唯一进行中活动
async function resolveEvent(auth, eventIdParam) {
  await sweepArchived();
  if (eventIdParam) {
    const event = await db.one("SELECT * FROM events WHERE id = ? AND status = 'active'", [eventIdParam]);
    if (!event) throw new HttpError(400, '指定的活动不存在或不在进行中');
    return event;
  }
  if (auth.type === 'apikey' && auth.key.event_id) {
    const event = await db.one("SELECT * FROM events WHERE id = ? AND status = 'active'", [auth.key.event_id]);
    if (!event) throw new HttpError(400, '该密钥绑定的活动不在进行中');
    return event;
  }
  const active = await db.query("SELECT * FROM events WHERE status = 'active' ORDER BY id");
  if (active.length === 0) throw new HttpError(400, '当前没有进行中的活动');
  if (active.length > 1) throw new HttpError(400, '存在多个进行中活动，请指定 event_id 或使用绑定活动的密钥');
  return active[0];
}

async function findTicket(eventId, raw) {
  const data = normalizeScanned(raw);
  if (!data) return { ticket: null, data };
  if (data.length > 255) return { ticket: null, data, tooLong: true };
  let ticket = await db.one('SELECT * FROM tickets WHERE event_id = ? AND ticket_data = ?', [eventId, data]);
  if (!ticket) {
    // 兼容旧系统：移除非 Base64 字符后重试（旧检票 API 的清洗规则）
    const cleaned = legacyClean(data);
    if (cleaned && cleaned !== data) {
      ticket = await db.one('SELECT * FROM tickets WHERE event_id = ? AND ticket_data = ?', [eventId, cleaned]);
    }
  }
  if (!ticket) {
    // 手动输入兜底：按票号匹配（QR 损坏时检票员可手输票号）
    ticket = await db.one('SELECT * FROM tickets WHERE event_id = ? AND ticket_number = ?', [eventId, data.toUpperCase()]);
  }
  return { ticket, data };
}

// ===== 开放检票 API =====
// POST /api/v1/check  （兼容别名 /search.php）
// 认证：X-API-Key 请求头（设备密钥）或 Bearer JWT（检票员账号）
// 请求体：{ ticket_data, event_id? }，支持 JSON 与表单
// 响应：与旧版 2026-v1 search.php 字段兼容
async function checkHandler(req, res, next) {
  try {
    const auth = await resolveCheckAuth(req);
    const body = req.body || {};
    const rawData = body.ticket_data ?? req.query.ticket_data;
    if (rawData === undefined || rawData === null || String(rawData).trim() === '') {
      return res.status(400).json({ error: true, description: '缺少 ticket_data 参数' });
    }
    const event = await resolveEvent(auth, body.event_id || req.query.event_id);
    const { ticket, data, tooLong } = await findTicket(event.id, rawData);

    const logBase = {
      event_id: event.id,
      ticket_id: ticket ? ticket.id : null,
      api_key_id: auth.type === 'apikey' ? auth.key.id : null,
      user_id: auth.type === 'user' ? auth.user.id : null,
      scanned_data: String(data).slice(0, 255),
    };

    if (tooLong) {
      await db.execute('INSERT INTO check_logs (event_id, ticket_id, api_key_id, user_id, scanned_data, result) VALUES (?, ?, ?, ?, ?, ?)',
        [logBase.event_id, null, logBase.api_key_id, logBase.user_id, logBase.scanned_data, 'error']);
      return res.json({ error: true, description: '哪儿来这么长的票？别调皮！' });
    }
    if (!ticket) {
      await db.execute('INSERT INTO check_logs (event_id, ticket_id, api_key_id, user_id, scanned_data, result) VALUES (?, ?, ?, ?, ?, ?)',
        [logBase.event_id, null, logBase.api_key_id, logBase.user_id, logBase.scanned_data, 'not_found']);
      return res.json({ error: true, description: '未找到该票' });
    }

    const type = await db.one('SELECT name, prefix FROM ticket_types WHERE id = ?', [ticket.type_id]);
    const coserName = ticket.coser_name || event.default_coser_name || '星际旅人';
    let dbState = false;
    let unexpectedError = false;
    let repeated = false;
    let outputState;
    let logResult;

    switch (ticket.state) {
      case 0: {
        const r = await db.execute('UPDATE tickets SET state = 1, entry_time = NOW() WHERE id = ? AND state = 0', [ticket.id]);
        dbState = r.affectedRows > 0;
        if (dbState) {
          outputState = 0; // 首次入场
          logResult = 'ok';
          bus.emit('checkin', { ticket_id: ticket.id, event_id: event.id, manual: false });
        } else {
          outputState = 1; // 并发下已被其他设备检票
          repeated = true;
          logResult = 'repeated';
        }
        break;
      }
      case 1:
        outputState = 1;
        repeated = true;
        logResult = 'repeated';
        break;
      case 2:
        outputState = 2;
        logResult = 'blacklist';
        break;
      case 3:
        outputState = 3;
        logResult = 'unsold';
        break;
      default:
        outputState = 4;
        unexpectedError = true;
        logResult = 'error';
    }

    const updated = await db.one('SELECT entry_time FROM tickets WHERE id = ?', [ticket.id]);
    await db.execute(
      'INSERT INTO check_logs (event_id, ticket_id, api_key_id, user_id, scanned_data, result, coser_name) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [logBase.event_id, logBase.ticket_id, logBase.api_key_id, logBase.user_id, logBase.scanned_data, logResult, coserName]
    );

    res.json({
      error: false,
      ticket_number: ticket.ticket_number,
      name: type ? type.name : '',
      id: ticket.id,
      // 旧票导入时保留的原始 ID，供旧客户端优先展示
      legacy_id: ticket.legacy_id,
      ticket_state: outputState,
      db_state: dbState,
      unexpected_error: unexpectedError,
      repeated,
      coser_name: coserName,
      // 新增字段（旧客户端可忽略）
      event_id: event.id,
      event_name: event.name,
      prefix: type ? type.prefix : '',
      entry_time: updated ? updated.entry_time : null,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: true, description: err.message });
    }
    next(err);
  }
}

router.post('/check', express.urlencoded({ extended: false }), checkHandler);

// 供原生应用选择活动
router.get('/events/active', asyncHandler(async (req, res) => {
  const auth = await resolveCheckAuth(req);
  await sweepArchived();
  let rows;
  if (auth.type === 'apikey' && auth.key.event_id) {
    rows = await db.query("SELECT id, name, venue, start_time, end_time FROM events WHERE status = 'active' AND id = ?", [auth.key.event_id]);
  } else {
    rows = await db.query("SELECT id, name, venue, start_time, end_time FROM events WHERE status = 'active' ORDER BY id");
  }
  res.json({ error: false, rows });
}));

// 检票端 Web：最近检票记录
router.get('/check/recent', requireAuth('admin', 'checker'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.query.event_id, 10);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
  const rows = await db.query(
    `SELECT l.id, l.result, l.coser_name, l.created_at, t.ticket_number, tt.name AS type_name
     FROM check_logs l
     LEFT JOIN tickets t ON l.ticket_id = t.id
     LEFT JOIN ticket_types tt ON t.type_id = tt.id
     WHERE l.event_id = ? ORDER BY l.id DESC LIMIT ?`,
    [eventId, limit]
  );
  res.json({ rows });
}));

module.exports = router;
module.exports.checkHandler = checkHandler;