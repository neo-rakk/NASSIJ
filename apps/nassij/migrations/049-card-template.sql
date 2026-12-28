-- Common edition presentation settings; card identifiers and historical states are unchanged.
CREATE TABLE IF NOT EXISTS card_print_template (
  organisation_id CHAR(36) PRIMARY KEY,
  version INT NOT NULL DEFAULT 1,
  subtitle_fr VARCHAR(40) NOT NULL DEFAULT '',
  subtitle_ar VARCHAR(40) NOT NULL DEFAULT '',
  accent CHAR(7) NULL,
  layout ENUM('classic','compact') NOT NULL DEFAULT 'classic',
  show_logo BOOLEAN NOT NULL DEFAULT TRUE,
  show_photo BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (updated_by) REFERENCES account(id)
) ENGINE=InnoDB;
