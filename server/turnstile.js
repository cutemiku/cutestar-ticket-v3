// Cloudflare Turnstile 人机验证：配置 TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY 后启用
const SITE_KEY = process.env.TURNSTILE_SITE_KEY || '';
const SECRET_KEY = process.env.TURNSTILE_SECRET_KEY || '';

function enabled() {
  return Boolean(SECRET_KEY);
}

// 校验一次性 token，返回 { ok, reason }
async function verify(token, remoteip) {
  if (!enabled()) return { ok: true };
  if (!token) return { ok: false, reason: '请先完成人机验证' };
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: SECRET_KEY, response: String(token), remoteip }),
    });
    const data = await r.json();
    if (data.success) return { ok: true };
    return { ok: false, reason: '人机验证失败，请重新勾选后重试' };
  } catch {
    // 验证服务不可用时不放行，避免形同虚设
    return { ok: false, reason: '人机验证服务暂时不可用，请稍后重试' };
  }
}

module.exports = { SITE_KEY, enabled, verify };
