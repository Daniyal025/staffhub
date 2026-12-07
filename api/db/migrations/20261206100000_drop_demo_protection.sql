-- migrate:up
ALTER TABLE users DROP COLUMN is_demo_protected;

-- migrate:down
ALTER TABLE users ADD COLUMN is_demo_protected boolean NOT NULL DEFAULT false;
