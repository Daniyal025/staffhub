-- migrate:up
-- On its own: a new enum value cannot be used in the transaction that adds it.
ALTER TYPE user_role ADD VALUE 'owner';

-- migrate:down
-- Postgres cannot drop an enum value, so the type is rebuilt. Owners become admins. FORCE ROW
-- LEVEL SECURITY would hide every row from the migration role, so it is lifted for the update.
ALTER TABLE users NO FORCE ROW LEVEL SECURITY;
UPDATE users SET role = 'admin' WHERE role = 'owner';
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TYPE user_role RENAME TO user_role_old;
CREATE TYPE user_role AS ENUM ('employee', 'admin');
ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
ALTER TABLE users ALTER COLUMN role TYPE user_role USING role::text::user_role;
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'employee';
DROP TYPE user_role_old;
