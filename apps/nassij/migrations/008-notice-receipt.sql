-- A receipt proof may be completed after the sending proof, which is never overwritten.
ALTER TABLE governance_elector ADD COLUMN IF NOT EXISTS notice_received_channel ENUM('hand','post','email','posting','other') NULL;
ALTER TABLE governance_elector ADD COLUMN IF NOT EXISTS notice_received_ref VARCHAR(120) NULL;
ALTER TABLE governance_elector ADD COLUMN IF NOT EXISTS notice_received_recorded_at DATETIME(3) NULL;
