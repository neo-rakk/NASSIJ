-- Browser peripherals are inventory, never authentication principals.
CREATE TABLE IF NOT EXISTS card_reader_equipment (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  label VARCHAR(120) NOT NULL,
  profile_code VARCHAR(64) NOT NULL,
  catalogue_version INT NOT NULL,
  connection_kind ENUM('usb','bluetooth','wireless-receiver','integrated','other') NOT NULL,
  keyboard_suffix ENUM('enter','tab') NULL,
  point_id CHAR(36) NULL,
  diagnostic_at DATETIME(3) NULL,
  diagnostic_ok BOOLEAN NULL,
  revoked_at DATETIME(3) NULL,
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (point_id) REFERENCES card_access_point(id),
  INDEX (organisation_id,label)
) ENGINE=InnoDB;
ALTER TABLE card_access_terminal ADD COLUMN IF NOT EXISTS diagnostic_at DATETIME(3) NULL;
