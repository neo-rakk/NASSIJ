-- A documentary review permits a claim to be assessed when a denomination is unavailable or ambiguous.
ALTER TABLE customer
  ADD COLUMN IF NOT EXISTS registration_reviewed_at DATETIME(3) NULL,
  ADD COLUMN IF NOT EXISTS registration_revision INT UNSIGNED NOT NULL DEFAULT 0;
