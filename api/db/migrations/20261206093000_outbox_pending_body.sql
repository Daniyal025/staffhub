-- migrate:up

-- A row waiting to be sent always has something to send. The body is cleared only once the row
-- leaves pending (sent, failed or suppressed).
ALTER TABLE email_outbox
  ADD CONSTRAINT email_outbox_pending_body_check CHECK (status <> 'pending' OR body IS NOT NULL);

-- migrate:down
ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_pending_body_check;
