-- One reconciled debt opens one membership; a debt may carry an authorised minimum due before confirmation.
ALTER TABLE identity_membership
  ADD COLUMN IF NOT EXISTS receivable_id CHAR(36),
  ADD UNIQUE KEY IF NOT EXISTS membership_receivable (receivable_id);
ALTER TABLE finance_receivable ADD COLUMN IF NOT EXISTS required_now BIGINT UNSIGNED;
ALTER TABLE finance_followup MODIFY COLUMN kind ENUM('reminder','reschedule','credit','terms') NOT NULL;
