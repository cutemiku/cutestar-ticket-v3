const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { signToken, requireAuth } = require('../auth');
const { asyncHandler, HttpError, rateLimit } = require('../utils');
const turnstile = require('../turnstile');

const router = express.Router();

// 登录防爆破：同一 IP+账号 连续失败 5 次锁定 15 分钟（内存计数，重启即清）
const FAIL_LIMIT = 5;
const LOCK_MS = 15 * 60 * 1000;
const failRecords = new Map();
function failKey(req) {
  return `${req.ip}|${String((req.body && req.body.username) || '').trim().toLowerCase()}`;
}
function lockedRemainMs(key) {
  const rec = failRecords.get(key);
  if (!rec) return 0;
  if (rec.until <= Date.now()) { failRecords.delete(key); return 0; }
  return rec.until - Date.now();
}
function recordFail(key) {
  const rec = failRecords.get(key) || { count: 0, until: 0 };
  rec.count += 1;
  if (rec.count >= FAIL_LIMIT) { rec.until = Date.now() + LOCK_MS; rec.count = 0; }
  failRecords.set(key, rec);
  if (failRecords.size > 10000) {
    const now = Date.now();
    for (const [k, v] of failRecords) if (v.until <= now && v.count === 0) failRecords.delete(k);
  }
}

router.post('/login', rateLimit({ windowMs: 60000, max: 10 }), asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) throw new HttpError(400, '请输入用户名和密码');

  const key = failKey(req);
  const remain = lockedRemainMs(key);
  if (remain > 0) {
    return res.status(429).json({ error: true, description: `失败次数过多，账号已临时锁定，请 ${Math.ceil(remain / 60000)} 分钟后再试` });
  }

  if (turnstile.enabled()) {
    const cf = await turnstile.verify(req.body && req.body.cfToken, req.ip);
    if (!cf.ok) throw new HttpError(400, cf.reason);
  }

  const user = await db.one('SELECT * FROM users WHERE username = ?', [String(username).trim()]);
  if (!user || !user.enabled || !bcrypt.compareSync(String(password), user.password_hash)) {
    recordFail(key);
    throw new HttpError(401, '用户名或密码错误');
  }
  failRecords.delete(key);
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