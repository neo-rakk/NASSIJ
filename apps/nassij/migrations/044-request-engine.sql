-- ED-017: transversal configurable request catalog, multi-step workflows, attachments and decision history.
CREATE TABLE IF NOT EXISTS request_catalog (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  label_fr VARCHAR(120) NOT NULL,
  label_ar VARCHAR(120) NOT NULL,
  description_fr VARCHAR(300) NOT NULL DEFAULT '',
  description_ar VARCHAR(300) NOT NULL DEFAULT '',
  steps_json JSON NOT NULL,
  attachment_required BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  reference VARCHAR(120) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (organisation_id, code),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (created_by) REFERENCES account(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS workflow_request (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  catalog_id CHAR(36) NOT NULL,
  requester_account_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  details VARCHAR(2000) NOT NULL,
  state ENUM('submitted','needs-info','approved','rejected') NOT NULL DEFAULT 'submitted',
  current_step TINYINT UNSIGNED NOT NULL DEFAULT 0,
  total_steps TINYINT UNSIGNED NOT NULL,
  reference VARCHAR(120) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (catalog_id) REFERENCES request_catalog(id),
  FOREIGN KEY (requester_account_id) REFERENCES account(id),
  CHECK (total_steps >= 1 AND total_steps <= 5 AND current_step <= total_steps),
  INDEX (organisation_id, state, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS workflow_request_event (
  id CHAR(36) PRIMARY KEY,
  request_id CHAR(36) NOT NULL,
  step_index TINYINT UNSIGNED NOT NULL,
  action ENUM('submit','request-info','resubmit','approve-step','reject') NOT NULL,
  actor_account_id CHAR(36) NOT NULL,
  note VARCHAR(500) NOT NULL DEFAULT '',
  reference VARCHAR(120) NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (request_id) REFERENCES workflow_request(id),
  FOREIGN KEY (actor_account_id) REFERENCES account(id),
  INDEX (request_id, recorded_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS workflow_request_file (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  request_id CHAR(36) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  content LONGBLOB NOT NULL,
  account_id CHAR(36) NOT NULL,
  uploaded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (request_id) REFERENCES workflow_request(id),
  FOREIGN KEY (account_id) REFERENCES account(id),
  INDEX (request_id, uploaded_at)
) ENGINE=InnoDB;
