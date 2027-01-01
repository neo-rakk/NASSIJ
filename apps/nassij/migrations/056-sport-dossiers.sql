-- ED-029: external evidence, not issuance.
CREATE TABLE IF NOT EXISTS sport_record (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  discipline_id CHAR(36) NOT NULL,
  person_id CHAR(36),
  subject_key CHAR(36) NOT NULL,
  kind ENUM('affiliation','licence','club-insurance','person-insurance','aptitude') NOT NULL,
  issuer VARCHAR(120) NOT NULL,
  external_reference VARCHAR(120) NOT NULL,
  valid_from DATE NOT NULL,
  valid_until DATE,
  evidence_location VARCHAR(160),
  file_id CHAR(36) UNIQUE,
  reference VARCHAR(120) NOT NULL,
  recorded_by CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  verified_by CHAR(36),
  verified_at DATETIME(3),
  decision_reference VARCHAR(120),
  withdrawn_by CHAR(36),
  withdrawn_at DATETIME(3),
  withdraw_reference VARCHAR(120),
  UNIQUE (organisation_id,discipline_id,subject_key,kind,issuer,external_reference),
  CHECK ((kind IN ('affiliation','club-insurance') AND person_id IS NULL AND subject_key=organisation_id)
    OR (kind IN ('licence','person-insurance','aptitude') AND person_id IS NOT NULL AND subject_key=person_id)),
  CHECK (valid_until IS NULL OR valid_until>=valid_from),
  CHECK (file_id IS NOT NULL OR evidence_location IS NOT NULL),
  CHECK ((verified_by IS NULL AND verified_at IS NULL AND decision_reference IS NULL)
    OR (verified_by IS NOT NULL AND verified_at IS NOT NULL AND decision_reference IS NOT NULL AND verified_by<>recorded_by)),
  CHECK ((withdrawn_by IS NULL AND withdrawn_at IS NULL AND withdraw_reference IS NULL)
    OR (withdrawn_by IS NOT NULL AND withdrawn_at IS NOT NULL AND withdraw_reference IS NOT NULL)),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (discipline_id) REFERENCES sport_discipline(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (file_id) REFERENCES archive_file(id),
  FOREIGN KEY (recorded_by) REFERENCES account(id),
  FOREIGN KEY (verified_by) REFERENCES account(id),
  FOREIGN KEY (withdrawn_by) REFERENCES account(id),
  INDEX (organisation_id, person_id, discipline_id, kind),
  INDEX (organisation_id, valid_until)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sport_record_requirement (
  discipline_id CHAR(36) NOT NULL,
  kind ENUM('affiliation','licence','club-insurance','person-insurance','aptitude') NOT NULL,
  is_required BOOLEAN NOT NULL,
  reference VARCHAR(120) NOT NULL,
  recorded_by CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (discipline_id,kind),
  FOREIGN KEY (discipline_id) REFERENCES sport_discipline(id),
  FOREIGN KEY (recorded_by) REFERENCES account(id)
) ENGINE=InnoDB;
