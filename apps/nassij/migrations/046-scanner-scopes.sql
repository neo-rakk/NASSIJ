ALTER TABLE scanner_account ADD COLUMN IF NOT EXISTS identification_enabled BOOLEAN NOT NULL DEFAULT TRUE;
CREATE TABLE IF NOT EXISTS scanner_scope (
  account_id CHAR(36) NOT NULL,
  kind ENUM('access','session','event') NOT NULL,
  target_id CHAR(36) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  revoked_at DATETIME(3) NULL,
  PRIMARY KEY (account_id,kind,target_id),
  CONSTRAINT scanner_scope_account FOREIGN KEY (account_id) REFERENCES scanner_account(account_id),
  CONSTRAINT scanner_scope_author FOREIGN KEY (created_by) REFERENCES account(id)
) ENGINE=InnoDB;
