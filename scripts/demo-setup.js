// 浏览器验证用的演示数据准备。凭据从 .env 读取，令牌仅存内存。
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const config = require('../server/config');
const fs = require('fs');
const BASE = `http://localhost:${config.port}`;
let token = null;

async function api(method, url, body, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (token) opts.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(BASE + url, opts);
  return res.json();
}

(async () => {
  const login = await api('POST', '/api/auth/login', { username: config.adminUsername, password: config.adminPassword });
  token = login.token;

  const ev = await api('POST', '/api/events', {
    name: '萌星球动漫嘉年华', venue: '星海会展中心',
    start_time: '2026-12-01 09:00:00', end_time: '2026-12-02 18:00:00',
    default_coser_name: '星际旅人',
  });
  const eventId = ev.id;
  await api('POST', `/api/events/${eventId}/activate`);

  const vip = await api('POST', `/api/events/${eventId}/types`, { name: 'VIP票', prefix: 'VIP', price: 128, color: '#d946ef' });
  const std = await api('POST', `/api/events/${eventId}/types`, { name: '普通票', prefix: 'STD', price: 60, color: '#6d5ae0' });

  await api('POST', `/api/events/${eventId}/tickets/generate`, { type_id: vip.id, count: 20 });
  await api('POST', `/api/events/${eventId}/tickets/generate`, { type_id: std.id, count: 60 });

  const list = await api('GET', `/api/events/${eventId}/tickets?pageSize=100`);
  const rows = list.rows;
  // 售出前 40 张
  for (let i = 0; i < 40; i++) await api('PATCH', `/api/tickets/${rows[i].id}`, { action: 'sell' });
  // 检票前 15 张
  for (let i = 0; i < 15; i++) await api('PATCH', `/api/tickets/${rows[i].id}`, { action: 'check' });
  // 黑名单 1 张
  await api('PATCH', `/api/tickets/${rows[50].id}`, { action: 'blacklist' });
  // 给几张票登记圈名（已检票的 + 已售未检的，便于检票端问候演示）
  const names = ['星野遥', '初音未来', '洛天依', '绫波丽', '时崎狂三'];
  for (let i = 0; i < names.length; i++) {
    await api('PATCH', `/api/tickets/${rows[i].id}`, { action: 'cn', value: names[i] });
  }
  await api('PATCH', `/api/tickets/${rows[15].id}`, { action: 'cn', value: '雾雨魔理沙' });
  await api('PATCH', `/api/tickets/${rows[16].id}`, { action: 'cn', value: '博丽灵梦' });

  // 导入用户提供的旧版票
  const csvPath = path.resolve(__dirname, '..', '旧版票信息（节选）.csv');
  if (fs.existsSync(csvPath)) {
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(csvPath)], { type: 'text/csv' }), 'legacy.csv');
    const preview = await fetch(BASE + '/api/import/preview', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form }).then(r => r.json());
    await api('POST', '/api/import/commit', {
      import_id: preview.import_id, event_id: eventId,
      type_map: preview.distinct_names.map(n => ({ name: n.name, prefix: n.prefix })),
      default_state: 'keep',
    });
  }

  // 设备密钥
  await api('POST', '/api/keys', { name: '东门闸机1号', event_id: eventId });

  const stats = await api('GET', `/api/events/${eventId}/stats`);
  console.log('演示活动已就绪 id=' + eventId, JSON.stringify(stats.counts));
  console.log('示例票号:', rows.slice(0, 3).map(r => r.ticket_number).join(', '));
  console.log('已检票示例(用于检票端重复入场演示):', rows[0].ticket_number, rows[0].ticket_data);
  console.log('未售表示例(用于售票端演示):', rows[60].ticket_number, rows[60].ticket_data);
})().catch(e => { console.error('setup failed:', e); process.exit(1); });