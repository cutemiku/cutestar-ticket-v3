# 星萌票务 Nova（cutestar-ticketing-nova）

从 2019 年的「星萌检票姬 WEB 2.0」（PHP 7 + MySQL 5.x）重构而来的现代化漫展票务系统。
Node.js + Express + MySQL 后端，Vue 3 + Vite + Element Plus 前端，五个多页入口。

**六点需求对应：**

1. **旧票二维码兼容** —— 旧 `ticket_data`（AES 产物，仅当随机数用）按不透明字符串原样存储，检票按文本精确匹配，另有 Base64 清洗、票号大写两级兜底；已印刷的旧票可直接导入使用。
2. **CN 圈名系统** —— 游客免登录自助登记圈名；检票成功时响应带 `coser_name`，检票员可个性化问候。场内积分打卡以 `tickets.points` / `play_state` 字段 + `bus.js` 事件总线 + `/api/v1/points/*`（501 占位）预留扩展。餐馆点餐（order/）已排除。
3. **三端架构** —— 检票端 `/check`、售票端 `/sell`、管理端 `/admin`，操作逻辑全新设计；管理端内置**旧票导入**向导（兼容老版 CSV 导出与 SQL dump，GBK/UTF-8 自动识别，按文本匹配去重）。
4. **活动制 + 自动归档** —— 后台创建活动 → 按活动分发门票；`end_time` 过期后每小时自动归档（`draft → active → archived`），归档门票只读、可翻阅、可恢复，无需手动删库。
5. **开放检票 API** —— `POST /api/v1/check`（别名 `/search.php`），响应字段与旧版 `search.php` 完全兼容，`X-API-Key` 或 JWT 认证，方便接 Windows/Linux 原生应用与串口闸机。
6. 本 README 即部署与接入文档。

## 页面入口

| 端 | 路径 | 说明 |
|---|---|---|
| 门户 | `/` | 深色导航页，四入口卡片 |
| 管理端 | `/admin` | 活动/票种/门票/导入/日志/密钥/账号/统计 |
| 检票端 | `/check` | 扫码 + 手动输入，音效与结果覆盖层，最近记录 |
| 售票端 | `/sell` | 查票/扫码 → 售出、退票，线下收款记账 |
| CN 登记 | `/cn` | 免登录自助登记 / 查询圈名 |

## 技术栈

- 后端：Node.js、Express 4、mysql2、jsonwebtoken、bcryptjs、multer、csv-parse、iconv-lite
- 前端：Vue 3、Vite 6（5 入口多页）、Element Plus、vue-router、echarts（按需）、html5-qrcode
- 数据库：MySQL 5.7+ / MariaDB（本地开发用便携 MariaDB 11.4，端口 3307）

## 目录结构

```
server/          Express 后端
  index.js       装配 + SPA 回退 + /search.php 别名 + 每小时归档扫描
  schema.js      8 张表自动建表
  seed.js        首次启动创建管理员（读 .env 的 ADMIN_*）
  auth.js        JWT + 设备密钥（X-API-Key）
  bus.js         事件总线（checkin 事件，积分扩展点）
  routes/        auth/users/events/types/tickets/import/check/cn/apikeys/logs/points
web/             Vite 前端源码
  src/{portal,admin,check,sell,cn}/  五个入口
  src/shared/    api/format/styles/sound/LoginGate
scripts/
  smoke-test.js  30 项 API 回归测试（凭据读 .env）
  demo-setup.js  演示数据生成
dist/            构建产物（npm run build 生成，服务端直接伺服）
旧版票信息（节选）.csv   旧系统导出的门票表（导入兼容性样本）
legacy_src/      旧系统源码（仅作参考，不参与运行）
```

## 快速开始（开发）

```bash
npm install
cp .env.example .env        # 改 DB_* / JWT_SECRET / ADMIN_*
npm run build               # 构建前端到 dist/
npm run start               # 启动服务（自动建库建表 + 首次创建管理员）
npm run dev                 # 或开发模式：后端 watch + Vite 5173 代理
```

本地回归测试：

```bash
node scripts/smoke-test.js     # 30 项断言
node scripts/demo-setup.js     # 生成演示活动与门票（可选）
```

## 生产部署（宝塔）

