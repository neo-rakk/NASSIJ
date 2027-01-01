-- A donation, subsidy or contract as the organisation accepted it: where the money comes from, what it is for and
-- when an account of its use is due. It states no admissibility rule and books nothing.
CREATE TABLE IF NOT EXISTS finance_funding (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  kind ENUM('donation','grant','contract') NOT NULL,
  origin VARCHAR(160) NOT NULL,
  purpose VARCHAR(500) NOT NULL,
  amount BIGINT UNSIGNED NULL,
  decided_on DATE NOT NULL,
  report_due_on DATE NULL,
  fund_id CHAR(36) NULL,
  reference VARCHAR(120) NOT NULL,
  report_reference VARCHAR(120) NULL,
  reported_on DATE NULL,
  CONSTRAINT funding_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT funding_fund FOREIGN KEY (fund_id) REFERENCES finance_fund(id)
) ENGINE=InnoDB;
