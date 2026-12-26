-- Lot 4 controls (N3-04, N4-01 to N4-04). Additive; existing records keep their meaning.
ALTER TABLE finance_receivable
  MODIFY COLUMN kind ENUM('contribution','activity','other','membership','training','stage','grade-exam','service') NOT NULL,
  ADD COLUMN IF NOT EXISTS credited BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS account_id CHAR(36),
  ADD COLUMN IF NOT EXISTS application_id CHAR(36),
  ADD COLUMN IF NOT EXISTS live_application VARCHAR(36) GENERATED ALWAYS AS
    (CASE WHEN cancelled_at IS NULL THEN RTRIM(application_id) ELSE NULL END) STORED,
  ADD UNIQUE INDEX IF NOT EXISTS receivable_application (live_application);
ALTER TABLE finance_payment ADD COLUMN IF NOT EXISTS payer_person_id CHAR(36);
ALTER TABLE finance_expense
  MODIFY COLUMN state ENUM('requested','approved','rejected','paid','reversed') NOT NULL DEFAULT 'requested',
  ADD COLUMN IF NOT EXISTS payee_person_id CHAR(36),
  ADD COLUMN IF NOT EXISTS receivable_id CHAR(36);
CREATE TABLE IF NOT EXISTS finance_manual (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  kind ENUM('opening','bank-adjustment','reclassification','accrual') NOT NULL,
  entry_date DATE NOT NULL,
  label VARCHAR(160) NOT NULL,
  justification VARCHAR(500) NOT NULL,
  proof_reference VARCHAR(120) NOT NULL,
  statement_reference VARCHAR(120),
  state ENUM('requested','posted','rejected') NOT NULL DEFAULT 'requested',
  requested_account CHAR(36) NOT NULL,
  decided_account CHAR(36),
  entry_id CHAR(36),
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT manual_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT manual_entry FOREIGN KEY (entry_id) REFERENCES finance_entry(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_manual_line (
  manual_id CHAR(36) NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  ledger_id CHAR(36) NOT NULL,
  section_id CHAR(36),
  debit BIGINT UNSIGNED NOT NULL,
  credit BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (manual_id, position),
  CONSTRAINT manual_line_entry FOREIGN KEY (manual_id) REFERENCES finance_manual(id),
  CONSTRAINT manual_line_ledger FOREIGN KEY (ledger_id) REFERENCES finance_account(id),
  CONSTRAINT manual_line_section FOREIGN KEY (section_id) REFERENCES activity_section(id),
  CHECK ((debit = 0) <> (credit = 0))
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_fund_transfer (
  id CHAR(36) PRIMARY KEY,
  fund_id CHAR(36) NOT NULL,
  bank_id CHAR(36) NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(500) NOT NULL,
  state ENUM('requested','posted','rejected') NOT NULL DEFAULT 'requested',
  requested_account CHAR(36) NOT NULL,
  decided_account CHAR(36),
  entry_id CHAR(36),
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT transfer_fund FOREIGN KEY (fund_id) REFERENCES finance_fund(id),
  CONSTRAINT transfer_bank FOREIGN KEY (bank_id) REFERENCES finance_account(id),
  CONSTRAINT transfer_entry FOREIGN KEY (entry_id) REFERENCES finance_entry(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_budget (
  id CHAR(36) PRIMARY KEY,
  exercise_id CHAR(36) NOT NULL,
  ledger_id CHAR(36) NOT NULL,
  section_id CHAR(36),
  amount BIGINT UNSIGNED NOT NULL,
  state ENUM('proposed','approved','rejected','replaced') NOT NULL DEFAULT 'proposed',
  proposed_account CHAR(36) NOT NULL,
  decided_account CHAR(36),
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT budget_exercise FOREIGN KEY (exercise_id) REFERENCES finance_exercise(id),
  CONSTRAINT budget_ledger FOREIGN KEY (ledger_id) REFERENCES finance_account(id),
  CONSTRAINT budget_section FOREIGN KEY (section_id) REFERENCES activity_section(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_followup (
  id CHAR(36) PRIMARY KEY,
  receivable_id CHAR(36) NOT NULL,
  kind ENUM('reminder','reschedule','credit') NOT NULL,
  previous_due_on DATE,
  due_on DATE,
  amount BIGINT UNSIGNED,
  note VARCHAR(500) NOT NULL,
  account_id CHAR(36) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT followup_receivable FOREIGN KEY (receivable_id) REFERENCES finance_receivable(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_document (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  subject_id CHAR(36) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  content MEDIUMBLOB NOT NULL,
  account_id CHAR(36) NOT NULL,
  uploaded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX document_subject (subject_id),
  CONSTRAINT finance_document_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
