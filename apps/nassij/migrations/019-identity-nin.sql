-- D-IDENTITE-001: national identification number, consent and collisions; retention of pieces by category. Additive.
CREATE TABLE IF NOT EXISTS identity_nin_policy (
  organisation_id CHAR(36) NOT NULL,
  version INT UNSIGNED NOT NULL,
  basis ENUM('consent','legal') NOT NULL,
  -- The last version whose change was substantial: an agreement given since then still covers the processing.
  consent_version INT UNSIGNED NOT NULL,
  purposes VARCHAR(200) NOT NULL,
  purpose_fr VARCHAR(600) NOT NULL,
  purpose_ar VARCHAR(600) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36),
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  retired_at DATETIME(3),
  PRIMARY KEY (organisation_id, version),
  CONSTRAINT nin_policy_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identity_nin (
  person_id CHAR(36) PRIMARY KEY,
  state ENUM('declared','checking','verified','contested') NOT NULL,
  key_id VARCHAR(40) NOT NULL,
  sealed VARBINARY(64) NOT NULL,
  fingerprint BINARY(32) UNIQUE,
  policy_version INT UNSIGNED NOT NULL,
  evidence_reference VARCHAR(120),
  verified_by CHAR(36),
  verified_at DATETIME(3),
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT nin_person FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identity_collision (
  person_a CHAR(36) NOT NULL,
  person_b CHAR(36) NOT NULL,
  detected_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (person_a, person_b),
  CONSTRAINT collision_first FOREIGN KEY (person_a) REFERENCES identity_person(id),
  CONSTRAINT collision_second FOREIGN KEY (person_b) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS registration_identifier (
  application_id CHAR(36) NOT NULL,
  subject ENUM('applicant','representative') NOT NULL,
  key_id VARCHAR(40) NOT NULL,
  sealed VARBINARY(64) NOT NULL,
  policy_version INT UNSIGNED NOT NULL,
  PRIMARY KEY (application_id, subject),
  CONSTRAINT identifier_application FOREIGN KEY (application_id) REFERENCES registration_application(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS identity_consent (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  person_id CHAR(36),
  application_id CHAR(36),
  policy_version INT UNSIGNED NOT NULL,
  -- Each row is one ground that justifies holding a number: an agreement, or a recorded legal obligation.
  subject ENUM('applicant','representative') NOT NULL DEFAULT 'applicant',
  basis ENUM('consent','legal') NOT NULL,
  given_by ENUM('self','representative','structure') NOT NULL,
  giver_name VARCHAR(120),
  account_id CHAR(36),
  given_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  withdrawn_at DATETIME(3),
  withdraw_reference VARCHAR(120),
  withdrawn_by CHAR(36),
  INDEX consent_person (person_id),
  CONSTRAINT consent_person_fk FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT consent_application FOREIGN KEY (application_id) REFERENCES registration_application(id)
) ENGINE=InnoDB;
ALTER TABLE registration_document ADD COLUMN IF NOT EXISTS category VARCHAR(20) NOT NULL DEFAULT 'other';
CREATE TABLE IF NOT EXISTS document_retention (
  organisation_id CHAR(36) NOT NULL,
  category VARCHAR(20) NOT NULL,
  days INT UNSIGNED NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36),
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organisation_id, category),
  CONSTRAINT retention_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
-- A group may require a confirmed registration (N3-13). Existing groups keep their rules and their assignments.
ALTER TABLE activity_group ADD COLUMN IF NOT EXISTS enrolment_required BOOLEAN NOT NULL DEFAULT FALSE;
