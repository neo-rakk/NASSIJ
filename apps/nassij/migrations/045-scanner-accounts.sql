-- D-122 — dedicated scanner accounts never link to an individual dossier.
ALTER TABLE account MODIFY role ENUM('technical-admin','individual','scanner') NOT NULL;
CREATE TABLE IF NOT EXISTS scanner_account (
  account_id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  primary_slot TINYINT NULL,
  revoked_at DATETIME(3) NULL,
  CONSTRAINT scanner_account_fk FOREIGN KEY (account_id) REFERENCES account(id),
  CONSTRAINT scanner_organisation_fk FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT scanner_slot CHECK (primary_slot IS NULL OR (primary_slot=1 AND revoked_at IS NULL)),
  UNIQUE KEY scanner_free_slot (organisation_id,primary_slot)
) ENGINE=InnoDB;
