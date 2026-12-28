-- ED-005 / ED-016: private scanned files attached to archive register documents.
CREATE TABLE IF NOT EXISTS archive_file (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  document_id CHAR(36) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  content LONGBLOB NOT NULL,
  account_id CHAR(36) NOT NULL,
  uploaded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (document_id) REFERENCES archive_document(id),
  FOREIGN KEY (account_id) REFERENCES account(id),
  INDEX (document_id, uploaded_at)
) ENGINE=InnoDB;