1. 上传项目，执行 `npm ci`（或 `npm install`，**切勿加 `--production`**：vite、@vitejs/plugin-vue 等构建工具在 devDependencies 里，缺了 `npm run build` 必失败），构建完成后再按需 `npm prune --omit=dev` 精简。
2. 建 MySQL 数据库，复制 `.env.example` 为 `.env` 并填写 `DB_*`、随机 `JWT_SECRET`、`ADMIN_USERNAME/PASSWORD`。
3. `npm run start`（建议 pm2 守护进程名 `ticket-nova`）。
4. 宝塔反向代理指向 `127.0.0.1:3000`，开启 HTTPS。
5. 首次启动自动建表并创建管理员；登录后在「设置 / 密钥」页创建设备密钥。

## 环境变量（.env）

| 变量 | 说明 |
|---|---|
| `PORT` | 服务端口（默认 3000） |
| `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME` | MySQL 连接 |
| `JWT_SECRET` | JWT 签名密钥，务必改成长随机串 |
| `ADMIN_USERNAME/ADMIN_PASSWORD` | 仅 users 表为空时用于创建首个管理员 |
| `BAIDU_API_KEY/BAIDU_SECRET_KEY` | 百度云内容安全（圈名审核），两者都填才启用，留空跳过 |

## 开放检票 API

认证（二选一）：

- `X-API-Key: tk_xxx`（管理端「密钥」创建，可绑定活动）
- `Authorization: Bearer <JWT>`

```bash
curl -X POST https://你的域名/api/v1/check \
  -H "Content-Type: application/json" \
  -H "X-API-Key: tk_xxx" \
  -d '{"ticket_data":"扫码得到的字符串","event_id":1}'
```

- 兼容别名：`POST /search.php`（旧客户端无需改动）
- 健康检查：`GET /api/v1/ping`；活动列表：`GET /api/v1/events/active`
- 响应字段与旧版一致：`error / description / ticket_number / name / id / ticket_state / db_state / unexpected_error / repeated / coser_name`，另增 `event_id / event_name / prefix / entry_time`（旧客户端可忽略）
- `ticket_state`：`0` 首次入场（写入并置为已检）、`1` 重复检票、`2` 黑名单、`3` 未售出
- 旧票数据语义保留：`0` 已售未检、`1` 已检、`2` 黑名单、`3` 未售出
- 匹配顺序：精确匹配 → 旧版 Base64 清洗 → 票号大写匹配；每次请求写入 `check_logs`

## 旧票导入

管理端 → 旧票导入：上传旧版导出的 CSV（`export.php` 三列格式或完整 10 列表）或 SQL dump → 预览识别列映射 → 选择目标活动与票种（同名票种自动复用）→ 批量导入（活动内按票数据去重）。GBK/UTF-8 编码自动检测。

## CN 圈名登记（免登录）

- `POST /api/public/cn` —— 传二维码数据或票号：`coser_name` 为空表示查询，非空表示登记（24 字符上限，30 次/分钟限流）
- `GET /api/public/events` —— 进行中的活动
- 空圈名查询时返回 `queried: true`，前端显示「当前圈名」；登记成功显示「登记成功」
- **内容审核**（旧版同款方案）：配置 `BAIDU_API_KEY` / `BAIDU_SECRET_KEY` 后，登记时同步调用百度云文本审核接口，**不过审直接拒绝、不写库**，游客当场看到拒绝原因；审核失败（网络/配置问题）时同样拒绝登记并在服务端记日志。未过审记录会以 `[未过审]` 前缀写入登记日志（管理端可见）。未配置密钥则跳过审核（本地开发默认），并只在启动后警告一次。
- **检票端回退**：未登记/未过审的票在检票时自动回退到活动的默认圈名问候（`events.default_coser_name`），审核风险对现场隔离。

## 积分打卡扩展点（预留）

- 字段：`tickets.points`（INT）、`tickets.play_state`（JSON）
- 事件：检票成功后 `bus.emit('checkin', { ticket_id, event_id })`，积分模块 `require('../bus').on('checkin', ...)` 即可挂载
- 接口：`/api/v1/points/*` 当前返回 501，实现时替换 handler

## 活动状态机

```
draft（草稿，可编辑分票） → active（激活，三端可用） → archived（归档，只读可翻阅）
                                 ↑ 手动恢复 / 手动归档
```

- `end_time` 过期的 active 活动：每小时定时扫描 + 每次访问时扫描，自动转 archived
- 归档活动：门票只读、检票拒绝、仍可查询翻阅与导出

## 默认账号

首次启动按 `.env` 创建（`ADMIN_USERNAME` / `ADMIN_PASSWORD`，默认 `admin / admin123`）。**上线前务必修改密码与 `JWT_SECRET`。**
