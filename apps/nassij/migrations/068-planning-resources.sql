-- ED-026: named resources, their unavailability, and who replaces a coach for one session.
CREATE TABLE IF NOT EXISTS activity_resource (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  label VARCHAR(160) NOT NULL,
  reference VARCHAR(160) NOT NULL,
  archived_at DATETIME(3) NULL,
  UNIQUE KEY resource_label (organisation_id, label)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_resource_closure (
  id CHAR(36) NOT NULL PRIMARY KEY,
  resource_id CHAR(36) NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  reference VARCHAR(160) NOT NULL,
  INDEX closure_period (resource_id, starts_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_session_substitute (
  session_id CHAR(36) NOT NULL PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  reference VARCHAR(160) NOT NULL,
  recorded_at DATETIME(3) NOT NULL,
  INDEX substitute_person (person_id)
) ENGINE=InnoDB;
