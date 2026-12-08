-- migrate:up
-- Sign-up mails the new owner a verify_email token; it shares the table with invite and reset tokens.
ALTER TABLE password_tokens DROP CONSTRAINT password_tokens_purpose_check;
ALTER TABLE password_tokens
  ADD CONSTRAINT password_tokens_purpose_check
  CHECK (purpose IN ('invite', 'reset', 'verify_email'));

-- migrate:down
-- The narrower check cannot hold verify_email rows, so they go first.
DELETE FROM password_tokens WHERE purpose = 'verify_email';
ALTER TABLE password_tokens DROP CONSTRAINT password_tokens_purpose_check;
ALTER TABLE password_tokens
  ADD CONSTRAINT password_tokens_purpose_check
  CHECK (purpose IN ('invite', 'reset'));
