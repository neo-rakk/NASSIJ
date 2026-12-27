ALTER TABLE activity_offer ADD COLUMN IF NOT EXISTS renewal BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE registration_application ADD COLUMN IF NOT EXISTS renewal_membership_id CHAR(36) NULL,
  ADD CONSTRAINT IF NOT EXISTS registration_renewal_membership FOREIGN KEY (renewal_membership_id) REFERENCES identity_membership(id);
