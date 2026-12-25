CREATE TABLE IF NOT EXISTS association_environment (
  singleton TINYINT PRIMARY KEY CHECK (singleton = 1),
  mode ENUM('recette','production') NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO association_environment (singleton,mode) SELECT singleton,mode FROM installation;
CREATE TABLE IF NOT EXISTS publisher_checkpoint (
  purpose VARCHAR(32) PRIMARY KEY,
  sequence INT UNSIGNED NOT NULL,
  digest CHAR(64) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS regulatory_snapshot (
  profile_code VARCHAR(40) NOT NULL,
  profile_version INT UNSIGNED NOT NULL,
  digest CHAR(64) NOT NULL,
  snapshot JSON NOT NULL,
  PRIMARY KEY (profile_code, profile_version),
  CONSTRAINT snapshot_profile FOREIGN KEY (profile_code, profile_version) REFERENCES profile_version(profile_code,version)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS licence_history (
  id CHAR(36) PRIMARY KEY,
  installation_id CHAR(36) NOT NULL,
  replaces_id CHAR(36) NULL,
  action ENUM('activated','renewed','transferred-in') NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT history_installation FOREIGN KEY (installation_id) REFERENCES installation(id)
) ENGINE=InnoDB;
INSERT IGNORE INTO licence_history (id, installation_id, action)
  SELECT licence_id, id, 'activated' FROM installation;
CREATE TABLE IF NOT EXISTS login_attempt (
  account_digest BINARY(32) NOT NULL,
  bucket INT UNSIGNED NOT NULL,
  attempts SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (account_digest,bucket),
  INDEX login_attempt_bucket (bucket)
) ENGINE=InnoDB;
