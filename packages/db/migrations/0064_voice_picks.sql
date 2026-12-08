-- =============================================================================
-- 0064_voice_picks.sql — the voices each person starred on Lead Specialist's
-- Voice picker page, so an admin can see who picked which.
--
-- outreach_voice_picks   One row per (person, starred voice); at most three per
--                        person (enforced by outreach-api). Removed with the user.
--   voice_id             The voice's id on the Voice picker page (a short slug
--                        such as 'hope-2'); the list of voices lives in the web
--                        app, so there is no table to reference.
--   position             The order the person starred them in, 0 first.
-- =============================================================================

-- The FK locks users: fail fast rather than queue behind a conflicting lock.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "outreach_voice_picks" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "voice_id" text NOT NULL,
  "position" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "outreach_voice_picks_pk" PRIMARY KEY ("user_id", "voice_id")
);
