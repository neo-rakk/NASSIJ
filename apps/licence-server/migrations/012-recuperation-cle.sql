-- Older titles retain their existing digest until the holder explicitly replaces an unrecoverable key.
ALTER TABLE title ADD COLUMN IF NOT EXISTS key_sealed VARBINARY(96) NULL;
