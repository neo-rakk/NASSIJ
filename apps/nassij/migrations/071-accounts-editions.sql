-- ED-034: frozen editions of the annual statements and the review of the two signing office holders.
CREATE TABLE IF NOT EXISTS finance_edition (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  exercise_id CHAR(36) NOT NULL,
  number INT UNSIGNED NOT NULL,
  definitive BOOLEAN NOT NULL,
  content LONGTEXT NOT NULL,
  sha256 CHAR(64) NOT NULL,
  account_id CHAR(36) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY edition_number (exercise_id, number),
  CONSTRAINT edition_exercise FOREIGN KEY (exercise_id) REFERENCES finance_exercise(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS finance_signature (
  edition_id CHAR(36) NOT NULL,
  role ENUM('president','treasurer') NOT NULL,
  person_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  office_id CHAR(36) NOT NULL,
  decision ENUM('accepted','refused') NOT NULL,
  reason VARCHAR(500) NULL,
  reference VARCHAR(120) NOT NULL,
  decided_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (edition_id, role),
  CONSTRAINT signature_edition FOREIGN KEY (edition_id) REFERENCES finance_edition(id),
  CONSTRAINT signature_office FOREIGN KEY (office_id) REFERENCES governance_office(id)
) ENGINE=InnoDB;
