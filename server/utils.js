const crypto = require('crypto');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// 新版票数据：随机 16 字节的 base64url（22 字符），不再使用 AES
function newTicketData() {
  return crypto.randomBytes(16).toString('base64url');
}

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

// 旧系统检票前会移除非 Base64 字符；新版先精确匹配，失败时按旧规则清洗重试
function legacyClean(str) {
  return String(str).replace(/[^A-Za-z0-9+/=]/g, '');
}

function normalizeScanned(raw) {
  return String(raw == null ? '' : raw).trim();
}

// 生成 CSV（带 BOM，Excel 友好）
function buildCsv(headers, rows) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [headers.map(esc).join(',')];
  for (const row of rows) lines.push(row.map(esc).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

function parseIntSafe(v, fallback = 0) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

// 简单内存限流（公开接口防滥用）
function rateLimit({ windowMs = 60000, max = 30 } = {}) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    let rec = hits.get(key);
    if (!rec || now - rec.start > windowMs) {
      rec = { start: now, count: 0 };
      hits.set(key, rec);
    }
    rec.count += 1;
    if (rec.count > max) {
      return res.status(429).json({ error: true, description: '请求过于频繁，请稍后再试' });
    }
    next();
  };
}

module.exports = {
  HttpError,
  asyncHandler,
  newTicketData,
  sha256,
  legacyClean,
  normalizeScanned,
  buildCsv,
  parseIntSafe,
  rateLimit,
};