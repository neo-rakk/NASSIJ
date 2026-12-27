-- Périmètre d'un bureau de section (D-085) : le bureau est rattaché à la section qu'il suit.
ALTER TABLE governance_organ ADD COLUMN IF NOT EXISTS section_id CHAR(36) NULL;
ALTER TABLE governance_organ ADD CONSTRAINT organ_section FOREIGN KEY IF NOT EXISTS (section_id) REFERENCES activity_section(id);
