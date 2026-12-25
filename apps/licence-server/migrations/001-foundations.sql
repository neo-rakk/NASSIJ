CREATE TABLE IF NOT EXISTS licence_environment (
  singleton TINYINT NOT NULL PRIMARY KEY CHECK (singleton = 1),
  environment ENUM('recette','production') NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS licence_issuance (
  id CHAR(36) NOT NULL PRIMARY KEY,
  installation_id CHAR(36) NOT NULL,
  environment ENUM('recette','production') NOT NULL,
  key_id VARCHAR(60) NOT NULL,
  issued_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  CHECK(expires_at > issued_at),
  INDEX issuance_installation(installation_id)
) ENGINE=InnoDB;
