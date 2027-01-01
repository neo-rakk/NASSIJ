-- ED-047: versioned document models and numbered issuance. A model version and an issued text are never rewritten.
CREATE TABLE IF NOT EXISTS document_model (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  version INT UNSIGNED NOT NULL,
  prefix VARCHAR(12) NOT NULL,
  title_fr VARCHAR(160) NOT NULL,
  title_ar VARCHAR(160) NOT NULL,
  body_fr TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  account_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  UNIQUE KEY model_version (organisation_id, code, version)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS document_series (
  organisation_id CHAR(36) NOT NULL,
  prefix VARCHAR(12) NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  last_number INT UNSIGNED NOT NULL,
  PRIMARY KEY (organisation_id, prefix, year)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS document_issued (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  model_id CHAR(36) NOT NULL,
  number VARCHAR(32) NOT NULL,
  person_id CHAR(36) NULL,
  title_fr VARCHAR(160) NOT NULL,
  title_ar VARCHAR(160) NOT NULL,
  body_fr TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  issued_on DATE NOT NULL,
  account_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  cancelled_at DATETIME(3) NULL,
  cancel_reason VARCHAR(300) NULL,
  cancelled_by CHAR(36) NULL,
  UNIQUE KEY issued_number (organisation_id, number),
  CONSTRAINT issued_model FOREIGN KEY (model_id) REFERENCES document_model(id)
) ENGINE=InnoDB;
