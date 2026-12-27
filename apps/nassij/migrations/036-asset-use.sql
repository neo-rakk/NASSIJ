-- ED-041: allocations sur inventaire existant, preuves de retour conservées.
CREATE TABLE IF NOT EXISTS asset_use (
  id CHAR(36) PRIMARY KEY,
  asset_id CHAR(36) NOT NULL,
  kind ENUM('loan','maintenance','unusable') NOT NULL,
  borrower_person_id CHAR(36) NULL,
  quantity INT UNSIGNED NOT NULL,
  remaining INT UNSIGNED NOT NULL,
  due_on DATE NULL,
  purpose VARCHAR(160) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  opened_by CHAR(36) NOT NULL,
  opened_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES asset(id),
  FOREIGN KEY (borrower_person_id) REFERENCES identity_person(id),
  FOREIGN KEY (opened_by) REFERENCES account(id),
  CHECK (quantity > 0 AND remaining <= quantity),
  CHECK ((kind='loan' AND borrower_person_id IS NOT NULL) OR (kind IN ('maintenance','unusable') AND borrower_person_id IS NULL)),
  INDEX (asset_id, remaining, opened_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS asset_use_return (
  id CHAR(36) PRIMARY KEY,
  use_id CHAR(36) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  state ENUM('good','worn','damaged','unknown') NOT NULL,
  reference VARCHAR(120) NOT NULL,
  note VARCHAR(500) NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (use_id) REFERENCES asset_use(id),
  FOREIGN KEY (account_id) REFERENCES account(id),
  CHECK (quantity > 0),
  INDEX (use_id, recorded_at)
) ENGINE=InnoDB;
