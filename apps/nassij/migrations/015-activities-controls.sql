-- Lot 3 controls (N3-01 to N3-05). Additive; existing records keep their meaning.
CREATE TABLE IF NOT EXISTS person_civil (
  person_id CHAR(36) PRIMARY KEY,
  birth_date DATE NOT NULL,
  reference VARCHAR(120) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT civil_person FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
INSERT IGNORE INTO person_civil (person_id,birth_date,reference)
  SELECT person_id,birth_date,COALESCE(decision_reference,'015-reprise') FROM registration_application
  WHERE person_id IS NOT NULL AND state IN ('accepted','confirmed') ORDER BY submitted_at DESC;
ALTER TABLE activity_group
  ADD COLUMN IF NOT EXISTS age_rule ENUM('mandatory','indicative') NOT NULL DEFAULT 'mandatory',
  ADD COLUMN IF NOT EXISTS required_discipline VARCHAR(80),
  ADD COLUMN IF NOT EXISTS required_grade VARCHAR(80),
  ADD COLUMN IF NOT EXISTS members_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE registration_application
  ADD COLUMN IF NOT EXISTS representation_reference VARCHAR(120),
  ADD COLUMN IF NOT EXISTS authorization_reference VARCHAR(120),
  ADD COLUMN IF NOT EXISTS representation_verified_by CHAR(36),
  ADD COLUMN IF NOT EXISTS representation_verified_at DATETIME(3),
  ADD COLUMN IF NOT EXISTS distinct_reference VARCHAR(120);
ALTER TABLE registration_document ADD COLUMN IF NOT EXISTS purged_at DATETIME(3);
-- N3-01: a human verdict on two records that may describe one person. Records are never merged.
CREATE TABLE IF NOT EXISTS identity_match (
  person_a CHAR(36) NOT NULL,
  person_b CHAR(36) NOT NULL,
  verdict ENUM('same','distinct') NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36),
  decided_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (person_a, person_b),
  CONSTRAINT match_first FOREIGN KEY (person_a) REFERENCES identity_person(id),
  CONSTRAINT match_second FOREIGN KEY (person_b) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS person_civil_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  birth_date DATE NOT NULL,
  reference VARCHAR(120) NOT NULL,
  replaced_by CHAR(36),
  replaced_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT civil_history_person FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
-- N3-02: category, level and activity conditions, each proven for a person by a recorded human verification.
ALTER TABLE activity_group
  ADD COLUMN IF NOT EXISTS required_category VARCHAR(80),
  ADD COLUMN IF NOT EXISTS required_level VARCHAR(80),
  ADD COLUMN IF NOT EXISTS required_conditions JSON;
CREATE TABLE IF NOT EXISTS activity_qualification (
  id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  kind ENUM('category','level','condition') NOT NULL,
  label VARCHAR(80) NOT NULL,
  valid_until DATE,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36),
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  withdrawn_at DATETIME(3),
  withdraw_reference VARCHAR(120),
  INDEX qualification_person (person_id, kind),
  CONSTRAINT qualification_person_fk FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
