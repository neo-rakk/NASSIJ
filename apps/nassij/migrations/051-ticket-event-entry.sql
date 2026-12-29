-- One gate per person and configured event; tickets and cards share the same slot.
ALTER TABLE ticket_policy ADD COLUMN IF NOT EXISTS entry_mode ENUM('once','daily') NOT NULL DEFAULT 'once';
ALTER TABLE ticket_policy ADD COLUMN IF NOT EXISTS cancelled_at DATETIME(3);
CREATE TABLE IF NOT EXISTS ticket_event_entry (
  offer_id CHAR(36) NOT NULL,
  person_id CHAR(36) NOT NULL,
  slot_key VARCHAR(10) NOT NULL,
  ticket_id CHAR(36),
  card_id CHAR(36),
  account_id CHAR(36) NOT NULL,
  entered_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (offer_id,person_id,slot_key),
  FOREIGN KEY (offer_id) REFERENCES activity_offer(id),
  FOREIGN KEY (person_id) REFERENCES identity_person(id),
  FOREIGN KEY (ticket_id) REFERENCES activity_ticket(id),
  FOREIGN KEY (card_id) REFERENCES member_card(id),
  FOREIGN KEY (account_id) REFERENCES account(id),
  CHECK ((ticket_id IS NOT NULL)+(card_id IS NOT NULL)=1)
) ENGINE=InnoDB;
