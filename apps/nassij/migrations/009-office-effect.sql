-- A mandate recorded ahead of its date opens nothing until it is re-examined when it takes effect.
ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS effect_pending BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS effect_permissions JSON NULL;
ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS effect_checked_at DATETIME(3) NULL;
