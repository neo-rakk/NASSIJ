CREATE TABLE IF NOT EXISTS sport_competition (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  discipline_id CHAR(36) NOT NULL,
  title_fr VARCHAR(160) NOT NULL,
  title_ar VARCHAR(160) NOT NULL,
  organiser VARCHAR(160) NOT NULL,
  venue VARCHAR(160) NOT NULL,
  territory ENUM('domestic','abroad') NOT NULL,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  cancelled_at DATETIME(3),
  cancellation_reference VARCHAR(120),
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (discipline_id) REFERENCES sport_discipline(id),
  INDEX (organisation_id,starts_at),
  CHECK (ends_at>starts_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sport_competition_entry (
  id CHAR(36) PRIMARY KEY,
  competition_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  evidence JSON NOT NULL,
  withdrawn_at DATETIME(3),
  withdrawal_reference VARCHAR(120),
  active_slot BOOLEAN GENERATED ALWAYS AS (CASE WHEN withdrawn_at IS NULL THEN 1 ELSE NULL END) STORED,
  UNIQUE (competition_id,person_id,active_slot),
  INDEX (person_id),
  FOREIGN KEY (competition_id) REFERENCES sport_competition(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sport_competition_result (
  id CHAR(36) PRIMARY KEY,
  entry_id CHAR(36) NOT NULL,
  revision INT UNSIGNED NOT NULL,
  outcome ENUM('participated','ranked','absent','retired') NOT NULL,
  placement SMALLINT UNSIGNED,
  reference VARCHAR(120) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (entry_id,revision),
  FOREIGN KEY (entry_id) REFERENCES sport_competition_entry(id),
  CHECK ((outcome='ranked' AND placement IS NOT NULL AND placement>0) OR (outcome<>'ranked' AND placement IS NULL))
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sport_competition_trip (
  competition_id CHAR(36) PRIMARY KEY,
  meeting_place VARCHAR(160) NOT NULL,
  depart_at DATETIME(3) NOT NULL,
  return_at DATETIME(3) NOT NULL,
  transport VARCHAR(120) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  ministry_reference VARCHAR(120),
  federation_reference VARCHAR(120),
  confirmed_at DATETIME(3),
  FOREIGN KEY (competition_id) REFERENCES sport_competition(id),
  CHECK (return_at>depart_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sport_competition_notice (
  competition_id CHAR(36) NOT NULL,
  version INT UNSIGNED NOT NULL,
  meeting_at DATETIME(3) NOT NULL,
  meeting_place VARCHAR(160) NOT NULL,
  information_fr VARCHAR(500) NOT NULL,
  information_ar VARCHAR(500) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  PRIMARY KEY (competition_id,version),
  FOREIGN KEY (competition_id) REFERENCES sport_competition(id)
) ENGINE=InnoDB;
