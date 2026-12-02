-- migrate:up
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TYPE user_role AS ENUM ('employee', 'admin');

CREATE TABLE departments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  slug         text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description  text NOT NULL DEFAULT '',
  head_user_id uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             citext NOT NULL UNIQUE CHECK (email = trim(email) AND position('@' IN email) > 1),
  password_hash     text NOT NULL,
  full_name         text NOT NULL CHECK (length(trim(full_name)) > 0),
  job_title         text NOT NULL DEFAULT '',
  phone             text,
  extension         text,
  location          text,
  avatar_key        text,
  department_id     uuid REFERENCES departments (id) ON DELETE SET NULL,
  manager_id        uuid REFERENCES users (id) ON DELETE SET NULL,
  role              user_role NOT NULL DEFAULT 'employee',
  is_active         boolean NOT NULL DEFAULT true,
  is_demo_protected boolean NOT NULL DEFAULT false,
  hired_on          date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (manager_id IS NULL OR manager_id <> id)
);
CREATE INDEX users_department_id_idx ON users (department_id);
CREATE INDEX users_manager_id_idx ON users (manager_id);

ALTER TABLE departments
  ADD CONSTRAINT departments_head_user_id_fkey
  FOREIGN KEY (head_user_id) REFERENCES users (id) ON DELETE SET NULL;

CREATE TABLE refresh_tokens (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  family_id      uuid NOT NULL,
  token_hash     text NOT NULL UNIQUE,
  expires_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  revoked_reason text CHECK (revoked_reason IN
    ('rotated', 'logout', 'logout_all', 'reuse_detected', 'deactivated', 'password_changed')),
  replaced_by    uuid REFERENCES refresh_tokens (id) ON DELETE SET NULL,
  user_agent     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL))
);
CREATE INDEX refresh_tokens_family_id_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_active_user_idx ON refresh_tokens (user_id) WHERE revoked_at IS NULL;

CREATE TABLE audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    uuid REFERENCES users (id) ON DELETE SET NULL,
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   uuid,
  changes     jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip          inet,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_at_idx ON audit_log (at DESC);
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id);

CREATE TRIGGER departments_set_updated_at BEFORE UPDATE ON departments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- migrate:down
DROP TABLE audit_log;
DROP TABLE refresh_tokens;
ALTER TABLE departments DROP CONSTRAINT departments_head_user_id_fkey;
DROP TABLE users;
DROP TABLE departments;
DROP TYPE user_role;
DROP FUNCTION set_updated_at();
