const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { asyncHandler } = require('../utils');

const router = express.Router();

router.get('/events/:eventId/check-logs', requireAuth('admin'), asyncHandler(async (req, res) => {
  const eventId = parseInt(req.params.eventId, 10);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 20));
  const where = ['l.event_id = ?'];
  const params = [eventId];
  if (req.query.result) {
    where.push('l.result = ?');
    params.push(req.query.result);
  }
  const whereSql = where.join(' AND ');
  const total = (await db.one(`SELECT COUNT(*) AS c FROM check_logs l WHERE ${whereSql}`, params)).c;
  const rows = await db.query(
    `SELECT l.*, t.ticket_number, k.name AS key_name, u.username AS user_name
     FROM check_logs l
     LEFT JOIN tickets t ON l.ticket_id = t.id
     LEFT JOIN api_keys k ON l.api_key_id = k.id
     LEFT JOIN users u ON l.user_id = u.id
     WHERE ${whereSql} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  res.json({ rows, total, page, pageSize });
}));

module.exports = router;