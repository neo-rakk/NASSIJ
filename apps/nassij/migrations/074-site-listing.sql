-- A session or an event campaign shown on the public site because someone entitled asked for it. Additive only.
CREATE TABLE IF NOT EXISTS site_listing (
  source_id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  kind ENUM('session','campaign') NOT NULL,
  title_fr VARCHAR(160) NOT NULL,
  title_ar VARCHAR(160),
  summary_fr VARCHAR(600),
  summary_ar VARCHAR(600),
  audience ENUM('public','members') NOT NULL,
  publish_at DATETIME(3) NOT NULL,
  media_id CHAR(36),
  video_url VARCHAR(300),
  featured BOOLEAN NOT NULL,
  postponed BOOLEAN NOT NULL,
  account_id CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX site_listing_shown (organisation_id, publish_at),
  CONSTRAINT site_listing_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT site_listing_media FOREIGN KEY (media_id) REFERENCES site_media(id)
) ENGINE=InnoDB;
