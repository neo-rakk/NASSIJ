-- Explicit, immutable link between a timetable session and its registration campaign.
CREATE TABLE IF NOT EXISTS activity_session_offer (
  session_id CHAR(36) NOT NULL PRIMARY KEY,
  offer_id CHAR(36) NOT NULL,
  reference VARCHAR(120) NOT NULL,
  account_id CHAR(36) NOT NULL,
  linked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (session_id) REFERENCES activity_session(id),
  FOREIGN KEY (offer_id) REFERENCES activity_offer(id),
  FOREIGN KEY (account_id) REFERENCES account(id)
) ENGINE=InnoDB;
