-- A small copy of each picture of the site library, for lists and phones. Additive only.
ALTER TABLE site_media ADD COLUMN IF NOT EXISTS thumbnail MEDIUMBLOB NULL;
