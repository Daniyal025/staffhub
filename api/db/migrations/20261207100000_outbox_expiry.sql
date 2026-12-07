-- migrate:up

-- Mail that carries a link (invite, reset, verify_email) records when that link dies. A row still
-- queued at that moment, for example held past midnight by a daily cap, is marked expired and never
-- sent. Null means the mail has no link that expires, as with the find-my-workspace list.
ALTER TABLE email_outbox ADD COLUMN expires_at timestamptz;

ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_status_check;
ALTER TABLE email_outbox
  ADD CONSTRAINT email_outbox_status_check
  CHECK (status IN ('pending', 'sent', 'failed', 'suppressed', 'expired'));

-- migrate:down
-- The narrower check cannot hold expired rows. They were never sent and their links are dead, so
-- they go first.
DELETE FROM email_outbox WHERE status = 'expired';
ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_status_check;
ALTER TABLE email_outbox
  ADD CONSTRAINT email_outbox_status_check
  CHECK (status IN ('pending', 'sent', 'failed', 'suppressed'));
ALTER TABLE email_outbox DROP COLUMN expires_at;
