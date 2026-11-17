// 初始化数据库结构并创建首个管理员账号
const config = require('./config');
const db = require('./db');
const { migrate } = require('./schema');
const bcrypt = require('bcryptjs');

async function seed() {
  await db.init();
  await migrate(db);
  const row = await db.one('SELECT COUNT(*) AS c FROM users');
  if (row.c === 0) {
    const hash = bcrypt.hashSync(config.adminPassword, 10);
    await db.execute(
      'INSERT INTO users (username, password_hash, role, display_name) VALUES (?, ?, ?, ?)',
      [config.adminUsername, hash, 'admin', '系统管理员']
    );
    console.log(`[seed] 已创建管理员账号: ${config.adminUsername}（密码见 .env 的 ADMIN_PASSWORD，请尽快在管理端修改）`);
  }
  console.log('[seed] 数据库初始化完成');
}

if (require.main === module) {
  seed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[seed] 失败:', err.message);
      process.exit(1);
    });
}

module.exports = { seed };