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
