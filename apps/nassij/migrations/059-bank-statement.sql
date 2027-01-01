CREATE TABLE IF NOT EXISTS finance_statement_line (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  bank_id CHAR(36) NOT NULL,
  operated_on DATE NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  bank_reference VARCHAR(80) NOT NULL,
  label VARCHAR(160) NOT NULL,
  imported_account CHAR(36) NOT NULL,
  imported_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reference VARCHAR(120) NOT NULL,
  UNIQUE (bank_id,operated_on,amount,bank_reference),
  CONSTRAINT statement_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT statement_bank FOREIGN KEY (bank_id) REFERENCES finance_account(id)
) ENGINE=InnoDB;
