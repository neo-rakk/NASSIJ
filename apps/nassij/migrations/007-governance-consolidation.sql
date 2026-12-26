-- Additive consolidation of lot 2. Rows written before this migration keep NULL: missing evidence is never rebuilt.
ALTER TABLE governance_framework ADD COLUMN IF NOT EXISTS constraints_snapshot JSON NULL;
ALTER TABLE governance_framework ADD COLUMN IF NOT EXISTS publication_sequence INT UNSIGNED NULL;
ALTER TABLE governance_framework ADD COLUMN IF NOT EXISTS pending_policy ENUM('keep','review') NOT NULL DEFAULT 'keep';
ALTER TABLE governance_meeting ADD COLUMN IF NOT EXISTS reviewed_version INT UNSIGNED NULL;
ALTER TABLE governance_meeting ADD COLUMN IF NOT EXISTS cancelled_at DATETIME(3) NULL;
ALTER TABLE governance_meeting ADD COLUMN IF NOT EXISTS cancel_reference VARCHAR(120) NULL;
ALTER TABLE governance_elector ADD COLUMN IF NOT EXISTS notice_sent_at DATETIME(3) NULL;
ALTER TABLE governance_elector ADD COLUMN IF NOT EXISTS notice_received_at DATETIME(3) NULL;
ALTER TABLE governance_resolution ADD COLUMN IF NOT EXISTS mode ENUM('election','designation') NULL;
ALTER TABLE governance_resolution ADD COLUMN IF NOT EXISTS target_organ_id CHAR(36) NULL;
ALTER TABLE governance_resolution ADD COLUMN IF NOT EXISTS eligibility JSON NULL;
ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS decision_office_id CHAR(36) NULL;
ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS eligibility_reference VARCHAR(120) NULL;
ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS review_reference VARCHAR(120) NULL;
ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS access_suspended_at DATETIME(3) NULL;
ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS suspension_reference VARCHAR(120) NULL;
ALTER TABLE governance_obligation ADD COLUMN IF NOT EXISTS organ_id CHAR(36) NULL;
ALTER TABLE governance_obligation ADD COLUMN IF NOT EXISTS framework_version INT UNSIGNED NULL;
ALTER TABLE governance_minutes ADD COLUMN IF NOT EXISTS rectifies_version INT UNSIGNED NULL;
ALTER TABLE governance_minutes ADD COLUMN IF NOT EXISTS correction_reason VARCHAR(300) NULL;
CREATE TABLE IF NOT EXISTS governance_evidence (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  subject_id CHAR(36) NOT NULL,
  action VARCHAR(60) NOT NULL,
  account_id CHAR(36),
  basis JSON NOT NULL,
  reference VARCHAR(120),
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX evidence_subject (subject_id, id),
  CONSTRAINT evidence_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_dossier (
  meeting_id CHAR(36) NOT NULL,
  minutes_version INT UNSIGNED NOT NULL,
  format VARCHAR(40) NOT NULL,
  content LONGTEXT NOT NULL,
  digest CHAR(64) NOT NULL,
  PRIMARY KEY (meeting_id, minutes_version),
  CONSTRAINT dossier_minutes FOREIGN KEY (meeting_id, minutes_version)
    REFERENCES governance_minutes(meeting_id, version)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS governance_invalidation (
  resolution_id CHAR(36) PRIMARY KEY,
  reference VARCHAR(120) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT invalidation_resolution FOREIGN KEY (resolution_id) REFERENCES governance_resolution(id)
) ENGINE=InnoDB;
