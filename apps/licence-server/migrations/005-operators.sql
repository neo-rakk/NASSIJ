-- Publisher accounts of the web area: password and one-time code, never a customer account.
CREATE TABLE IF NOT EXISTS operator (
  id CHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(200) NOT NULL,
  factor VARBINARY(128) NOT NULL,
  last_step BIGINT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  attempts_since DATETIME(3) NULL,
  disabled_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS operator_session (
  token_digest BINARY(32) NOT NULL PRIMARY KEY,
  operator_id CHAR(36) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  CONSTRAINT session_operator FOREIGN KEY (operator_id) REFERENCES operator(id)
) ENGINE=InnoDB;
