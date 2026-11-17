// 统一 API 客户端：JWT 存 localStorage，401 自动清除凭据
const TOKEN_KEY = 'nova_token';
const USER_KEY = 'nova_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}
export function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user || {}));
}
export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}
export function cachedUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}

export class ApiError extends Error {
  constructor(status, description) {
    super(description || '请求失败');
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, headers = {}, formData } = {}) {
  const opts = { method, headers: { ...headers } };
  const token = getToken();
  if (token) opts.headers.Authorization = `Bearer ${token}`;
  if (formData) {
    opts.body = formData;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path.startsWith('/api') ? path : '/api' + path, opts);
  if (res.status === 401) {
    clearSession();
    throw new ApiError(401, '登录已过期，请重新登录');
  }
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    if (!res.ok) throw new ApiError(res.status, '请求失败');
    return res;
  }
  const data = await res.json();
  if (!res.ok || data.error === true) {
    throw new ApiError(res.status, data.description || data.message || '请求失败');
  }
  return data;
}

// 下载文件（CSV 导出）
export async function download(path, filename) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, '导出失败');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}