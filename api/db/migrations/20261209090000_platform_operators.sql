-- migrate:up
-- The deployment's operators: outside every organisation, reachable only by the platform role.
-- The TOTP secret is stored as base32: it is a second factor behind an argon2 password.
CREATE TABLE platform_operators (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          citext NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  totp_secret    text NOT NULL CHECK (totp_secret ~ '^[A-Z2-7]+$'),
  -- The last 30-second step used to sign in; a step is never accepted twice.
  totp_last_step bigint,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_login_at  timestamptz
);

ALTER TABLE platform_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_operators FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_access ON platform_operators TO staffhub_platform USING (true) WITH CHECK (true);
REVOKE ALL ON platform_operators FROM staffhub_app, staffhub_platform;
GRANT SELECT, INSERT, UPDATE ON platform_operators TO staffhub_platform;

ALTER TABLE platform_audit_log
  ADD CONSTRAINT platform_audit_log_operator_id_fkey
  FOREIGN KEY (operator_id) REFERENCES platform_operators (id);

-- migrate:down
ALTER TABLE platform_audit_log DROP CONSTRAINT platform_audit_log_operator_id_fkey;
DROP TABLE platform_operators;
