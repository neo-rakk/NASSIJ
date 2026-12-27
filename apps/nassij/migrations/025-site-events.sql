-- WEB-PUBLIC-001: a publication may announce an event with its date and place. Additive only.
ALTER TABLE site_post
  ADD COLUMN IF NOT EXISTS event_starts_at DATETIME(3),
  ADD COLUMN IF NOT EXISTS event_ends_at DATETIME(3),
  ADD COLUMN IF NOT EXISTS place_fr VARCHAR(160),
  ADD COLUMN IF NOT EXISTS place_ar VARCHAR(160),
  ADD INDEX IF NOT EXISTS site_post_events (organisation_id, state, event_starts_at);
