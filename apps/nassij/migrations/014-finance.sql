CREATE TABLE IF NOT EXISTS finance_account (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  code VARCHAR(20) NOT NULL,
  label VARCHAR(160) NOT NULL,
  kind ENUM('bank','receivable','revenue','expense','other') NOT NULL,
  reference VARCHAR(120) NOT NULL,
  UNIQUE KEY account_code (organisation_id, code),
  CONSTRAINT finance_account_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_exercise (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  closed_at DATETIME(3),
  closed_account CHAR(36),
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT finance_exercise_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CHECK (ends_on > starts_on)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_fund (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  label VARCHAR(160) NOT NULL,
  restriction_text VARCHAR(500) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT finance_fund_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_entry (
  id CHAR(36) PRIMARY KEY,
  exercise_id CHAR(36) NOT NULL,
  number INT UNSIGNED NOT NULL,
  journal ENUM('bank','sales','purchases','operations') NOT NULL,
  entry_date DATE NOT NULL,
  label VARCHAR(200) NOT NULL,
  reverses_id CHAR(36) UNIQUE,
  account_id CHAR(36) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  posted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY entry_number (exercise_id, number),
  CONSTRAINT entry_exercise FOREIGN KEY (exercise_id) REFERENCES finance_exercise(id),
  CONSTRAINT entry_reversal FOREIGN KEY (reverses_id) REFERENCES finance_entry(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_line (
  entry_id CHAR(36) NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  ledger_id CHAR(36) NOT NULL,
  section_id CHAR(36),
  fund_id CHAR(36),
  debit BIGINT UNSIGNED NOT NULL,
  credit BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (entry_id, position),
  CONSTRAINT line_entry FOREIGN KEY (entry_id) REFERENCES finance_entry(id),
  CONSTRAINT line_ledger FOREIGN KEY (ledger_id) REFERENCES finance_account(id),
  CONSTRAINT line_section FOREIGN KEY (section_id) REFERENCES activity_section(id),
  CONSTRAINT line_fund FOREIGN KEY (fund_id) REFERENCES finance_fund(id),
  CHECK ((debit = 0) <> (credit = 0))
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_receivable (
  id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  kind ENUM('contribution','activity','other') NOT NULL,
  label VARCHAR(160) NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  due_on DATE NOT NULL,
  entry_id CHAR(36) NOT NULL,
  cancelled_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT receivable_person FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT receivable_entry FOREIGN KEY (entry_id) REFERENCES finance_entry(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_payment (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  payer VARCHAR(160) NOT NULL,
  method ENUM('transfer','ccp','cheque') NOT NULL,
  external_reference VARCHAR(80) NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  received_on DATE NOT NULL,
  bank_id CHAR(36) NOT NULL,
  revenue_id CHAR(36),
  fund_id CHAR(36),
  state ENUM('declared','reconciled','rejected','reversed') NOT NULL DEFAULT 'declared',
  declared_account CHAR(36) NOT NULL,
  reconciled_account CHAR(36),
  entry_id CHAR(36),
  reference VARCHAR(120) NOT NULL,
  live_reference VARCHAR(100) GENERATED ALWAYS AS (CASE WHEN state IN ('declared','reconciled') THEN CONCAT(method,':',external_reference) ELSE NULL END) STORED UNIQUE,
  CONSTRAINT payment_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT payment_bank FOREIGN KEY (bank_id) REFERENCES finance_account(id),
  CONSTRAINT payment_revenue FOREIGN KEY (revenue_id) REFERENCES finance_account(id),
  CONSTRAINT payment_fund FOREIGN KEY (fund_id) REFERENCES finance_fund(id),
  CONSTRAINT payment_entry FOREIGN KEY (entry_id) REFERENCES finance_entry(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_allocation (
  payment_id CHAR(36) NOT NULL,
  receivable_id CHAR(36) NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (payment_id, receivable_id),
  CONSTRAINT allocation_payment FOREIGN KEY (payment_id) REFERENCES finance_payment(id),
  CONSTRAINT allocation_receivable FOREIGN KEY (receivable_id) REFERENCES finance_receivable(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_expense (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  label VARCHAR(160) NOT NULL,
  payee VARCHAR(160) NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  expense_id CHAR(36) NOT NULL,
  section_id CHAR(36),
  fund_id CHAR(36),
  proof_reference VARCHAR(120) NOT NULL,
  state ENUM('requested','approved','rejected','paid') NOT NULL DEFAULT 'requested',
  requested_account CHAR(36) NOT NULL,
  approved_account CHAR(36),
  paid_account CHAR(36),
  entry_id CHAR(36),
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT expense_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT expense_ledger FOREIGN KEY (expense_id) REFERENCES finance_account(id),
  CONSTRAINT expense_section FOREIGN KEY (section_id) REFERENCES activity_section(id),
  CONSTRAINT expense_fund FOREIGN KEY (fund_id) REFERENCES finance_fund(id),
  CONSTRAINT expense_entry FOREIGN KEY (entry_id) REFERENCES finance_entry(id)
) ENGINE=InnoDB;
