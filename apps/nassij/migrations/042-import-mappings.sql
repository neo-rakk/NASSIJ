-- ED-012: reusable, immutable column mappings. No source rows are retained.
CREATE TABLE IF NOT EXISTS takeover_import_mapping (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  domain VARCHAR(40) NOT NULL,
  label VARCHAR(80) NOT NULL,
  columns_json JSON NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  archived_at DATETIME(3) NULL,
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (account_id) REFERENCES account(id),
  INDEX (organisation_id,domain,archived_at,created_at)
) ENGINE=InnoDB;
