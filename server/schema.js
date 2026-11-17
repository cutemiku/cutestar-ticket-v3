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
];

async function migrate(db) {
  for (const sql of STATEMENTS) {
    await db.query(sql);
  }
}

module.exports = { migrate };