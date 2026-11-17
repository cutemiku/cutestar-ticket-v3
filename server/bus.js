const { EventEmitter } = require('events');

// 内部事件总线：检票成功等动作会在此广播。
// 后续「场内积分打卡」模块可订阅 bus.on('checkin', ...) 实现积分联动，
// 无需改动检票核心逻辑（tickets 表已预留 points / play_state 字段）。
const bus = new EventEmitter();
bus.setMaxListeners(50);

module.exports = bus;