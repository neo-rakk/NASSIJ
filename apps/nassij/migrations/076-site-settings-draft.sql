-- Draft of the presentation settings, kept apart until someone entitled publishes it. Additive only.
CREATE TABLE IF NOT EXISTS site_settings_draft (
  organisation_id CHAR(36) PRIMARY KEY,
  settings JSON NOT NULL,
  account_id CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT site_settings_draft_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
