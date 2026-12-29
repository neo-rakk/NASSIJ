-- Public possession proof is checked but its secret is never stored in a claim.
CREATE TABLE IF NOT EXISTS registration_claim (
  id CHAR(36) NOT NULL PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  requester_account_id CHAR(36) NOT NULL,
  requester_person_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  state ENUM('pending','approved','rejected','superseded') NOT NULL DEFAULT 'pending',
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_at DATETIME(3),
  decided_by CHAR(36),
  reference VARCHAR(120),
  pending_person VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN state='pending' THEN RTRIM(person_id) ELSE NULL END) STORED,
  UNIQUE (application_id,requester_account_id,requester_person_id,pending_person),
  FOREIGN KEY (application_id) REFERENCES registration_application(id),
  FOREIGN KEY (requester_account_id) REFERENCES account(id),
  FOREIGN KEY (requester_person_id) REFERENCES identity_person(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (decided_by) REFERENCES account(id)
) ENGINE=InnoDB;
