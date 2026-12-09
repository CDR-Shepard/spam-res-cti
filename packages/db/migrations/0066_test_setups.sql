-- =============================================================================
-- 0066_test_setups.sql — saved setups for the Test calls page. A setup is a
-- prompt and a voice a person keeps under a name. The setup row is the working
-- copy (the draft); each "Save version" keeps a numbered copy that can be put
-- back later. A test call remembers which setup and version it ran on.
--
-- outreach_test_setups           One row per saved setup, private to its owner.
--   voice_id                     The Voice picker slug; NULL = the live voice.
--   prompt                       The working copy, saved as the person types.
--   version                      The newest saved version's number.
--   archived_at                  Set when the person deletes the setup.
--
-- outreach_test_setup_versions   The numbered copies, 1 upwards.
--
-- outreach_test_calls.setup_id / setup_version
--                                The setup a call ran on. setup_version is NULL
--                                when it ran on unsaved changes (a draft).
--
-- outreach_test_calls.rating     The caller's quick verdict on the call:
--                                good, meh or bad; NULL = not rated.
-- =============================================================================

-- The FKs lock users, organizations and outreach_test_calls: fail fast rather than queue behind a conflicting lock.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "outreach_test_setups" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "voice_id" text,
  "prompt" text NOT NULL DEFAULT '',
  "version" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "archived_at" timestamptz
);

CREATE INDEX IF NOT EXISTS "outreach_test_setups_user_updated_idx" ON "outreach_test_setups" ("user_id", "updated_at" DESC);

CREATE TABLE IF NOT EXISTS "outreach_test_setup_versions" (
  "setup_id" uuid NOT NULL REFERENCES "outreach_test_setups"("id") ON DELETE CASCADE,
  "number" integer NOT NULL,
  "voice_id" text,
  "prompt" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "outreach_test_setup_versions_pk" PRIMARY KEY ("setup_id", "number")
);

ALTER TABLE "outreach_test_calls" ADD COLUMN IF NOT EXISTS "setup_id" uuid REFERENCES "outreach_test_setups"("id") ON DELETE SET NULL;
ALTER TABLE "outreach_test_calls" ADD COLUMN IF NOT EXISTS "setup_version" integer;
ALTER TABLE "outreach_test_calls" ADD COLUMN IF NOT EXISTS "rating" text;
ALTER TABLE "outreach_test_calls" DROP CONSTRAINT IF EXISTS "outreach_test_calls_rating_check";
ALTER TABLE "outreach_test_calls" ADD CONSTRAINT "outreach_test_calls_rating_check" CHECK ("rating" IS NULL OR "rating" IN ('good', 'meh', 'bad'));
