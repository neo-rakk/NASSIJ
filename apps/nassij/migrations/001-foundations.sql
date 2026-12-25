CREATE TABLE IF NOT EXISTS installation_guard (
  singleton TINYINT NOT NULL PRIMARY KEY CHECK (singleton = 1)
) ENGINE=InnoDB;
INSERT IGNORE INTO installation_guard VALUES (1);
CREATE TABLE IF NOT EXISTS regulatory_profile (
  code VARCHAR(40) PRIMARY KEY,
  nature ENUM('association','csa-unisport','csa-omnisports') NOT NULL,
  territory ENUM('commune','wilaya','inter-wilayas','national') NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS profile_version (
  profile_code VARCHAR(40) NOT NULL,
  version INT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  effective_until DATE NULL,
  qualification ENUM('pending','qualified','fixture') NOT NULL,
  evidence VARCHAR(240) NULL,
  policy JSON NOT NULL,
  PRIMARY KEY(profile_code, version),
  CONSTRAINT profile_version_profile FOREIGN KEY(profile_code) REFERENCES regulatory_profile(code),
  CHECK(effective_until IS NULL OR effective_until > effective_from),
  CHECK(qualification <> 'qualified' OR evidence IS NOT NULL)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS legal_source (
  code VARCHAR(40) PRIMARY KEY,
  citation VARCHAR(160) NOT NULL,
  official_url VARCHAR(300) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS profile_rule (
  profile_code VARCHAR(40) NOT NULL,
  profile_version INT UNSIGNED NOT NULL,
  rule_code VARCHAR(40) NOT NULL,
  source_code VARCHAR(40) NOT NULL,
  provision VARCHAR(120) NOT NULL,
  verification ENUM('pending','verified','fixture') NOT NULL,
  PRIMARY KEY(profile_code, profile_version, rule_code),
  CONSTRAINT rule_profile FOREIGN KEY(profile_code, profile_version) REFERENCES profile_version(profile_code,version),
  CONSTRAINT rule_source FOREIGN KEY(source_code) REFERENCES legal_source(code)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS installation (
  singleton TINYINT NOT NULL PRIMARY KEY CHECK (singleton = 1),
  id CHAR(36) NOT NULL UNIQUE,
  mode ENUM('production','recette') NOT NULL,
  licence_id CHAR(36) NOT NULL,
  licence_token TEXT NOT NULL,
  installed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT installation_single FOREIGN KEY(singleton) REFERENCES installation_guard(singleton)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS organisation (
  id CHAR(36) NOT NULL PRIMARY KEY,
  installation_id CHAR(36) NOT NULL UNIQUE,
  profile_code VARCHAR(40) NOT NULL,
  profile_version INT UNSIGNED NOT NULL,
  statutory_object VARCHAR(300) NOT NULL,
  object_category ENUM('culture','social','sport','other') NOT NULL,
  territory ENUM('commune','wilaya','inter-wilayas','national') NOT NULL,
  CONSTRAINT organisation_installation FOREIGN KEY(installation_id) REFERENCES installation(id),
  CONSTRAINT organisation_profile FOREIGN KEY(profile_code, profile_version) REFERENCES profile_version(profile_code,version)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS administrative_identity (
  organisation_id CHAR(36) NOT NULL PRIMARY KEY,
  legal_name VARCHAR(160) NOT NULL,
  seat VARCHAR(240) NOT NULL,
  registration_ref VARCHAR(100) NOT NULL,
  approval_ref VARCHAR(100) NULL,
  CONSTRAINT identity_organisation FOREIGN KEY(organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS statutes_version (
  organisation_id CHAR(36) NOT NULL,
  version INT UNSIGNED NOT NULL,
  reference VARCHAR(100) NOT NULL,
  effective_from DATE NOT NULL,
  PRIMARY KEY(organisation_id,version),
  CONSTRAINT statutes_organisation FOREIGN KEY(organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS organisation_configuration (
  organisation_id CHAR(36) NOT NULL PRIMARY KEY,
  accent CHAR(7) NOT NULL,
  disciplines JSON NOT NULL,
  CONSTRAINT configuration_organisation FOREIGN KEY(organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS capability_activation (
  organisation_id CHAR(36) NOT NULL,
  capability VARCHAR(40) NOT NULL,
  enabled BOOLEAN NOT NULL,
  PRIMARY KEY(organisation_id,capability),
  CONSTRAINT capability_organisation FOREIGN KEY(organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS organisation_period (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  kind ENUM('season','fiscal-year') NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  CONSTRAINT period_organisation FOREIGN KEY(organisation_id) REFERENCES organisation(id),
  UNIQUE(organisation_id,kind,starts_on),
  CHECK(ends_on >= starts_on)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS account (
  id CHAR(36) NOT NULL PRIMARY KEY,
  installation_id CHAR(36) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  email VARCHAR(254) COLLATE utf8mb4_bin NOT NULL UNIQUE,
  password_hash VARCHAR(160) NOT NULL,
  role ENUM('technical-admin') NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT account_installation FOREIGN KEY(installation_id) REFERENCES installation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS session (
  digest BINARY(32) NOT NULL PRIMARY KEY,
  account_id CHAR(36) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  INDEX session_expiry(expires_at),
  CONSTRAINT session_account FOREIGN KEY(account_id) REFERENCES account(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS audit_event (
  id BIGINT UNSIGNED NOT NULL PRIMARY KEY AUTO_INCREMENT,
  account_id CHAR(36) NULL,
  action VARCHAR(60) NOT NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT audit_account FOREIGN KEY(account_id) REFERENCES account(id)
) ENGINE=InnoDB;
