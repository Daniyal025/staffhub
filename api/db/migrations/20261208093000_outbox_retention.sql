-- migrate:up

-- The clean-up job deletes finished mail 30 days after it was queued. The outbox is a platform
-- table, not a tenant table, so this widens no tenant privilege.
GRANT DELETE ON email_outbox TO staffhub_platform;

-- migrate:down
REVOKE DELETE ON email_outbox FROM staffhub_platform;
