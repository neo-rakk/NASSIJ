-- Lot 5: messages to members, their delivery, and requests written from the public site. Additive only.
CREATE TABLE IF NOT EXISTS communication_message (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  subject_fr VARCHAR(160) NOT NULL,
  subject_ar VARCHAR(160),
  body_fr TEXT NOT NULL,
  body_ar TEXT,
  audience ENUM('members','section','group') NOT NULL,
  target_id CHAR(36),
  unreached INT UNSIGNED NOT NULL,
  account_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX communication_history (organisation_id, created_at),
  CONSTRAINT communication_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
-- One line per account and message: a household with several concerned members is written to once.
CREATE TABLE IF NOT EXISTS communication_delivery (
  message_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  read_at DATETIME(3),
  mail_state ENUM('none','queued','sent','failed') NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  claimed_at DATETIME(3),
  sent_at DATETIME(3),
  PRIMARY KEY (message_id, account_id),
  INDEX delivery_reader (account_id, read_at),
  INDEX delivery_queue (mail_state, claimed_at),
  CONSTRAINT delivery_message FOREIGN KEY (message_id) REFERENCES communication_message(id),
  CONSTRAINT delivery_account FOREIGN KEY (account_id) REFERENCES account(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS contact_request (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL,
  subject VARCHAR(160) NOT NULL,
  body VARCHAR(3000) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  handled_at DATETIME(3),
  handled_by CHAR(36),
  INDEX contact_inbox (organisation_id, handled_at, created_at),
  CONSTRAINT contact_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
