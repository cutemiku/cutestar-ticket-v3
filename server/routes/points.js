const express = require('express');
const { requireAuth } = require('../auth');

// ===== 场内积分打卡：扩展接口（预留） =====
// 数据模型已预留：tickets.points（积分余额）、tickets.play_state（JSON 游玩状态）。
// 检票成功时内部总线会广播 bus.emit('checkin', { ticket_id, event_id })，
// 后续积分模块可订阅该事件初始化玩家状态；摊位配置建议新增 booths 表。
// 本期仅返回占位响应，保证原生应用/前端可提前对接接口形态。

const router = express.Router();

const notReady = (req, res) =>
  res.status(501).json({ error: true, description: '积分打卡功能尚未开放，敬请期待', code: 'POINTS_NOT_IMPLEMENTED' });

// 查询积分余额（公开，凭票数据）
router.get('/balance', notReady);
// 摊位打卡加分（设备密钥认证）
router.post('/check-in', notReady);
// 摊位配置列表（管理端）
router.get('/booths', requireAuth('admin'), notReady);

module.exports = router;