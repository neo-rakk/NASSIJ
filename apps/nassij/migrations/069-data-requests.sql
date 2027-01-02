-- ED-004: what a person asks about their own data, and the answer given. No legal delay is presumed.
CREATE TABLE IF NOT EXISTS data_request (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  kind VARCHAR(20) NOT NULL,
  details VARCHAR(2000) NOT NULL,
  submitted_at DATETIME(3) NOT NULL,
  outcome VARCHAR(20) NULL,
  answer VARCHAR(2000) NULL,
  answered_at DATETIME(3) NULL,
  answered_by CHAR(36) NULL,
  INDEX data_request_queue (organisation_id, answered_at, submitted_at),
  INDEX data_request_person (person_id, submitted_at)
) ENGINE=InnoDB;
