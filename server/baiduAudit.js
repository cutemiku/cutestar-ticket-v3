// 百度云内容安全 API —— 圈名登记内容审核
// 与旧版 v2/coser_name/coser_name_manager.php 同款方案：提交时同步审核，不过审拒绝写库。
// .env 配置 BAIDU_API_KEY / BAIDU_SECRET_KEY 后启用；未配置则跳过审核（本地开发默认）。
const config = require('./config');

const OAUTH_URL = 'https://aip.baidubce.com/oauth/2.0/token';
const CENSOR_URL = 'https://aip.baidubce.com/rest/2.0/solution/v1/text_censor/v2/user_defined';
const TIMEOUT_MS = 5000;

let cached = { token: '', expiresAt: 0 };
let warnedUnconfigured = false;

function enabled() {
  if (!config.baiduApiKey || !config.baiduSecretKey) {
    if (!warnedUnconfigured) {
      warnedUnconfigured = true;
      console.warn('[cn-audit] 未配置 BAIDU_API_KEY/BAIDU_SECRET_KEY，圈名登记暂不进行内容审核');
    }
    return false;
  }
  return true;
}

async function request(url, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getToken() {
  if (cached.token && Date.now() < cached.expiresAt - 60000) return cached.token;
  const url = `${OAUTH_URL}?grant_type=client_credentials`
    + `&client_id=${encodeURIComponent(config.baiduApiKey)}`
    + `&client_secret=${encodeURIComponent(config.baiduSecretKey)}`;
  const j = await request(url, { method: 'POST' });
  if (!j.access_token) throw new Error(j.error_description || j.error || '获取百度 Access Token 失败');
  cached = { token: j.access_token, expiresAt: Date.now() + (Number(j.expires_in) || 0) * 1000 };
  return cached.token;
}

// 审核一段文本 → { pass: boolean, message: string }
// conclusionType: 1=通过 2=不通过 3=疑似 4=通过(含风险) —— 与旧版一致，仅 2 拒绝
async function auditText(text) {
  const token = await getToken();
  const body = new URLSearchParams({ text });
  const j = await request(`${CENSOR_URL}?access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (j.error_code) {
    cached.token = ''; // token 失效则丢弃，下次调用重新获取
    throw new Error(j.error_msg || `百度审核接口错误 ${j.error_code}`);
  }
  if (j.conclusionType === 2) {
    const item = Array.isArray(j.data) ? j.data[0] : null;
    return { pass: false, message: (item && item.msg) || '内容可能包含不合规信息' };
  }
  if (j.conclusionType === undefined || j.conclusionType === null) {
    throw new Error('百度审核接口返回未知结论');
  }
  return { pass: true, message: '' };
}

module.exports = { enabled, auditText };
