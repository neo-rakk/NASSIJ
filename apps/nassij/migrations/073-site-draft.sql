-- Draft of the home page blocks, kept apart until someone entitled publishes it. Additive only.
CREATE TABLE IF NOT EXISTS site_draft (
  organisation_id CHAR(36) PRIMARY KEY,
  blocks JSON NOT NULL,
  account_id CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT site_draft_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
