-- Sign-in protection (NL-05). Accounts, addresses and devices are kept as digests only.
CREATE TABLE IF NOT EXISTS sign_in_failure (
  id BIGINT UNSIGNED NOT NULL PRIMARY KEY AUTO_INCREMENT,
  account BINARY(32) NOT NULL,
  source BINARY(32) NOT NULL,
  factor TINYINT(1) NOT NULL DEFAULT 0,
  failed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX failure_account (account, failed_at),
  INDEX failure_source (source, failed_at),
  INDEX failure_age (failed_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS known_device (
  account BINARY(32) NOT NULL,
  token_digest BINARY(32) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  PRIMARY KEY (account, token_digest)
) ENGINE=InnoDB;
-- Customer accounts (NL-06): verified address, optional second factor, single-use links, outgoing notices.
ALTER TABLE customer
  ADD COLUMN IF NOT EXISTS email_verified_at DATETIME(3) NULL,
  ADD COLUMN IF NOT EXISTS factor VARBINARY(128) NULL,
  ADD COLUMN IF NOT EXISTS factor_pending VARBINARY(128) NULL,
  ADD COLUMN IF NOT EXISTS last_step BIGINT NULL;
CREATE TABLE IF NOT EXISTS account_token (
  token_digest BINARY(32) NOT NULL PRIMARY KEY,
  customer_id CHAR(36) NOT NULL,
  purpose ENUM('verify','reset') NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  CONSTRAINT token_customer FOREIGN KEY (customer_id) REFERENCES customer(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS customer_recovery_code (
  customer_id CHAR(36) NOT NULL,
  code_digest BINARY(32) NOT NULL,
  PRIMARY KEY (customer_id, code_digest),
  CONSTRAINT recovery_customer FOREIGN KEY (customer_id) REFERENCES customer(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS notification (
  id BIGINT UNSIGNED NOT NULL PRIMARY KEY AUTO_INCREMENT,
  customer_id CHAR(36) NOT NULL,
  kind VARCHAR(30) NOT NULL,
  subject VARCHAR(200) NOT NULL,
  body TEXT NULL,
  dedupe VARCHAR(80) NULL UNIQUE,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  claimed_at DATETIME(3) NULL,
  sent_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX notification_due (sent_at, attempts),
  CONSTRAINT notification_customer FOREIGN KEY (customer_id) REFERENCES customer(id)
) ENGINE=InnoDB;
-- When a holder first downloaded a version: what stays theirs to fetch after a paid subscription ends.
ALTER TABLE title_version ADD COLUMN IF NOT EXISTS obtained_at DATETIME(3) NULL;
