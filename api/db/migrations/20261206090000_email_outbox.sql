-- migrate:up

-- Every outbound message is queued here inside the transaction that caused it, and the dispatcher
-- (platform role) sends it later. org_id is null only for mail that belongs to no organisation,
-- such as the find-my-workspace list. body is cleared once the row is sent or failed.
CREATE TABLE email_outbox (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('verify_email', 'invite', 'reset', 'workspace_list')),
  to_address  citext NOT NULL,
  subject     text NOT NULL,
  body        text,
  status      text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'sent', 'failed', 'suppressed')),
  attempts    int NOT NULL DEFAULT 0,
  send_after  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL,
  sent_at     timestamptz,
  last_error  text
);
-- The dispatcher's queue, the daily cap counts, and the per-address cooldowns.
CREATE INDEX email_outbox_due_idx ON email_outbox (send_after) WHERE status = 'pending';
CREATE INDEX email_outbox_org_id_sent_at_idx ON email_outbox (org_id, sent_at);
CREATE INDEX email_outbox_to_address_kind_created_at_idx
  ON email_outbox (to_address, kind, created_at);

-- The app role may only queue mail for the organisation it is serving. It cannot read the queue
-- back, so one organisation never sees another's mail, nor its own once queued.
ALTER TABLE email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_enqueue ON email_outbox FOR INSERT TO staffhub_app
  WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON email_outbox TO staffhub_platform USING (true) WITH CHECK (true);

GRANT INSERT ON email_outbox TO staffhub_app;
GRANT SELECT, INSERT, UPDATE ON email_outbox TO staffhub_platform;

-- Queues a find-my-workspace list, which belongs to no organisation, at most once per address per
-- 5 minutes. Returns false when an earlier list is still inside that window. The advisory lock
-- serialises two requests for the same address, so both cannot pass the check.
CREATE FUNCTION app_enqueue_workspace_list(p_to citext, p_subject text, p_body text, p_now timestamptz)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('workspace_list:' || lower(p_to::text), 0));
  IF EXISTS (
    SELECT 1 FROM email_outbox
     WHERE to_address = p_to AND kind = 'workspace_list'
       AND created_at > p_now - interval '5 minutes'
  ) THEN
    RETURN false;
  END IF;
  INSERT INTO email_outbox (org_id, kind, to_address, subject, body, send_after, created_at)
  VALUES (NULL, 'workspace_list', p_to, p_subject, p_body, p_now, p_now);
  RETURN true;
END
$$;
-- Changing the owner needs the new owner to hold CREATE on the schema (public has none since PG15).
-- Grant it only for the duration of the ALTER. The migration role must also be a member of
-- staffhub_platform, which db-roles.ts arranges.
GRANT CREATE ON SCHEMA public TO staffhub_platform;
ALTER FUNCTION app_enqueue_workspace_list(citext, text, text, timestamptz) OWNER TO staffhub_platform;
REVOKE CREATE ON SCHEMA public FROM staffhub_platform;
REVOKE ALL ON FUNCTION app_enqueue_workspace_list(citext, text, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_enqueue_workspace_list(citext, text, text, timestamptz) TO staffhub_app;

-- migrate:down
DROP FUNCTION app_enqueue_workspace_list(citext, text, text, timestamptz);
DROP TABLE email_outbox;
