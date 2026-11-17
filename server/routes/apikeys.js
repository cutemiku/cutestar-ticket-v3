const express = require('express');
const db = require('../db');
const { requireAuth, randomApiKey } = require('../auth');
const { asyncHandler, HttpError, sha256 } = require('../utils');

const router = express.Router();
router.use(requireAuth('admin'));

router.get('/', asyncHandler(async (req, res) => {
  const rows = await db.query(
    `SELECT k.id, k.name, k.key_hint, k.event_id, k.enabled, k.created_at, k.last_used_at, e.name AS event_name
     FROM api_keys k LEFT JOIN events e ON k.event_id = e.id ORDER BY k.id DESC`
  );
  res.json({ rows });
}));

router.post('/', asyncHandler(async (req, res) => {
  const { name, event_id } = req.body || {};
  if (!name || !String(name).trim()) throw new HttpError(400, '请输入密钥名称（如：东门闸机1号）');
  if (event_id) {
    const e = await db.one('SELECT id FROM events WHERE id = ?', [event_id]);
    if (!e) throw new HttpError(400, '绑定的活动不存在');
  }
  const key = randomApiKey();
  const result = await db.execute(
    'INSERT INTO api_keys (name, key_hash, key_hint, event_id) VALUES (?, ?, ?, ?)',
    [String(name).trim().slice(0, 64), sha256(key), key.slice(0, 10) + '…', event_id || null]
  );
  // 明文密钥仅在创建时返回一次
  res.json({ id: result.insertId, key, hint: key.slice(0, 10) + '…' });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const row = await db.one('SELECT * FROM api_keys WHERE id = ?', [req.params.id]);
  if (!row) throw new HttpError(404, '密钥不存在');
  const { name, enabled, event_id } = req.body || {};
  if (event_id !== undefined && event_id !== null && event_id !== '') {
    const e = await db.one('SELECT id FROM events WHERE id = ?', [event_id]);
    if (!e) throw new HttpError(400, '绑定的活动不存在');
  }
  await db.execute('UPDATE api_keys SET name = ?, enabled = ?, event_id = ? WHERE id = ?', [
    name !== undefined ? String(name).trim().slice(0, 64) : row.name,
    enabled !== undefined ? (enabled ? 1 : 0) : row.enabled,
    event_id !== undefined ? (event_id || null) : row.event_id,
    row.id,
  ]);
  res.json({ ok: true });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await db.execute('DELETE FROM api_keys WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
}));

module.exports = router;