-- migrate:up

-- A member who deletes their own account keeps their row, anonymised, so the organisation's records
-- still point at it. deleted_at marks it, and admins may no longer edit or reactivate it.
ALTER TABLE users ADD COLUMN deleted_at timestamptz;

-- When the owner of an idle workspace was warned that it will be deleted. Cleared again once someone
-- signs in after the warning.
ALTER TABLE organizations ADD COLUMN inactivity_warned_at timestamptz;

ALTER TABLE refresh_tokens DROP CONSTRAINT refresh_tokens_revoked_reason_check;
ALTER TABLE refresh_tokens
  ADD CONSTRAINT refresh_tokens_revoked_reason_check
  CHECK (revoked_reason IN ('rotated', 'logout', 'logout_all', 'reuse_detected', 'deactivated',
                            'password_changed', 'account_deleted'));

ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check;
ALTER TABLE email_outbox
  ADD CONSTRAINT email_outbox_kind_check
  CHECK (kind IN ('verify_email', 'invite', 'reset', 'workspace_list', 'inactivity_warning'));

-- A workspace's id and name are permanent (spec §13). Stored file keys, tokens and links embed them,
-- so no role may change them, the platform role included.
CREATE FUNCTION organizations_immutable_keys() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.slug <> OLD.slug THEN
    RAISE EXCEPTION 'organization id and slug are permanent' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER organizations_immutable_keys BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION organizations_immutable_keys();

-- The dispatcher counts today's sent mail; retention deletes finished rows by age; sign-up looks up
-- owners by email; the invite cap counts tokens per workspace and day.
CREATE INDEX email_outbox_sent_at_idx ON email_outbox (sent_at) WHERE status = 'sent';
CREATE INDEX email_outbox_done_created_idx ON email_outbox (created_at) WHERE status <> 'pending';
CREATE INDEX users_owner_email_idx ON users (email) WHERE role = 'owner';
CREATE INDEX password_tokens_org_purpose_created_idx
  ON password_tokens (org_id, purpose, created_at);

-- What operators and the clean-up jobs did. It outlives the workspaces it names, so target_id has no
-- foreign key. Append-only: the platform role may read and add rows, never change or remove them.
CREATE TABLE platform_audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid,
  action      text NOT NULL CHECK (length(action) BETWEEN 1 AND 64),
  target_type text,
  target_id   uuid,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip          inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_audit_log_created_idx ON platform_audit_log (created_at DESC);

ALTER TABLE platform_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_access ON platform_audit_log TO staffhub_platform USING (true) WITH CHECK (true);
REVOKE ALL ON platform_audit_log FROM staffhub_app, staffhub_platform;
GRANT SELECT, INSERT ON platform_audit_log TO staffhub_platform;

-- migrate:down
DROP TABLE platform_audit_log;

DROP INDEX password_tokens_org_purpose_created_idx;
DROP INDEX users_owner_email_idx;
DROP INDEX email_outbox_done_created_idx;
DROP INDEX email_outbox_sent_at_idx;

DROP TRIGGER organizations_immutable_keys ON organizations;
DROP FUNCTION organizations_immutable_keys();

-- The narrower checks cannot hold the new values. Those rows go first.
DELETE FROM email_outbox WHERE kind = 'inactivity_warning';
ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check;
ALTER TABLE email_outbox
  ADD CONSTRAINT email_outbox_kind_check
  CHECK (kind IN ('verify_email', 'invite', 'reset', 'workspace_list'));

UPDATE refresh_tokens SET revoked_reason = 'deactivated' WHERE revoked_reason = 'account_deleted';
ALTER TABLE refresh_tokens DROP CONSTRAINT refresh_tokens_revoked_reason_check;
ALTER TABLE refresh_tokens
  ADD CONSTRAINT refresh_tokens_revoked_reason_check
  CHECK (revoked_reason IN ('rotated', 'logout', 'logout_all', 'reuse_detected', 'deactivated',
                            'password_changed'));

ALTER TABLE organizations DROP COLUMN inactivity_warned_at;
ALTER TABLE users DROP COLUMN deleted_at;
