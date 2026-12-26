-- Lot 3 — sections, groups, sessions, offers and registration files. Additive only; no lot 0-2 table is altered.
CREATE TABLE IF NOT EXISTS activity_section (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  label VARCHAR(120) NOT NULL,
  discipline VARCHAR(80),
  archived_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  UNIQUE (organisation_id, label),
  CONSTRAINT section_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_group (
  id CHAR(36) PRIMARY KEY,
  section_id CHAR(36) NOT NULL,
  label VARCHAR(120) NOT NULL,
  season VARCHAR(40) NOT NULL,
  level VARCHAR(80),
  min_age TINYINT UNSIGNED,
  max_age TINYINT UNSIGNED,
  capacity SMALLINT UNSIGNED,
  archived_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  UNIQUE (section_id, season, label),
  CONSTRAINT group_section FOREIGN KEY (section_id) REFERENCES activity_section(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_assignment (
  id CHAR(36) PRIMARY KEY,
  group_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  role ENUM('member','coach') NOT NULL,
  starts_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ended_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  end_reference VARCHAR(120),
  active_key VARCHAR(80) GENERATED ALWAYS AS (CASE WHEN ended_at IS NULL THEN CONCAT(RTRIM(group_id), ':', RTRIM(person_id), ':', role) ELSE NULL END) STORED UNIQUE,
  CONSTRAINT assignment_group FOREIGN KEY (group_id) REFERENCES activity_group(id),
  CONSTRAINT assignment_person FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_session (
  id CHAR(36) PRIMARY KEY,
  group_id CHAR(36) NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  place VARCHAR(160) NOT NULL,
  cancelled_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  INDEX session_group (group_id, starts_at),
  CONSTRAINT session_group_fk FOREIGN KEY (group_id) REFERENCES activity_group(id),
  CHECK (ends_at > starts_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_attendance (
  session_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  status ENUM('present','absent','excused') NOT NULL,
  account_id CHAR(36),
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (session_id, person_id),
  CONSTRAINT attendance_session FOREIGN KEY (session_id) REFERENCES activity_session(id),
  CONSTRAINT attendance_person FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_offer (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  group_id CHAR(36),
  kind ENUM('membership','activity','workshop','stage','training','grade-exam') NOT NULL,
  title_fr VARCHAR(160) NOT NULL,
  title_ar VARCHAR(160) NOT NULL,
  opens_on DATE NOT NULL,
  closes_on DATE NOT NULL,
  capacity SMALLINT UNSIGNED,
  min_age TINYINT UNSIGNED,
  max_age TINYINT UNSIGNED,
  members_only BOOLEAN NOT NULL,
  fee_required BOOLEAN NOT NULL,
  fields JSON NOT NULL,
  documents JSON NOT NULL,
  state ENUM('draft','published','closed') NOT NULL DEFAULT 'draft',
  reference VARCHAR(120) NOT NULL,
  CONSTRAINT offer_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT offer_group FOREIGN KEY (group_id) REFERENCES activity_group(id),
  CHECK (closes_on >= opens_on)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS registration_household (
  id CHAR(36) PRIMARY KEY,
  token_digest BINARY(32) NOT NULL UNIQUE,
  email VARCHAR(254) NOT NULL,
  phone VARCHAR(30),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS registration_application (
  id CHAR(36) PRIMARY KEY,
  offer_id CHAR(36) NOT NULL,
  household_id CHAR(36) NOT NULL,
  state ENUM('submitted','needs-info','waitlisted','accepted','confirmed','rejected','withdrawn') NOT NULL,
  applicant_name VARCHAR(120) NOT NULL,
  birth_date DATE NOT NULL,
  representative_name VARCHAR(120),
  representative_relation VARCHAR(60),
  answers JSON NOT NULL,
  person_id CHAR(36),
  decision_reference VARCHAR(120),
  payment_reference VARCHAR(120),
  submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX application_offer (offer_id, state, submitted_at),
  CONSTRAINT application_offer_fk FOREIGN KEY (offer_id) REFERENCES activity_offer(id),
  CONSTRAINT application_household FOREIGN KEY (household_id) REFERENCES registration_household(id),
  CONSTRAINT application_person FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS registration_document (
  id CHAR(36) PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  content MEDIUMBLOB NOT NULL,
  uploaded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT document_application FOREIGN KEY (application_id) REFERENCES registration_application(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS registration_event (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  state VARCHAR(20) NOT NULL,
  account_id CHAR(36),
  message VARCHAR(1000),
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT event_application FOREIGN KEY (application_id) REFERENCES registration_application(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_grade (
  id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  discipline VARCHAR(80) NOT NULL,
  grade VARCHAR(80) NOT NULL,
  awarded_on DATE NOT NULL,
  authority VARCHAR(160) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36),
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  withdrawn_at DATETIME(3),
  withdraw_reference VARCHAR(120),
  CONSTRAINT grade_person FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
