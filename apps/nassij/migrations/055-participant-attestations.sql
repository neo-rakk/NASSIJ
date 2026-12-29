-- Link an explicitly delivered, individual attestation to its existing registration and private archive.
-- Never generate an attestation from attendance, payment or registration status alone.
CREATE TABLE IF NOT EXISTS activity_attestation (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  application_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  file_id CHAR(36) NOT NULL UNIQUE,
  title_fr VARCHAR(160) NOT NULL,
  title_ar VARCHAR(160) NOT NULL,
  issued_on DATE NOT NULL,
  issued_reference VARCHAR(120) NOT NULL,
  recorded_by CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  withdrawn_at DATETIME(3),
  withdrawn_by CHAR(36),
  withdrawal_reference VARCHAR(120),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (application_id) REFERENCES registration_application(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (file_id) REFERENCES archive_file(id),
  FOREIGN KEY (recorded_by) REFERENCES account(id),
  FOREIGN KEY (withdrawn_by) REFERENCES account(id),
  INDEX (person_id, issued_on),
  INDEX (application_id, issued_on)
) ENGINE=InnoDB;
