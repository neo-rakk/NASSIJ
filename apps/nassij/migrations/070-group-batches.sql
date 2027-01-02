-- ED-012: a whole group moved to another, prepared for a date.
CREATE TABLE IF NOT EXISTS activity_batch (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  source_group_id CHAR(36) NOT NULL,
  target_group_id CHAR(36) NOT NULL,
  run_on DATE NOT NULL,
  reference VARCHAR(160) NOT NULL,
  account_id CHAR(36) NOT NULL,
  executed_at DATETIME(3) NULL,
  cancelled_at DATETIME(3) NULL,
  moved INT NULL,
  refused INT NULL,
  failure VARCHAR(50) NULL,
  INDEX batch_due (run_on, executed_at)
) ENGINE=InnoDB;
