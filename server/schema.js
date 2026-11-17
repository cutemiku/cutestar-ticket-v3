// 数据库结构（兼容 MySQL 5.7+ / 8.0 / MariaDB 10.3+）
// 票状态沿用旧系统语义：0=已售未检 1=已检 2=黑名单 3=未售出
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(64) NOT NULL,
    password_hash VARCHAR(100) NOT NULL,
    role ENUM('admin','seller','checker') NOT NULL DEFAULT 'checker',
    display_name VARCHAR(64) NOT NULL DEFAULT '',
    enabled TINYINT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login DATETIME NULL,
    UNIQUE KEY uq_username (username)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  `CREATE TABLE IF NOT EXISTS events (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    venue VARCHAR(200) NOT NULL DEFAULT '',
    description VARCHAR(500) NOT NULL DEFAULT '',
    start_time DATETIME NULL,
    end_time DATETIME NULL,
    status ENUM('draft','active','archived') NOT NULL DEFAULT 'draft',
    default_coser_name VARCHAR(64) NOT NULL DEFAULT '星际旅人',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    archived_at DATETIME NULL,
    KEY idx_status (status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  `CREATE TABLE IF NOT EXISTS ticket_types (
    id INT AUTO_INCREMENT PRIMARY KEY,
    event_id INT NOT NULL,
    name VARCHAR(50) NOT NULL,
    prefix VARCHAR(8) NOT NULL,
    price DECIMAL(10,2) NULL,
    color VARCHAR(16) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_event_prefix (event_id, prefix),
    KEY idx_event (event_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  `CREATE TABLE IF NOT EXISTS tickets (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    event_id INT NOT NULL,
    type_id INT NOT NULL,
    ticket_number VARCHAR(32) NOT NULL,
    ticket_data VARCHAR(255) NOT NULL,
    state TINYINT NOT NULL DEFAULT 3,
    coser_name VARCHAR(64) NULL,
    entry_time DATETIME NULL,
    sold_at DATETIME NULL,
    sold_by INT NULL,
    source ENUM('generated','imported','manual') NOT NULL DEFAULT 'generated',
    note VARCHAR(255) NOT NULL DEFAULT '',
    points INT NOT NULL DEFAULT 0,
    play_state JSON NULL,
    legacy_id INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_event_data (event_id, ticket_data),
    KEY idx_event_number (event_id, ticket_number),
    KEY idx_event_state (event_id, state),
    KEY idx_type (type_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  `CREATE TABLE IF NOT EXISTS api_keys (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    key_hash CHAR(64) NOT NULL,
    key_hint VARCHAR(16) NOT NULL DEFAULT '',
    event_id INT NULL,
    enabled TINYINT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_used_at DATETIME NULL,
    UNIQUE KEY uq_key_hash (key_hash)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  `CREATE TABLE IF NOT EXISTS check_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    event_id INT NULL,
    ticket_id BIGINT NULL,
    api_key_id INT NULL,
    user_id INT NULL,
    scanned_data VARCHAR(255) NOT NULL DEFAULT '',
    result ENUM('ok','repeated','blacklist','unsold','not_found','error') NOT NULL,
    coser_name VARCHAR(64) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_event_time (event_id, created_at),
    KEY idx_ticket (ticket_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  `CREATE TABLE IF NOT EXISTS cn_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    ticket_id BIGINT NOT NULL,
    old_name VARCHAR(64) NULL,
    new_name VARCHAR(64) NULL,
    ip VARCHAR(64) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_ticket (ticket_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  `CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(64) PRIMARY KEY,
    v TEXT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  // ===== 外部发券申请单（自由行申报台等外部系统提单，管理员人工审批后建票） =====
  `CREATE TABLE IF NOT EXISTS ticket_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    client_request_id VARCHAR(64) NOT NULL,
    request_no VARCHAR(32) NOT NULL,
    event_id INT NOT NULL,
    status ENUM('pending','processing','approved','partial','rejected','failed','cancelled') NOT NULL DEFAULT 'pending',
    round INT NOT NULL DEFAULT 0,
    total_items INT NOT NULL DEFAULT 0,
    pending_items INT NOT NULL DEFAULT 0,
    issued_items INT NOT NULL DEFAULT 0,
    rejected_items INT NOT NULL DEFAULT 0,
    failed_items INT NOT NULL DEFAULT 0,
    source VARCHAR(64) NOT NULL DEFAULT '',
    remark VARCHAR(255) NOT NULL DEFAULT '',
    reviewed_by INT NULL,
    reviewed_at DATETIME NULL,
    reminded_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_client_request (client_request_id),
    UNIQUE KEY uq_request_no (request_no),
    KEY idx_event_status (event_id, status),
    KEY idx_status_created (status, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  `CREATE TABLE IF NOT EXISTS ticket_request_items (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    request_id INT NOT NULL,
    application_id VARCHAR(64) NOT NULL,
    person_key VARCHAR(32) NOT NULL,
    holder_name VARCHAR(64) NOT NULL,
    type_id INT NOT NULL,
    type_name VARCHAR(50) NOT NULL DEFAULT '',
    date DATE NOT NULL,
    status ENUM('pending','approved','rejected','issued','failed') NOT NULL DEFAULT 'pending',
    ticket_id BIGINT NULL,
    ticket_number VARCHAR(32) NULL,
    error VARCHAR(255) NOT NULL DEFAULT '',
    reviewed_by INT NULL,
    reviewed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_request_person_date (request_id, application_id, person_key, date),
    KEY idx_request_status (request_id, status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  // 每轮审批记录（区分「还没人审」与「审过一轮仍有待审项」）
  `CREATE TABLE IF NOT EXISTS ticket_request_rounds (
    id INT AUTO_INCREMENT PRIMARY KEY,
    request_id INT NOT NULL,
    round INT NOT NULL,
    action ENUM('approve','reject') NOT NULL,
    approved_count INT NOT NULL DEFAULT 0,
    rejected_count INT NOT NULL DEFAULT 0,
    issued_count INT NOT NULL DEFAULT 0,
    failed_count INT NOT NULL DEFAULT 0,
    operator_id INT NOT NULL,
    operator_name VARCHAR(64) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_request (request_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,

  // 站内提醒（超时未审等），read_at 为空表示未读
  `CREATE TABLE IF NOT EXISTS admin_alerts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    kind VARCHAR(32) NOT NULL,
    ref_id INT NULL,
    message VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at DATETIME NULL,
    KEY idx_kind_read (kind, read_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`,
];

// 幂等加列：列不存在时才执行 ALTER
async function ensureColumn(db, table, column, ddl) {
  const row = await db.one(
    'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  if (!row) await db.query(`ALTER TABLE \`${table}\` ADD COLUMN ${ddl}`);
}

// 幂等加索引：索引不存在时才执行 ALTER
async function ensureIndex(db, table, index, ddl) {
  const row = await db.one(
    'SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
    [table, index]
  );
  if (!row) await db.query(`ALTER TABLE \`${table}\` ADD ${ddl}`);
}

async function migrate(db) {
  for (const sql of STATEMENTS) {
    await db.query(sql);
  }
  // tickets：外部发券幂等引用（同一人同一天不重复出票）
  await ensureColumn(db, 'tickets', 'external_ref', 'external_ref VARCHAR(128) NULL AFTER legacy_id');
  await ensureIndex(db, 'tickets', 'uq_event_external', 'UNIQUE KEY uq_event_external (event_id, external_ref)');
  // tickets.source 增加 external 取值（ENUM 扩展，兼容旧数据）
  const srcCol = await db.one(
    "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'source'"
  );
  if (srcCol && !String(srcCol.COLUMN_TYPE).includes("'external'")) {
    await db.query("ALTER TABLE tickets MODIFY source ENUM('generated','imported','manual','external') NOT NULL DEFAULT 'generated'");
  }
  // api_keys：权限范围（check=检票，request=外部提单/查单）
  await ensureColumn(db, 'api_keys', 'scopes', "scopes VARCHAR(64) NOT NULL DEFAULT 'check' AFTER event_id");
}

module.exports = { migrate };