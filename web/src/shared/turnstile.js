// Cloudflare Turnstile 显式渲染封装（登录框 / 圈名登记共用）
let scriptPromise = null;

export function loadTurnstile() {
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { scriptPromise = null; reject(new Error('验证码脚本加载失败')); };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

// 渲染小部件，返回 widgetId（供 remove 重挂）
export function renderTurnstile(el, sitekey, onToken) {
  return window.turnstile.render(el, {
    sitekey,
    theme: 'light',
    size: 'flexible',
    callback: onToken,
    'expired-callback': () => onToken(''),
    'error-callback': () => onToken(''),
  });
}

export function removeTurnstile(widgetId) {
  if (widgetId != null && window.turnstile) {
    try { window.turnstile.remove(widgetId); } catch { /* 已移除 */ }
  }
}
