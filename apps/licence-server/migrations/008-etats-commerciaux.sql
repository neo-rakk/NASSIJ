-- Organisation identity, suspension, editor decisions after a revocation, paid renewal (D-110 to D-114).
ALTER TABLE customer ADD COLUMN IF NOT EXISTS registration_number VARCHAR(60) NULL;
ALTER TABLE title
  ADD COLUMN IF NOT EXISTS suspended_at DATETIME(3) NULL,
  ADD COLUMN IF NOT EXISTS suspension_reason VARCHAR(300) NULL,
  ADD COLUMN IF NOT EXISTS reissue_allowed_at DATETIME(3) NULL;
ALTER TABLE purchase_order ADD COLUMN IF NOT EXISTS renews_title_id CHAR(36) NULL;

-- D-115: what the organisation declares of its registration (never an official verification), the publisher's
-- suspicion flag, and free requests held for a person to examine.
ALTER TABLE customer ADD COLUMN IF NOT EXISTS registration_authority VARCHAR(160) NULL,
  ADD COLUMN IF NOT EXISTS registration_scope VARCHAR(20) NULL,
  ADD COLUMN IF NOT EXISTS registration_wilaya TINYINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS review_flagged_at DATETIME(3) NULL,
  ADD COLUMN IF NOT EXISTS review_flag_reason VARCHAR(300) NULL;
ALTER TABLE purchase_order MODIFY state ENUM('pending-payment','fulfilled','cancelled','pending-review') NOT NULL;
ALTER TABLE purchase_order ADD COLUMN IF NOT EXISTS review_reasons VARCHAR(120) NULL;

-- Free requests are examined one at a time, so two accounts of one organisation cannot both pass.
CREATE TABLE IF NOT EXISTS free_issue_lock (singleton TINYINT UNSIGNED NOT NULL PRIMARY KEY) ENGINE=InnoDB;
INSERT IGNORE INTO free_issue_lock (singleton) VALUES (1);

