-- Reprise de l'existant : une installation ne crée ni l'organisation ni ses mandats.
-- Trois dates distinctes : origine réelle, enregistrement dans NASSIJ, mise en exploitation.
CREATE TABLE IF NOT EXISTS takeover (
  organisation_id CHAR(36) NOT NULL PRIMARY KEY,
  mode ENUM('new','existing') NOT NULL,
  founded_on DATE,
  approved_on DATE,
  operating_from DATE NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT takeover_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS takeover_domain (
  organisation_id CHAR(36) NOT NULL,
  domain VARCHAR(30) NOT NULL,
  state ENUM('todo','in-progress','complete','not-applicable') NOT NULL,
  reference VARCHAR(120) NOT NULL,
  decided_by VARCHAR(130) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organisation_id, domain),
  CONSTRAINT takeover_domain_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS takeover_record (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  domain VARCHAR(30) NOT NULL,
  subject_type VARCHAR(40) NOT NULL,
  subject_id VARCHAR(64),
  label VARCHAR(200) NOT NULL,
  origin_date DATE,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  provenance ENUM('original','certified-copy','copy','register','declaration') NOT NULL,
  evidence VARCHAR(120) NOT NULL,
  status ENUM('declared','verified','disputed','rejected') NOT NULL DEFAULT 'declared',
  details JSON,
  recorded_by VARCHAR(130) NOT NULL,
  verified_by VARCHAR(130),
  verified_at DATETIME(3),
  verification_reference VARCHAR(120),
  UNIQUE KEY takeover_subject (organisation_id, domain, subject_type, subject_id),
  INDEX takeover_record_domain (organisation_id, domain, status),
  CONSTRAINT takeover_record_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
