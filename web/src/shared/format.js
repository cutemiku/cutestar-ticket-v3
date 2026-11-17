export const STATE = {
  0: { label: '已售未检', short: '已售', color: '#3b82f6', type: 'primary' },
  1: { label: '已检票', short: '已检', color: '#22c55e', type: 'success' },
  2: { label: '黑名单', short: '黑名单', color: '#ef4444', type: 'danger' },
  3: { label: '未售出', short: '未售', color: '#94a3b8', type: 'info' },
};

export const CHECK_RESULT = {
  ok: { label: '首次入场', color: '#22c55e' },
  repeated: { label: '重复入场', color: '#f59e0b' },
  blacklist: { label: '黑名单', color: '#ef4444' },
  unsold: { label: '未售出', color: '#3b82f6' },
  not_found: { label: '无效票', color: '#64748b' },
  error: { label: '异常', color: '#64748b' },
};

export const EVENT_STATUS = {
  draft: { label: '草稿', type: 'info' },
  active: { label: '进行中', type: 'success' },
  archived: { label: '已归档', type: 'warning' },
};

export const ROLE = {
  admin: '管理员',
  seller: '售票员',
  checker: '检票员',
};

export function fmtTime(v) {
  if (!v) return '—';
  return String(v).replace('T', ' ').slice(0, 19);
}

export function fmtShortTime(v) {
  if (!v) return '—';
  return String(v).replace('T', ' ').slice(5, 16);
}