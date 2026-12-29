-- A distinct title for a configured activity, never an identity or membership.
CREATE TABLE IF NOT EXISTS ticket_policy (
  offer_id CHAR(36) PRIMARY KEY,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  venue_fr VARCHAR(160) NOT NULL,
  venue_ar VARCHAR(160) NOT NULL,
  formula_fr VARCHAR(120) NOT NULL,
  formula_ar VARCHAR(120) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  FOREIGN KEY (offer_id) REFERENCES activity_offer(id),
  FOREIGN KEY (account_id) REFERENCES account(id),
  CHECK (ends_on>=starts_on)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity_ticket (
  id CHAR(36) PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  revoked_at DATETIME(3),
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  active_application VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN revoked_at IS NULL THEN RTRIM(application_id) ELSE NULL END) STORED UNIQUE,
  FOREIGN KEY (application_id) REFERENCES registration_application(id),
  FOREIGN KEY (account_id) REFERENCES account(id)
) ENGINE=InnoDB;
