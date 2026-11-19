const express = require('express');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const { seed } = require('./seed');
const { sweepArchived } = require('./routes/events');
const { checkHandler } = require('./routes/check');

const app = express();
// 仅信任本机反向代理（nginx 与 Node 同机部署）；trust proxy=true 会让客户端
// 伪造 X-Forwarded-For 改变 req.ip，从而绕过公开接口限流
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: false, limit: '10mb' }));

// 开放 API 与公开接口允许跨域（方便原生应用 / 不同域名的登记页调用）
app.use(['/api/v1', '/api/public', '/search.php'], (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ===== API 路由 =====
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/events', require('./routes/events'));
app.use('/api', require('./routes/types'));
app.use('/api', require('./routes/tickets'));
app.use('/api/import', require('./routes/import'));
app.use('/api/v1', require('./routes/check'));
app.use('/api', require('./routes/cn'));
app.use('/api/keys', require('./routes/apikeys'));
app.use('/api', require('./routes/logs'));
app.use('/api/v1/points', require('./routes/points'));
const ticketRequests = require('./routes/ticket-requests');
app.use('/api/v1/ticket-requests', ticketRequests.openRouter);
app.use('/api/ticket-requests', ticketRequests.adminRouter);

// 兼容旧版原生客户端的检票入口（响应格式与 2026-v1 search.php 一致）
app.post('/search.php', checkHandler);
app.get('/ping.php', (req, res) => res.json({ pong: true, time: new Date().toISOString() }));

// ===== 前端静态资源 =====
const dist = config.distDir;
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  const pages = { '/admin': 'admin.html', '/check': 'check.html', '/sell': 'sell.html', '/cn': 'cn.html' };
  for (const [route, file] of Object.entries(pages)) {
    // SPA 子路由回退（如 /admin/tickets）
    app.get([route, route + '/*'], (req, res) => res.sendFile(path.join(dist, file)));
  }
  app.get('/', (req, res) => res.sendFile(path.join(dist, 'portal.html')));
} else {
  app.get('/', (req, res) =>
    res.type('text').send('前端尚未构建。开发模式请访问 Vite 开发服务器（npm run dev），或先执行 npm run build。')
  );
}

// ===== 错误处理 =====
app.use((req, res) => res.status(404).json({ error: true, description: '接口不存在' }));
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({ error: true, description: err.message || '服务器内部错误' });
});

async function main() {
  await seed(); // 初始化数据库 + 首个管理员
  await sweepArchived();
  setInterval(() => sweepArchived().catch(() => {}), 60 * 60 * 1000).unref(); // 每小时自动归档过期活动
  ticketRequests.startReminderLoop(); // 发券申请超时未审提醒
  app.listen(config.port, () => {
    console.log(`[server] 星萌票务 Nova 已启动: http://localhost:${config.port}`);
  });
}

main().catch((err) => {
  console.error('[server] 启动失败:', err.message);
  process.exit(1);
});