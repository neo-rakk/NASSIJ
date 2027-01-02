-- ED-042: nature and currency of resources, nature of uses, destination changes and yearly filings of a club.
ALTER TABLE finance_funding
  ADD COLUMN IF NOT EXISTS category VARCHAR(20) NULL,
  ADD COLUMN IF NOT EXISTS currency CHAR(3) NOT NULL DEFAULT 'DZD',
  ADD COLUMN IF NOT EXISTS foreign_amount BIGINT UNSIGNED NULL;
ALTER TABLE finance_expense
  ADD COLUMN IF NOT EXISTS nature VARCHAR(24) NULL,
  ADD COLUMN IF NOT EXISTS nature_note VARCHAR(300) NULL;
CREATE TABLE IF NOT EXISTS finance_fund_change (
  id CHAR(36) PRIMARY KEY,
  fund_id CHAR(36) NOT NULL,
  previous_text VARCHAR(500) NOT NULL,
  new_text VARCHAR(500) NOT NULL,
  agreement_reference VARCHAR(160) NULL,
  decided_on DATE NOT NULL,
  account_id CHAR(36) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT change_fund FOREIGN KEY (fund_id) REFERENCES finance_fund(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_filing (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  exercise_id CHAR(36) NOT NULL,
  kind ENUM('budget-adopted','accounts-adopted','budget-transmitted','accounts-transmitted') NOT NULL,
  decided_on DATE NOT NULL,
  recipient VARCHAR(160) NULL,
  account_id CHAR(36) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT filing_exercise FOREIGN KEY (exercise_id) REFERENCES finance_exercise(id)
) ENGINE=InnoDB;
