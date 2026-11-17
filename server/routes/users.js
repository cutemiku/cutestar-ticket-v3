const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { requireAuth } = require('../auth');
const { asyncHandler, HttpError } = require('../utils');

const router = express.Router();
router.use(requireAuth('admin'));

const ROLES = ['admin', 'seller', 'checker'];

router.get('/', asyncHandler(async (req, res) => {
  const rows = await db.query(
    'SELECT id, username, role, display_name, enabled, created_at, last_login FROM users ORDER BY id'
  );
  res.json({ rows });
}));

router.post('/', asyncHandler(async (req, res) => {
  const { username, password, role, display_name } = req.body || {};
  if (!username || !/^[A-Za-z0-9_-]{3,32}$/.test(String(username))) throw new HttpError(400, '用户名需为 3-32 位字母/数字/下划线');
  if (!password || String(password).length < 6) throw new HttpError(400, '密码至少 6 位');
  if (!ROLES.includes(role)) throw new HttpError(400, '无效的角色');
  const exists = await db.one('SELECT id FROM users WHERE username = ?', [String(username)]);
  if (exists) throw new HttpError(400, '用户名已存在');
  const result = await db.execute(
    'INSERT INTO users (username, password_hash, role, display_name) VALUES (?, ?, ?, ?)',
    [String(username), bcrypt.hashSync(String(password), 10), role, String(display_name || username)]
  );
  res.json({ id: result.insertId });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const target = await db.one('SELECT * FROM users WHERE id = ?', [id]);
  if (!target) throw new HttpError(404, '账号不存在');
  const { display_name, role, enabled, password } = req.body || {};
  if (role !== undefined) {
    if (!ROLES.includes(role)) throw new HttpError(400, '无效的角色');
    if (target.role === 'admin' && role !== 'admin') {
      const c = await db.one("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND enabled = 1");
      if (c.c <= 1) throw new HttpError(400, '至少保留一个管理员账号');
    }
    await db.execute('UPDATE users SET role = ? WHERE id = ?', [role, id]);
  }
  if (display_name !== undefined) await db.execute('UPDATE users SET display_name = ? WHERE id = ?', [String(display_name).slice(0, 64), id]);
  if (enabled !== undefined) {
    if (id === req.user.id) throw new HttpError(400, '不能停用自己的账号');
    if (target.role === 'admin' && !enabled) {
      const c = await db.one("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND enabled = 1");
      if (c.c <= 1) throw new HttpError(400, '至少保留一个启用的管理员账号');
    }
    await db.execute('UPDATE users SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]);
  }
  if (password) {
    if (String(password).length < 6) throw new HttpError(400, '密码至少 6 位');
    await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(String(password), 10), id]);
  }
  res.json({ ok: true });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (id === req.user.id) throw new HttpError(400, '不能删除自己的账号');
  const target = await db.one('SELECT role FROM users WHERE id = ?', [id]);
  if (!target) throw new HttpError(404, '账号不存在');
  if (target.role === 'admin') {
    const c = await db.one("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'");
    if (c.c <= 1) throw new HttpError(400, '至少保留一个管理员账号');
  }
  await db.execute('DELETE FROM users WHERE id = ?', [id]);
  res.json({ ok: true });
}));

module.exports = router;