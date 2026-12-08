-- migrate:up
-- Files of purged workspaces still to be deleted. A purge commits the queue row and the workspace
-- delete together, then deletes the files; a failure leaves the row for the next pass. So a rollback
-- can never leave a live workspace without its files.
CREATE TABLE storage_purge_queue (
  prefix        text PRIMARY KEY CHECK (prefix ~ '^orgs/[0-9a-f-]{36}/$'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  attempts      int NOT NULL DEFAULT 0,
  last_error_at timestamptz
);

ALTER TABLE storage_purge_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_purge_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_access ON storage_purge_queue TO staffhub_platform USING (true) WITH CHECK (true);
REVOKE ALL ON storage_purge_queue FROM staffhub_app, staffhub_platform;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage_purge_queue TO staffhub_platform;

-- migrate:down
DROP TABLE storage_purge_queue;
