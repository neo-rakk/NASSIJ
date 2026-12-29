-- A pending invitation is reusable only inside the exact recorded participant dossier.
-- Older invitations have no reliable dossier provenance; no inference/backfill.
ALTER TABLE identity_credential ADD COLUMN IF NOT EXISTS participant_application_id CHAR(36);
