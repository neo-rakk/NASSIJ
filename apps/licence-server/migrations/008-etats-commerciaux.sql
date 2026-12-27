-- Organisation identity, suspension, editor decisions after a revocation, paid renewal (D-110 to D-114).
ALTER TABLE customer ADD COLUMN IF NOT EXISTS registration_number VARCHAR(60) NULL;
ALTER TABLE title
  ADD COLUMN IF NOT EXISTS suspended_at DATETIME(3) NULL,
  ADD COLUMN IF NOT EXISTS suspension_reason VARCHAR(300) NULL,
  ADD COLUMN IF NOT EXISTS reissue_allowed_at DATETIME(3) NULL;
ALTER TABLE purchase_order ADD COLUMN IF NOT EXISTS renews_title_id CHAR(36) NULL;
