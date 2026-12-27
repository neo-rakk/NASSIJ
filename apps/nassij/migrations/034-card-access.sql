CREATE TABLE IF NOT EXISTS card_event_admission (
  offer_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  card_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  entered_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (offer_id, person_id),
  FOREIGN KEY (offer_id) REFERENCES activity_offer(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (card_id) REFERENCES member_card(id),
  FOREIGN KEY (account_id) REFERENCES account(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS card_meeting_arrival (
  meeting_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  arrived_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (meeting_id, person_id),
  FOREIGN KEY (meeting_id) REFERENCES governance_meeting(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (account_id) REFERENCES account(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS card_access_point (
  id CHAR(36) PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  label VARCHAR(120) NOT NULL,
  zone VARCHAR(120) NOT NULL,
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  person_id CHAR(36) NULL,
  group_id CHAR(36) NULL,
  offer_id CHAR(36) NULL,
  disabled_at DATETIME(3) NULL,
  FOREIGN KEY (organisation_id) REFERENCES organisation(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (group_id) REFERENCES activity_group(id),
  FOREIGN KEY (offer_id) REFERENCES activity_offer(id),
  CHECK (starts_at < ends_at),
  CHECK ((person_id IS NOT NULL)+(group_id IS NOT NULL)+(offer_id IS NOT NULL)<=1)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS card_access_terminal (
  id CHAR(36) PRIMARY KEY,
  point_id CHAR(36) NOT NULL,
  label VARCHAR(120) NOT NULL,
  token_digest BINARY(32) NOT NULL UNIQUE,
  revoked_at DATETIME(3) NULL,
  FOREIGN KEY (point_id) REFERENCES card_access_point(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS card_access_decision (
  id CHAR(36) PRIMARY KEY,
  point_id CHAR(36) NOT NULL,
  terminal_id CHAR(36) NULL,
  account_id CHAR(36) NULL,
  request_id CHAR(36) NOT NULL,
  input_digest BINARY(32) NULL,
  person_id CHAR(36) NULL,
  allowed BOOLEAN NOT NULL,
  reason VARCHAR(120) NOT NULL,
  manual_reference VARCHAR(120) NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (terminal_id,request_id),
  INDEX (point_id,occurred_at),
  FOREIGN KEY (point_id) REFERENCES card_access_point(id),
  FOREIGN KEY (terminal_id) REFERENCES card_access_terminal(id),
  FOREIGN KEY (account_id) REFERENCES account(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id)
) ENGINE=InnoDB;
