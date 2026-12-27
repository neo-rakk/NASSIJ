-- Registre du patrimoine (ED-040) : un inventaire, sans écriture comptable ni amortissement. Rien n'est effacé.
CREATE TABLE IF NOT EXISTS asset (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  label VARCHAR(160) NOT NULL,
  category VARCHAR(80) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  state ENUM('good','worn','damaged','unknown') NOT NULL,
  location VARCHAR(120),
  holder VARCHAR(120),
  -- Une date ou une valeur non établie reste vide : elle n'est jamais estimée.
  acquired_on DATE,
  acquisition_value BIGINT UNSIGNED,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  withdrawn_on DATE,
  CONSTRAINT asset_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS asset_event (
  id CHAR(36) NOT NULL PRIMARY KEY,
  asset_id CHAR(36) NOT NULL,
  kind ENUM('record','update','withdrawal') NOT NULL,
  state ENUM('good','worn','damaged','unknown') NOT NULL,
  location VARCHAR(120),
  holder VARCHAR(120),
  note VARCHAR(500),
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT asset_event_asset FOREIGN KEY (asset_id) REFERENCES asset(id)
) ENGINE=InnoDB;
