-- =============================================================================
-- 0063_password_logins.sql — email and password sign-in for Lead Specialist
-- (outreach-web), for people who do not sign in with Salesforce.
--
-- outreach_password_logins   One row per user who may sign in with a password.
--                            A user without a row can only use Salesforce (or
--                            WorkOS). Removed with the user (CASCADE).
--   password_hash            `scrypt$N$r$p$<salt>$<hash>` (base64url parts); the
--                            password itself is never stored.
--   must_change              true while the password is one an admin handed out:
--                            sign-in answers "choose a new password" and issues
--                            no session until the person has set their own.
--   starter_expires_at       When a handed-out password stops working (NULL once the
--                            person has set their own): an unused starter must not
--                            stay valid forever.
--   failed_attempts          Wrong passwords in a row; reset on a correct one.
--   locked_until             Set once failed_attempts reaches the limit: sign-in
--                            is refused until then, right password or not.
--   created_by               The admin who handed out the login (audit); SET NULL
--                            when that admin is removed.
-- =============================================================================

-- The FKs lock users: fail fast rather than queue behind a conflicting lock.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "outreach_password_logins" (
  "user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "password_hash" text NOT NULL,
  "must_change" boolean NOT NULL DEFAULT true,
  "starter_expires_at" timestamptz,
  "failed_attempts" integer NOT NULL DEFAULT 0,
  "locked_until" timestamptz,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- The users FK: removing an admin finds the logins they handed out by this.
CREATE INDEX IF NOT EXISTS "outreach_password_logins_created_by_idx" ON "outreach_password_logins" ("created_by") WHERE "created_by" IS NOT NULL;
