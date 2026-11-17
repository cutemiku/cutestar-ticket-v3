const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const config = require('./config');
const db = require('./db');
const { HttpError, sha256 } = require('./utils');

function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, display_name: user.display_name },
    config.jwtSecret,
    { expiresIn: config.jwtExpires }
  );
}

// Web 端 JWT 认证（可指定允许的角色）
function requireAuth(...roles) {
  return async (req, res, next) => {
    try {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : null;
      if (!token) throw new HttpError(401, '未登录');
      let payload;
      try {
        payload = jwt.verify(token, config.jwtSecret);
      } catch {
        throw new HttpError(401, '登录已过期，请重新登录');
      }
      const user = await db.one('SELECT id, username, role, display_name, enabled FROM users WHERE id = ?', [payload.id]);
      if (!user || !user.enabled) throw new HttpError(401, '账号不存在或已停用');
      if (roles.length && !roles.includes(user.role)) throw new HttpError(403, '没有权限执行此操作');
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

// 开放 API 密钥认证：校验 X-API-Key 并检查权限范围（check=检票，request=外部提单/查单）
async function resolveApiKey(req, requiredScope) {
  const apiKey = req.headers['x-api-key'] || req.query.api_key || (req.body && req.body.api_key);
  if (!apiKey) throw new HttpError(401, '缺少认证：请提供 X-API-Key 请求头');
  const key = await db.one('SELECT * FROM api_keys WHERE key_hash = ? AND enabled = 1', [sha256(String(apiKey))]);
  if (!key) throw new HttpError(401, '无效的API密钥');
  const scopes = String(key.scopes || 'check').split(',').map((s) => s.trim()).filter(Boolean);
  if (requiredScope && !scopes.includes(requiredScope)) {
    throw new HttpError(403, `该密钥没有 ${requiredScope} 权限`);
  }
  db.execute('UPDATE api_keys SET last_used_at = NOW() WHERE id = ?', [key.id]).catch(() => {});
  return key;
}

// 开放检票 API 认证：X-API-Key（设备密钥，需 check 权限）或 JWT（检票员账号）
async function resolveCheckAuth(req) {
  const apiKey = req.headers['x-api-key'] || req.query.api_key || (req.body && req.body.api_key);
  if (apiKey) {
    const key = await resolveApiKey(req, 'check');
    return { type: 'apikey', key };
  }
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw new HttpError(401, '登录已过期，请重新登录');
    }
    const user = await db.one('SELECT id, username, role, display_name, enabled FROM users WHERE id = ?', [payload.id]);
    if (!user || !user.enabled) throw new HttpError(401, '账号不存在或已停用');
    if (!['admin', 'checker'].includes(user.role)) throw new HttpError(403, '该账号没有检票权限');
    return { type: 'user', user };
  }
  throw new HttpError(401, '缺少认证：请提供 X-API-Key 请求头或登录令牌');
}

function randomApiKey() {
  return 'tk_' + crypto.randomBytes(24).toString('base64url');
}

module.exports = { signToken, requireAuth, resolveCheckAuth, resolveApiKey, randomApiKey };