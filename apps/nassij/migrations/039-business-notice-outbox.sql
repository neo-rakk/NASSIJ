-- Preserve the existing editorial and notification records. Business producers share their durable outbox.
ALTER TABLE communication_message MODIFY audience ENUM('members','section','group','business') NOT NULL,
  ADD COLUMN IF NOT EXISTS business_kind VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS business_source CHAR(36) NULL,
  ADD COLUMN IF NOT EXISTS business_occurrence VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NULL;
CREATE UNIQUE INDEX IF NOT EXISTS communication_business_occurrence
  ON communication_message (organisation_id,business_kind,business_source,business_occurrence);

-- Existing sent means accepted by the local mail command, not confirmed delivery to the person.
ALTER TABLE communication_delivery MODIFY mail_state ENUM('none','queued','sent','failed','uncertain') NOT NULL;
