-- migrate:up
-- At most one owner per organisation. A transfer demotes the old owner before promoting the new one.
CREATE UNIQUE INDEX users_one_owner_idx ON users (org_id) WHERE role = 'owner';

-- migrate:down
DROP INDEX users_one_owner_idx;
