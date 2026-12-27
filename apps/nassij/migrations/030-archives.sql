-- Registre des documents et archives (ED-005) : où se trouve chaque pièce. Rien n'est effacé, aucune durée de
-- conservation n'est supposée.
CREATE TABLE IF NOT EXISTS archive_document (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  kind ENUM('statutes','approval','minutes','correspondence','agreement','accounting','register','other') NOT NULL,
  title VARCHAR(200) NOT NULL,
  -- Laissée vide tant qu'elle n'est pas établie.
  document_date DATE,
  location VARCHAR(160) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT archive_document_org FOREIGN KEY (organisation_id) REFERENCES organisation(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS archive_move (
  id CHAR(36) NOT NULL PRIMARY KEY,
  document_id CHAR(36) NOT NULL,
  location VARCHAR(160) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT archive_move_document FOREIGN KEY (document_id) REFERENCES archive_document(id)
) ENGINE=InnoDB;
