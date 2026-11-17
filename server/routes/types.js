const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { asyncHandler, HttpError } = require('../utils');

const router = express.Router();

// 票种列表（所有工作人员可看，用于售票/检票展示）
router.get('/events/:eventId/types', requireAuth('admin', 'seller', 'checker'), asyncHandler(async (req, res) => {
  const rows = await db.query(
    `SELECT tt.*, (SELECT COUNT(*) FROM tickets t WHERE t.type_id = tt.id) AS ticket_count
     FROM ticket_types tt WHERE tt.event_id = ? ORDER BY tt.id`,
    [req.params.eventId]
  );
  res.json({ rows });
}));

router.post('/events/:eventId/types', requireAuth('admin'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  const event = await db.one('SELECT id, status FROM events WHERE id = ?', [eventId]);
  if (!event) throw new HttpError(404, '活动不存在');
  const { name, prefix, price, color } = req.body || {};
  if (!name || !String(name).trim()) throw new HttpError(400, '请输入票种名称');
  const p = String(prefix || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,8}$/.test(p)) throw new HttpError(400, '前缀需为 1-8 位字母/数字');
  const dup = await db.one('SELECT id FROM ticket_types WHERE event_id = ? AND prefix = ?', [eventId, p]);
  if (dup) throw new HttpError(400, '该前缀已被使用');
  const result = await db.execute(
    'INSERT INTO ticket_types (event_id, name, prefix, price, color) VALUES (?, ?, ?, ?, ?)',
    [eventId, String(name).trim().slice(0, 50), p, price === '' || price == null ? null : Number(price), String(color || '').slice(0, 16)]
  );
  res.json({ id: result.insertId });
}));

router.patch('/types/:id', requireAuth('admin'), asyncHandler(async (req, res) => {
  const row = await db.one('SELECT * FROM ticket_types WHERE id = ?', [req.params.id]);
  if (!row) throw new HttpError(404, '票种不存在');
  const { name, prefix, price, color } = req.body || {};
  let p = row.prefix;
  if (prefix !== undefined) {
    p = String(prefix).trim().toUpperCase();
    if (!/^[A-Z0-9]{1,8}$/.test(p)) throw new HttpError(400, '前缀需为 1-8 位字母/数字');
    const dup = await db.one('SELECT id FROM ticket_types WHERE event_id = ? AND prefix = ? AND id <> ?', [row.event_id, p, row.id]);
    if (dup) throw new HttpError(400, '该前缀已被使用');
  }
  await db.execute('UPDATE ticket_types SET name = ?, prefix = ?, price = ?, color = ? WHERE id = ?', [
    name !== undefined ? String(name).trim().slice(0, 50) : row.name,
    p,
    price !== undefined ? (price === '' || price == null ? null : Number(price)) : row.price,
    color !== undefined ? String(color).slice(0, 16) : row.color,
    row.id,
  ]);
  res.json({ ok: true });
}));

router.delete('/types/:id', requireAuth('admin'), asyncHandler(async (req, res) => {
  const row = await db.one('SELECT * FROM ticket_types WHERE id = ?', [req.params.id]);
  if (!row) throw new HttpError(404, '票种不存在');
  const c = await db.one('SELECT COUNT(*) AS c FROM tickets WHERE type_id = ?', [row.id]);
  if (c.c > 0) throw new HttpError(400, '该票种下已有门票，不能删除');
  await db.execute('DELETE FROM ticket_types WHERE id = ?', [row.id]);
  res.json({ ok: true });
}));

module.exports = router;