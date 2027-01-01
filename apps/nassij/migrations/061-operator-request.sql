-- An act reserved to the server operator, proposed from the browser: it takes effect only once the person designated
-- to check it has countersigned.
CREATE TABLE IF NOT EXISTS operator_request (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organisation_id CHAR(36) NOT NULL,
  kind ENUM('framework','mandate','takeover') NOT NULL,
  command JSON NOT NULL,
  evidence VARCHAR(120) NOT NULL,
  verifier_person CHAR(36) NOT NULL,
  state ENUM('proposed','applying','applied','rejected') NOT NULL DEFAULT 'proposed',
  proposed_account CHAR(36) NOT NULL,
  proposed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_account CHAR(36) NULL,
  decided_at DATETIME(3) NULL,
  CONSTRAINT operator_request_organisation FOREIGN KEY(organisation_id) REFERENCES organisation(id),
  CONSTRAINT operator_request_verifier FOREIGN KEY(verifier_person) REFERENCES identity_person(id),
  CONSTRAINT operator_request_proposer FOREIGN KEY(proposed_account) REFERENCES account(id),
  CONSTRAINT operator_request_decider FOREIGN KEY(decided_account) REFERENCES account(id)
) ENGINE=InnoDB;
