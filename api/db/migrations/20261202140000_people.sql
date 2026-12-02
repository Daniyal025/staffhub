-- migrate:up
CREATE TABLE password_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose    text NOT NULL CHECK (purpose IN ('invite', 'reset')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_tokens_open_idx ON password_tokens (user_id, purpose) WHERE used_at IS NULL;

CREATE TABLE department_links (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES departments (id) ON DELETE CASCADE,
  label         text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  url           text NOT NULL CHECK (url ~ '^https?://'),
  position      int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX department_links_department_idx ON department_links (department_id, position);
CREATE TRIGGER department_links_set_updated_at BEFORE UPDATE ON department_links
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE users ADD COLUMN search tsvector GENERATED ALWAYS AS (
  to_tsvector('simple',
    coalesce(full_name, '') || ' ' || coalesce(job_title, '') || ' ' ||
    coalesce(location, '') || ' ' || split_part(email::text, '@', 1))
) STORED;
CREATE INDEX users_search_idx ON users USING gin (search);

ALTER TABLE departments ADD COLUMN search tsvector GENERATED ALWAYS AS (
  to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(description, ''))
) STORED;
CREATE INDEX departments_search_idx ON departments USING gin (search);

-- migrate:down
DROP INDEX departments_search_idx;
ALTER TABLE departments DROP COLUMN search;
DROP INDEX users_search_idx;
ALTER TABLE users DROP COLUMN search;
DROP TABLE department_links;
DROP TABLE password_tokens;
