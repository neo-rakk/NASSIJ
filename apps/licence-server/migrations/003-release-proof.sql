-- A release frees the title at once only when the old installation proved it stopped, or by a journalled exception.
ALTER TABLE activation ADD COLUMN IF NOT EXISTS release_confirmed_at DATETIME(3);
