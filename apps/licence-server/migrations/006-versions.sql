-- Acquired versions and distributions due to each title (D-OFFRE-005). Rows are never removed.
ALTER TABLE distribution
  ADD COLUMN IF NOT EXISTS offered TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS security_withdrawal TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS withdrawal_reason VARCHAR(300) NULL,
  ADD COLUMN IF NOT EXISTS archived_at DATETIME(3) NULL;
CREATE TABLE IF NOT EXISTS title_version (
  title_id CHAR(36) NOT NULL,
  version VARCHAR(40) NOT NULL,
  basis ENUM('acquired','offered','replacement') NOT NULL,
  edition ENUM('essentiel','pro') NOT NULL,
  granted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (title_id, version),
  CONSTRAINT version_title FOREIGN KEY (title_id) REFERENCES title(id)
) ENGINE=InnoDB;
INSERT IGNORE INTO title_version (title_id,version,basis,edition,granted_at)
  SELECT id,software_version,'acquired',edition,issued_at FROM title;
INSERT IGNORE INTO title_version (title_id,version,basis,edition)
  SELECT t.id,d.version,'offered',t.edition FROM title t JOIN distribution d ON d.offered=1 AND d.withdrawn_at IS NULL
  WHERE t.revoked_at IS NULL AND (t.valid_until IS NULL OR t.valid_until>UTC_TIMESTAMP(3));
