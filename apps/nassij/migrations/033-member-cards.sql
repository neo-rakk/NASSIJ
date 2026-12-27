CREATE TABLE IF NOT EXISTS member_card (
  id CHAR(36) PRIMARY KEY,
  person_id CHAR(36) NOT NULL,
  membership_id CHAR(36) NOT NULL,
  issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_on DATE NOT NULL,
  state ENUM('issued','replaced','lost','revoked') NOT NULL DEFAULT 'issued',
  ended_at DATETIME(3) NULL,
  active_person VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN state='issued' THEN RTRIM(person_id) ELSE NULL END) STORED UNIQUE,
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (membership_id) REFERENCES identity_membership(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS member_card_photo (
  person_id CHAR(36) PRIMARY KEY,
  approved MEDIUMBLOB NULL,
  pending MEDIUMBLOB NULL,
  version_id CHAR(36) NULL,
  decision ENUM('pending','approved','rejected','resubmit','removed') NOT NULL,
  reason VARCHAR(300) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
