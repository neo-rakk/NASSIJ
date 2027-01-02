-- ED-016: register of beneficial owners (loi 05-01 art. 8 bis, décret exécutif 26-163). Append-only: a change or a
-- cessation adds a line, nothing is rewritten or erased. Identity particulars are sealed under the local keys.
CREATE TABLE IF NOT EXISTS beneficial_entry (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  sequence INT UNSIGNED NOT NULL,
  person_id CHAR(36) NOT NULL,
  kind ENUM('identified','updated','ceased') NOT NULL,
  criterion ENUM('holding','control','representative') NOT NULL,
  share_percent DECIMAL(5,2) NULL,
  control_detail VARCHAR(600) NOT NULL,
  became_on DATE NOT NULL,
  ceased_on DATE NULL,
  reason VARCHAR(1000) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  key_id VARCHAR(40) NOT NULL,
  sealed BLOB NOT NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (organisation_id, sequence),
  CONSTRAINT beneficial_entry_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT beneficial_entry_person FOREIGN KEY (person_id) REFERENCES identity_person(id),
  CONSTRAINT beneficial_entry_account FOREIGN KEY (account_id) REFERENCES account(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS beneficial_piece (
  file_id CHAR(36) NOT NULL PRIMARY KEY,
  entry_id CHAR(36) NOT NULL,
  label VARCHAR(160) NOT NULL,
  CONSTRAINT beneficial_piece_file FOREIGN KEY (file_id) REFERENCES archive_file(id),
  CONSTRAINT beneficial_piece_entry FOREIGN KEY (entry_id) REFERENCES beneficial_entry(id)
) ENGINE=InnoDB;
-- What has to be declared, and the proof recorded once the organisation has filed it itself. Nothing is sent.
CREATE TABLE IF NOT EXISTS beneficial_declaration (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  kind ENUM('initial','change','confirmation') NOT NULL,
  year SMALLINT UNSIGNED NULL,
  due_on DATE NOT NULL,
  up_to_sequence INT UNSIGNED NULL,
  filed_on DATE NULL,
  filing_ref VARCHAR(120) NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (organisation_id, kind, year),
  CONSTRAINT beneficial_declaration_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT beneficial_declaration_account FOREIGN KEY (account_id) REFERENCES account(id)
) ENGINE=InnoDB;
