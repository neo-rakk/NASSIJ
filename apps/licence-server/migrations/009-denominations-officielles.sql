-- Official names as declared by the organisation. Earlier accounts have no declaration in either language.
ALTER TABLE customer
  ADD COLUMN IF NOT EXISTS official_name_fr VARCHAR(200) NULL,
  ADD COLUMN IF NOT EXISTS official_name_ar VARCHAR(200) NULL;
