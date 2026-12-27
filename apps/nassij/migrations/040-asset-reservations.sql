-- ED-041: documented reservations hold known usable stock until fulfilment or cancellation.
CREATE TABLE IF NOT EXISTS asset_reservation (
  id CHAR(36) PRIMARY KEY,
  asset_id CHAR(36) NOT NULL,
  borrower_person_id CHAR(36) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  remaining INT UNSIGNED NOT NULL,
  starts_on DATE NOT NULL,
  due_on DATE NOT NULL,
  purpose VARCHAR(160) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  opened_by CHAR(36) NOT NULL,
  opened_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES asset(id),
  FOREIGN KEY (borrower_person_id) REFERENCES identity_person(id),
  FOREIGN KEY (opened_by) REFERENCES account(id),
  CHECK (quantity>0 AND remaining<=quantity AND due_on>=starts_on),
  INDEX (asset_id,remaining,starts_on)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS asset_reservation_event (
  id CHAR(36) PRIMARY KEY,
  reservation_id CHAR(36) NOT NULL,
  kind ENUM('cancelled','fulfilled') NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (reservation_id) REFERENCES asset_reservation(id),
  FOREIGN KEY (account_id) REFERENCES account(id),
  CHECK (quantity>0),
  INDEX (reservation_id,recorded_at)
) ENGINE=InnoDB;
