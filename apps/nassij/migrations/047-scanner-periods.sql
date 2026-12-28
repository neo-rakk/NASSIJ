-- D-132: optional UTC validity windows; existing accounts and scopes stay valid.
ALTER TABLE scanner_account ADD COLUMN IF NOT EXISTS valid_from DATETIME(3) NULL;
ALTER TABLE scanner_account ADD COLUMN IF NOT EXISTS valid_until DATETIME(3) NULL;
ALTER TABLE scanner_scope ADD COLUMN IF NOT EXISTS valid_from DATETIME(3) NULL;
ALTER TABLE scanner_scope ADD COLUMN IF NOT EXISTS valid_until DATETIME(3) NULL;
