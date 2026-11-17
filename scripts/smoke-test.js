// 开发冒烟测试：凭据从 .env 读取，令牌仅保存在内存中，不写入任何文件。
// 用法: node scripts/smoke-test.js
process.env.NODE_NO_WARNINGS = '1';
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const config = require('../server/config');

const BASE = `http://localhost:${config.port}`;
let token = null;

async function api(method, url, body, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (token) opts.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(BASE + url, opts);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

function assert(cond, msg) {
  if (!cond) {
    console.error('  ✗ FAIL:', msg);
    process.exitCode = 1;
    throw new Error('assertion failed: ' + msg);
  }
  console.log('  ✓', msg);
}

(async () => {
  console.log('== 认证 ==');
  let r = await api('POST', '/api/auth/login', { username: config.adminUsername, password: config.adminPassword });
  assert(r.status === 200 && r.data.token, '管理员登录');
  token = r.data.token;

  console.log('== 活动与票种 ==');
  r = await api('POST', '/api/events', {
    name: '冒烟测试活动', venue: '测试场馆',
    start_time: '2027-01-01 09:00:00', end_time: '2027-01-02 18:00:00',
  });
  assert(r.status === 200 && r.data.id, '创建活动');
  const eventId = r.data.id;
  r = await api('POST', `/api/events/${eventId}/activate`);
  assert(r.data.ok, '激活活动');
  r = await api('POST', `/api/events/${eventId}/types`, { name: '普通票', prefix: 'SM', price: 60 });
  assert(r.data.id, '创建票种');
  const typeId = r.data.id;

  console.log('== 生成门票 ==');
  r = await api('POST', `/api/events/${eventId}/tickets/generate`, { type_id: typeId, count: 5 });
  assert(r.data.created === 5, '批量生成 5 张');
  r = await api('GET', `/api/events/${eventId}/tickets?pageSize=10`);
  assert(r.data.total === 5 && r.data.counts[3] === 5, '列表与状态统计');
  const ticket = r.data.rows[0];

  console.log('== 售票 ==');
  r = await api('PATCH', `/api/tickets/${ticket.id}`, { action: 'sell' });
  assert(r.data.ticket.state === 0, '售出 3→0');

  console.log('== 设备密钥 + 开放检票 API ==');
  r = await api('POST', '/api/keys', { name: '测试闸机', event_id: eventId });
  assert(r.data.key && r.data.key.startsWith('tk_'), '创建设备密钥');
  const apiKey = r.data.key;
  // 用 fetch 直接带 X-API-Key（不带 JWT）
  let res = await fetch(BASE + '/api/v1/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ ticket_data: ticket.ticket_data }),
  });
  let check = await res.json();
  assert(check.error === false && check.ticket_state === 0 && check.db_state === true, '首次检票成功（兼容字段）');
  assert(check.coser_name === '星际旅人', '默认 CN 返回');
  res = await fetch(BASE + '/api/v1/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ ticket_data: ticket.ticket_data }),
  });
  check = await res.json();
  assert(check.ticket_state === 1 && check.repeated === true, '重复入场检测');
  // 旧别名入口 + 表单格式
  res = await fetch(BASE + '/search.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-API-Key': apiKey },
    body: 'ticket_data=' + encodeURIComponent(ticket.ticket_data),
  });
  check = await res.json();
  assert(check.error === false && check.ticket_state === 1, '旧版 /search.php 别名 + 表单兼容');

  console.log('== CN 公开登记 ==');
  r = await api('POST', '/api/public/cn', { ticket_data: ticket.ticket_data, coser_name: '测试圈名' });
  assert(r.data.error === false && r.data.coser_name === '测试圈名', '登记 CN');
  res = await fetch(BASE + '/api/v1/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ ticket_data: ticket.ticket_data }),
  });
  check = await res.json();
  assert(check.coser_name === '测试圈名', '检票返回已登记 CN');
  r = await api('POST', '/api/public/cn', { ticket_number: ticket.ticket_number });
  assert(r.data.registered === true && r.data.coser_name === '测试圈名', '凭票号查询 CN');

  console.log('== 黑名单 / 退票 / 撤销 ==');
  r = await api('PATCH', `/api/tickets/${ticket.id}`, { action: 'blacklist' });
  assert(r.data.ticket.state === 2, '加入黑名单');
  res = await fetch(BASE + '/api/v1/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ ticket_data: ticket.ticket_data }),
  });
  check = await res.json();
  assert(check.ticket_state === 2, '黑名单票拦截');
  r = await api('PATCH', `/api/tickets/${ticket.id}`, { action: 'unblacklist' });
  assert(r.data.ticket.state === 0, '解除黑名单恢复已售');

  console.log('== 旧版 CSV 导入（用户提供的真实节选文件） ==');
  const fs = require('fs');
  const csvPath = path.resolve(__dirname, '..', '旧版票信息（节选）.csv');
  if (fs.existsSync(csvPath)) {
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(csvPath)], { type: 'text/csv' }), 'legacy.csv');
    res = await fetch(BASE + '/api/import/preview', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    const preview = await res.json();
    assert(preview.total === 2 && preview.mapping.data === 4, '预览解析 2 行并识别 ticket_data 列');
    assert(preview.distinct_names[0].name === '萌星球27冬' && preview.distinct_names[0].prefix === 'XC', '识别票种名与前缀');
    r = await api('POST', '/api/import/commit', {
      import_id: preview.import_id,
      event_id: eventId,
      type_map: preview.distinct_names.map((n) => ({ name: n.name, prefix: n.prefix })),
      default_state: 'keep',
    });
    assert(r.data.imported === 2, '导入 2 张旧票');
    // 用旧票二维码数据检票（先售出）
    r = await api('GET', `/api/events/${eventId}/tickets?q=XC0001`);
    const legacyTicket = r.data.rows.find((x) => x.ticket_number === 'XC0001');
    assert(legacyTicket && legacyTicket.ticket_data === 'zmkdT+I18vJVy4oEVFmnHw==', '旧票数据文本精确匹配');
    await api('PATCH', `/api/tickets/${legacyTicket.id}`, { action: 'sell' });
    res = await fetch(BASE + '/api/v1/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
      body: JSON.stringify({ ticket_data: 'zmkdT+I18vJVy4oEVFmnHw==' }),
    });
    check = await res.json();
    assert(check.error === false && check.ticket_state === 0 && check.ticket_number === 'XC0001', '已印刷旧票二维码检票成功');
    // 重复导入去重
    const form2 = new FormData();
    form2.append('file', new Blob([fs.readFileSync(csvPath)], { type: 'text/csv' }), 'legacy.csv');
    res = await fetch(BASE + '/api/import/preview', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form2 });
    const preview2 = await res.json();
    r = await api('POST', '/api/import/commit', {
      import_id: preview2.import_id, event_id: eventId,
      type_map: preview2.distinct_names.map((n) => ({ name: n.name, prefix: n.prefix })),
      default_state: 'keep',
    });
    assert(r.data.imported === 0 && r.data.skipped_duplicate === 2, '重复导入自动去重');
  } else {
    console.log('  (跳过：未找到用户 CSV 文件)');
  }

  console.log('== 导出 ==');
  res = await fetch(BASE + `/api/events/${eventId}/export?format=legacy`, { headers: { Authorization: `Bearer ${token}` } });
  const csv = await res.text();
  assert(csv.includes('ticket_data,ticket_number,ticket_name') && csv.includes('zmkdT+I18vJVy4oEVFmnHw=='), '旧版三列制票 CSV 导出');

  console.log('== 统计与日志 ==');
  r = await api('GET', `/api/events/${eventId}/stats`);
  assert(r.data.counts[1] >= 1 && r.data.by_type.length >= 2, '统计汇总');
  r = await api('GET', `/api/events/${eventId}/check-logs`);
  assert(r.data.total >= 5, '检票日志记录');

  console.log('== 积分扩展桩 ==');
  res = await fetch(BASE + '/api/v1/points/balance?ticket_data=x');
  assert(res.status === 501, '积分接口返回 501 占位');

  console.log('== 归档 ==');
  r = await api('POST', `/api/events/${eventId}/archive`);
  assert(r.data.ok, '手动归档');
  res = await fetch(BASE + '/api/v1/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ ticket_data: ticket.ticket_data }),
  });
  check = await res.json();
  assert(check.error === true, '归档后检票拒绝');
  r = await api('GET', `/api/events/${eventId}/tickets?pageSize=5`);
  assert(r.data.total === 7, '归档后历史门票仍可翻阅');
  r = await api('POST', `/api/events/${eventId}/restore`);
  assert(r.data.ok, '归档恢复');

  console.log('\n全部冒烟测试通过 ✔');
})().catch((err) => {
  console.error('\n冒烟测试中断:', err.message);
  process.exit(1);
});