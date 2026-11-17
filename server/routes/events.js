const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { asyncHandler, HttpError } = require('../utils');

const router = express.Router();

// 自动归档：结束时间已过的进行中活动 → archived（历史门票保留可翻阅）
async function sweepArchived() {
  await db.execute(
    "UPDATE events SET status = 'archived', archived_at = NOW() WHERE status = 'active' AND end_time IS NOT NULL AND end_time < NOW()"
  );
}

// 终端（检票/售票）可用的进行中活动列表
router.get('/active/list', requireAuth('admin', 'seller', 'checker'), asyncHandler(async (req, res) => {
  await sweepArchived();
  const rows = await db.query(
    "SELECT id, name, venue, start_time, end_time, default_coser_name FROM events WHERE status = 'active' ORDER BY start_time IS NULL, start_time"
  );
  res.json({ rows });
}));

router.get('/', requireAuth('admin'), asyncHandler(async (req, res) => {
  await sweepArchived();
  const status = req.query.status;
  let sql = `SELECT e.*,
      (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id) AS ticket_count,
      (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.state = 1) AS checked_count
    FROM events e`;
  const params = [];
  if (status && ['draft', 'active', 'archived'].includes(status)) {
    sql += ' WHERE e.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY e.id DESC';
  const rows = await db.query(sql, params);
  res.json({ rows });
}));

router.post('/', requireAuth('admin'), asyncHandler(async (req, res) => {
  const { name, venue, description, start_time, end_time, default_coser_name } = req.body || {};
  if (!name || !String(name).trim()) throw new HttpError(400, '请输入活动名称');
  const result = await db.execute(
    'INSERT INTO events (name, venue, description, start_time, end_time, default_coser_name) VALUES (?, ?, ?, ?, ?, ?)',
    [
      String(name).trim().slice(0, 100),
      String(venue || '').slice(0, 200),
      String(description || '').slice(0, 500),
      start_time || null,
      end_time || null,
      String(default_coser_name || '星际旅人').slice(0, 64),
    ]
  );
  res.json({ id: result.insertId });
}));

router.get('/:id', requireAuth('admin'), asyncHandler(async (req, res) => {
  const row = await db.one('SELECT * FROM events WHERE id = ?', [req.params.id]);
  if (!row) throw new HttpError(404, '活动不存在');
  res.json(row);
}));

router.patch('/:id', requireAuth('admin'), asyncHandler(async (req, res) => {
  const row = await db.one('SELECT * FROM events WHERE id = ?', [req.params.id]);
  if (!row) throw new HttpError(404, '活动不存在');
  const { name, venue, description, start_time, end_time, default_coser_name } = req.body || {};
  await db.execute(
    'UPDATE events SET name = ?, venue = ?, description = ?, start_time = ?, end_time = ?, default_coser_name = ? WHERE id = ?',
    [
      name !== undefined ? String(name).trim().slice(0, 100) : row.name,
      venue !== undefined ? String(venue).slice(0, 200) : row.venue,
      description !== undefined ? String(description).slice(0, 500) : row.description,
      start_time !== undefined ? (start_time || null) : row.start_time,
      end_time !== undefined ? (end_time || null) : row.end_time,
      default_coser_name !== undefined ? String(default_coser_name).slice(0, 64) : row.default_coser_name,
      row.id,
    ]
  );
  res.json({ ok: true });
}));

router.post('/:id/activate', requireAuth('admin'), asyncHandler(async (req, res) => {
  const row = await db.one('SELECT * FROM events WHERE id = ?', [req.params.id]);
  if (!row) throw new HttpError(404, '活动不存在');
  if (row.status === 'archived') throw new HttpError(400, '已归档活动请先恢复为草稿');
  await db.execute("UPDATE events SET status = 'active', archived_at = NULL WHERE id = ?", [row.id]);
  res.json({ ok: true });
}));

router.post('/:id/archive', requireAuth('admin'), asyncHandler(async (req, res) => {
  const row = await db.one('SELECT * FROM events WHERE id = ?', [req.params.id]);
  if (!row) throw new HttpError(404, '活动不存在');
  await db.execute("UPDATE events SET status = 'archived', archived_at = NOW() WHERE id = ?", [row.id]);
  res.json({ ok: true });
}));

router.post('/:id/restore', requireAuth('admin'), asyncHandler(async (req, res) => {
  const row = await db.one('SELECT * FROM events WHERE id = ?', [req.params.id]);
  if (!row) throw new HttpError(404, '活动不存在');
  if (row.status !== 'archived') throw new HttpError(400, '仅已归档活动可恢复');
  await db.execute("UPDATE events SET status = 'draft', archived_at = NULL WHERE id = ?", [row.id]);
  res.json({ ok: true });
}));

module.exports = router;
module.exports.sweepArchived = sweepArchived;