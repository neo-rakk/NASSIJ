-- NC-01 and NC-02. No scheduled statutory rule applies by itself; administrative parameters keep their history.
ALTER TABLE governance_proposal MODIFY state
  ENUM('submitted','approved','rejected','applied','scheduled','superseded','cancelled') NOT NULL DEFAULT 'submitted';
ALTER TABLE governance_proposal ADD COLUMN IF NOT EXISTS scheduled_at DATETIME(3);
ALTER TABLE governance_proposal ADD COLUMN IF NOT EXISTS effected_account CHAR(36);
ALTER TABLE governance_proposal ADD COLUMN IF NOT EXISTS effected_at DATETIME(3);
ALTER TABLE governance_framework ADD COLUMN IF NOT EXISTS effect_state ENUM('effective','cancelled') NOT NULL DEFAULT 'effective';
-- Versions recorded ahead of their date would have applied on their own: they go back to waiting for a person.
-- Algerian civil time has no daylight saving (UTC+01:00).
UPDATE governance_proposal p JOIN governance_framework f ON f.organisation_id=p.organisation_id AND f.version=p.applied_version
  SET p.state='scheduled', p.applied_version=NULL, p.scheduled_at=UTC_TIMESTAMP(3)
  WHERE p.state='applied' AND f.effective_from>DATE(UTC_TIMESTAMP()+INTERVAL 1 HOUR);
UPDATE governance_framework SET effect_state='cancelled' WHERE effective_from>DATE(UTC_TIMESTAMP()+INTERVAL 1 HOUR);
CREATE TABLE IF NOT EXISTS configuration_value (
  organisation_id CHAR(36) NOT NULL,
  parameter VARCHAR(60) NOT NULL,
  version INT UNSIGNED NOT NULL,
  value INT UNSIGNED NOT NULL,
  previous_value INT UNSIGNED NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36),
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organisation_id, parameter, version),
  CONSTRAINT configuration_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
