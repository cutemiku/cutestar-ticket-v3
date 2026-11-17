const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { signToken, requireAuth } = require('../auth');
const { asyncHandler, HttpError } = require('../utils');

const router = express.Router();

router.post('/login', asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) throw new HttpError(400, '请输入用户名和密码');
  const user = await db.one('SELECT * FROM users WHERE username = ?', [String(username).trim()]);
  if (!user || !user.enabled || !bcrypt.compareSync(String(password), user.password_hash)) {
    throw new HttpError(401, '用户名或密码错误');
  }
  await db.execute('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id]);
  const token = signToken(user);
  res.json({
    token,
    user: { id: user.id, username: user.username, role: user.role, display_name: user.display_name },
  });
}));

router.get('/me', requireAuth(), asyncHandler(async (req, res) => {
  res.json({ user: req.user });
}));

router.post('/change-password', requireAuth(), asyncHandler(async (req, res) => {
  const { old_password, new_password } = req.body || {};
  if (!new_password || String(new_password).length < 6) throw new HttpError(400, '新密码至少 6 位');
  const user = await db.one('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!bcrypt.compareSync(String(old_password || ''), user.password_hash)) {
    throw new HttpError(400, '原密码错误');
  }
  await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(String(new_password), 10), req.user.id]);
  res.json({ ok: true });
}));

module.exports = router;