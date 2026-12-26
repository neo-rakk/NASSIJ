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
