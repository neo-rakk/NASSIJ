-- ED-028 — catalogue sportif paramétrable, sans imposer de nomenclature.
CREATE TABLE IF NOT EXISTS sport_discipline (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  code VARCHAR(30) NOT NULL,
  label_fr VARCHAR(80) NOT NULL,
  label_ar VARCHAR(80) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  archived_at DATETIME(3),
  -- A candidate has no declaration. A mapped ID stays linked to the original declared name.
  declared_label VARCHAR(80),
  declaration_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
  declaration_reference VARCHAR(120),
  UNIQUE (organisation_id, code),
  UNIQUE (organisation_id, declaration_key),
  CHECK ((declared_label IS NULL AND declaration_key IS NULL AND declaration_reference IS NULL) OR
    (declared_label IS NOT NULL AND declaration_key IS NOT NULL AND declaration_reference IS NOT NULL)),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sport_category (
  id CHAR(36) PRIMARY KEY,
  discipline_id CHAR(36) NOT NULL,
  code VARCHAR(30) NOT NULL,
  label_fr VARCHAR(80) NOT NULL,
  label_ar VARCHAR(80) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  UNIQUE (discipline_id, code),
  FOREIGN KEY (discipline_id) REFERENCES sport_discipline(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sport_season (
  id CHAR(36) PRIMARY KEY,
  discipline_id CHAR(36) NOT NULL,
  label VARCHAR(40) NOT NULL,
  starts_on DATE,
  ends_on DATE,
  reference VARCHAR(120) NOT NULL,
  UNIQUE (discipline_id, label),
  CHECK ((starts_on IS NULL AND ends_on IS NULL) OR
    (starts_on IS NOT NULL AND ends_on IS NOT NULL AND starts_on <= ends_on)),
  FOREIGN KEY (discipline_id) REFERENCES sport_discipline(id)
) ENGINE=InnoDB;

-- Explicit links keep the original section and group history and references unchanged.
CREATE TABLE IF NOT EXISTS sport_section (
  section_id CHAR(36) PRIMARY KEY,
  discipline_id CHAR(36) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  FOREIGN KEY (section_id) REFERENCES activity_section(id),
  FOREIGN KEY (discipline_id) REFERENCES sport_discipline(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sport_group (
  group_id CHAR(36) PRIMARY KEY,
  category_id CHAR(36),
  season_id CHAR(36) NOT NULL,
  kind ENUM('group','team') NOT NULL,
  reference VARCHAR(120) NOT NULL,
  FOREIGN KEY (group_id) REFERENCES activity_group(id),
  FOREIGN KEY (category_id) REFERENCES sport_category(id),
  FOREIGN KEY (season_id) REFERENCES sport_season(id)
) ENGINE=InnoDB;

-- Preserve each classification decision, including subsequent reconfiguration.
CREATE TABLE IF NOT EXISTS sport_group_history (
  id CHAR(36) PRIMARY KEY,
  group_id CHAR(36) NOT NULL,
  category_id CHAR(36),
  season_id CHAR(36) NOT NULL,
  kind ENUM('group','team') NOT NULL,
  reference VARCHAR(120) NOT NULL,
  recorded_by CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (group_id) REFERENCES activity_group(id),
  FOREIGN KEY (category_id) REFERENCES sport_category(id),
  FOREIGN KEY (season_id) REFERENCES sport_season(id),
  FOREIGN KEY (recorded_by) REFERENCES account(id),
  INDEX (group_id, recorded_at)
) ENGINE=InnoDB;
