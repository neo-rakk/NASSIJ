-- WEB-PUBLIC-001 and ED-043/044: public site of the association. Additive only.
CREATE TABLE IF NOT EXISTS site_setting (
  organisation_id CHAR(36) NOT NULL,
  version INT UNSIGNED NOT NULL,
  settings JSON NOT NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organisation_id, version),
  CONSTRAINT site_setting_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS site_media (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  mime VARCHAR(20) NOT NULL,
  size INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  content MEDIUMBLOB,
  alt_fr VARCHAR(200) NOT NULL,
  alt_ar VARCHAR(200),
  consent_reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  removed_at DATETIME(3),
  CONSTRAINT site_media_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS site_page (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  slug VARCHAR(60) NOT NULL,
  title_fr VARCHAR(160) NOT NULL,
  title_ar VARCHAR(160),
  body_fr TEXT NOT NULL,
  body_ar TEXT,
  position SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  in_menu BOOLEAN NOT NULL DEFAULT TRUE,
  state ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  account_id CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (organisation_id, slug),
  CONSTRAINT site_page_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS site_post (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  title_fr VARCHAR(160) NOT NULL,
  title_ar VARCHAR(160),
  summary_fr VARCHAR(300),
  summary_ar VARCHAR(300),
  body_fr TEXT NOT NULL,
  body_ar TEXT,
  category VARCHAR(60),
  audience ENUM('public','members') NOT NULL DEFAULT 'public',
  media_id CHAR(36),
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  state ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  publish_at DATETIME(3),
  account_id CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX site_post_listing (organisation_id, state, publish_at),
  CONSTRAINT site_post_org FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  CONSTRAINT site_post_media FOREIGN KEY (media_id) REFERENCES site_media(id)
) ENGINE=InnoDB;
-- A section appears on the public site only once someone has chosen to present it.
CREATE TABLE IF NOT EXISTS site_section (
  section_id CHAR(36) PRIMARY KEY,
  summary_fr VARCHAR(600) NOT NULL,
  summary_ar VARCHAR(600),
  visible BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT site_section_ref FOREIGN KEY (section_id) REFERENCES activity_section(id)
) ENGINE=InnoDB;
