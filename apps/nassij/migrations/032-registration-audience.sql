ALTER TABLE activity_offer
  ADD COLUMN audience_kind ENUM('external','invited','section','group','category') NULL,
  ADD COLUMN audience_value VARCHAR(160) NULL,
  ADD CONSTRAINT offer_audience_value CHECK (
    (audience_kind IS NULL AND audience_value IS NULL) OR
    (audience_kind='external' AND audience_value IS NULL) OR
    (audience_kind IN ('invited','section','group','category') AND audience_value IS NOT NULL)
  );

ALTER TABLE registration_application ADD COLUMN member_at_acceptance BOOLEAN NULL;
ALTER TABLE finance_tariff
  ADD COLUMN participant_rate ENUM('standard','member','external') NOT NULL DEFAULT 'standard',
  ADD CONSTRAINT tariff_participant_offer CHECK (participant_rate='standard' OR offer_id IS NOT NULL);
