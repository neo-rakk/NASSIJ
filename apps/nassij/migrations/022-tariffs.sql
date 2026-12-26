-- Configured tariffs. A debt that conditions a membership or a registration is either at the tariff in force or has an
-- amount approved by a second person. Debts recorded before this migration keep their meaning (amount_state NULL).
CREATE TABLE IF NOT EXISTS finance_tariff (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  kind ENUM('contribution','activity','other','membership','training','stage','grade-exam','service') NOT NULL,
  offer_id CHAR(36),
  amount BIGINT UNSIGNED NOT NULL,
  state ENUM('proposed','approved','rejected','replaced') NOT NULL DEFAULT 'proposed',
  proposed_account CHAR(36) NOT NULL,
  decided_account CHAR(36),
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT tariff_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT tariff_offer FOREIGN KEY (offer_id) REFERENCES activity_offer(id)
) ENGINE=InnoDB;
ALTER TABLE finance_receivable
  ADD COLUMN IF NOT EXISTS tariff_id CHAR(36),
  ADD COLUMN IF NOT EXISTS amount_state ENUM('tariff','pending','approved');
ALTER TABLE finance_followup
  MODIFY COLUMN kind ENUM('reminder','reschedule','credit','terms','deviation','amount-approved') NOT NULL;
