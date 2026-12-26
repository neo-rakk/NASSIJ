-- D-OFFRE / D-ACTIVATION — the instance remembers that it released its domain, and the latest time it has seen.
ALTER TABLE installation ADD COLUMN IF NOT EXISTS released_at DATETIME(3) NULL;
ALTER TABLE installation ADD COLUMN IF NOT EXISTS seen_at DATETIME(3) NULL;
ALTER TABLE licence_history MODIFY COLUMN action ENUM('activated','renewed','transferred-in','released') NOT NULL;
