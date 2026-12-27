ALTER TABLE activity_offer
  ADD COLUMN IF NOT EXISTS audience_kind ENUM('external','invited','section','group','category') NULL,
  ADD COLUMN IF NOT EXISTS audience_value VARCHAR(160) NULL,
  ADD CONSTRAINT IF NOT EXISTS offer_audience_value CHECK (
    (audience_kind IS NULL AND audience_value IS NULL) OR
    (audience_kind IS NOT NULL AND (
      (audience_kind='external' AND audience_value IS NULL) OR
      (audience_kind IN ('invited','section','group','category') AND audience_value IS NOT NULL)
    ))
  );

ALTER TABLE registration_application ADD COLUMN IF NOT EXISTS member_at_acceptance BOOLEAN NULL;
ALTER TABLE finance_tariff
  ADD COLUMN IF NOT EXISTS participant_rate ENUM('standard','member','external') NOT NULL DEFAULT 'standard',
  ADD CONSTRAINT IF NOT EXISTS tariff_participant_offer CHECK (participant_rate='standard' OR offer_id IS NOT NULL);
