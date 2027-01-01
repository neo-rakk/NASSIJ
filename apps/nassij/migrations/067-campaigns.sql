-- ED-045: a message prepared for later. Recipients are computed when it leaves, not when it is written.
CREATE TABLE IF NOT EXISTS communication_campaign (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  subject_fr VARCHAR(160) NOT NULL,
  subject_ar VARCHAR(160) NULL,
  body_fr TEXT NOT NULL,
  body_ar TEXT NULL,
  audience VARCHAR(20) NOT NULL,
  target_id CHAR(36) NULL,
  send_at DATETIME(3) NOT NULL,
  account_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  cancelled_at DATETIME(3) NULL,
  message_id CHAR(36) NULL,
  failure VARCHAR(50) NULL,
  INDEX campaign_due (send_at, message_id)
) ENGINE=InnoDB;
