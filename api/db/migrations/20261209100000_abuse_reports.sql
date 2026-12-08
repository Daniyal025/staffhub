-- migrate:up
-- Reports about a workspace from anyone, kept outside every organisation. No reporter IP is stored.
-- A purged workspace leaves its reports behind with org_id null; workspace_slug keeps what was typed.
CREATE TABLE abuse_reports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid REFERENCES organizations (id) ON DELETE SET NULL,
  workspace_slug  text CHECK (length(workspace_slug) <= 64),
  reporter_email  citext,
  category        text NOT NULL
                    CHECK (category IN ('spam', 'phishing', 'harassment', 'illegal_content', 'other')),
  details         text NOT NULL CHECK (length(details) BETWEEN 1 AND 2000),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolution_note text CHECK (length(resolution_note) <= 1000),
  resolved_by     uuid REFERENCES platform_operators (id),
  resolved_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'open') = (resolved_at IS NULL))
);
CREATE INDEX abuse_reports_status_created_idx ON abuse_reports (status, created_at);
CREATE INDEX abuse_reports_org_idx ON abuse_reports (org_id);

ALTER TABLE abuse_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE abuse_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_access ON abuse_reports TO staffhub_platform USING (true) WITH CHECK (true);
REVOKE ALL ON abuse_reports FROM staffhub_app, staffhub_platform;
GRANT SELECT, INSERT, UPDATE ON abuse_reports TO staffhub_platform;

-- migrate:down
DROP TABLE abuse_reports;
