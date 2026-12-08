-- =============================================================================
-- 0065_test_calls.sql — Lead Specialist's Test calls page: a person picks a
-- voice, edits the prompt and talks to the inbound agent (Retell) in the
-- browser. Each call is kept with its prompt, recording, transcript and notes.
--
-- outreach_test_calls    One row per test call.
--   voice_id             The Voice picker slug (e.g. 'hope-2'); NULL = the
--                        agent's own live voice.
--   prompt               The exact prompt the call ran on.
--   retell_call_id       Retell's call id, set once the call is created there.
--   status               created → started → ended | failed.
--   transcript           [{ "role": "agent" | "user", "content": "…" }, …]
--   recording_url        Retell's link to the audio.
--   notes                The caller's own notes on the call.
--
-- outreach_retell_llms   A prompt saved to Retell (Retell cannot swap the
--                        prompt per call), so the same prompt is saved once.
--
-- outreach_retell_voices A Voice picker voice imported into Retell.
-- =============================================================================

-- The FKs lock users and organizations: fail fast rather than queue behind a conflicting lock.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "outreach_test_calls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "voice_id" text,
  "prompt" text NOT NULL,
  "retell_call_id" text,
  "status" text NOT NULL DEFAULT 'created',
  "duration_ms" integer,
  "transcript" jsonb,
  "recording_url" text,
  "end_reason" text,
  "notes" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "ended_at" timestamptz,
  CONSTRAINT "outreach_test_calls_status_check" CHECK ("status" IN ('created', 'started', 'ended', 'failed'))
);

CREATE INDEX IF NOT EXISTS "outreach_test_calls_org_created_idx" ON "outreach_test_calls" ("org_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "outreach_test_calls_user_created_idx" ON "outreach_test_calls" ("user_id", "created_at" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "outreach_test_calls_retell_call_idx" ON "outreach_test_calls" ("retell_call_id") WHERE "retell_call_id" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "outreach_retell_llms" (
  "base_llm_id" text NOT NULL,
  "prompt_hash" text NOT NULL,
  "llm_id" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "outreach_retell_llms_pk" PRIMARY KEY ("base_llm_id", "prompt_hash")
);

CREATE TABLE IF NOT EXISTS "outreach_retell_voices" (
  "voice_id" text PRIMARY KEY,
  "retell_voice_id" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
