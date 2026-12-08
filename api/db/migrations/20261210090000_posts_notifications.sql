-- migrate:up

-- News and announcements (base spec §7.3). A null department_id means everyone. The department
-- reference has no ON DELETE action, so a department that posts target cannot be deleted and its
-- posts never silently widen to everyone.
CREATE TABLE posts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('news', 'announcement')),
  title         text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  summary       text NOT NULL DEFAULT '' CHECK (length(summary) <= 500),
  body_md       text NOT NULL DEFAULT '' CHECK (length(body_md) <= 50000),
  cover_key     text,
  department_id uuid,
  is_pinned     boolean NOT NULL DEFAULT false,
  requires_ack  boolean NOT NULL DEFAULT false,
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  published_at  timestamptz,
  notified_at   timestamptz,
  author_id     uuid,
  search        tsvector GENERATED ALWAYS AS (
                  to_tsvector('simple', title || ' ' || summary || ' ' || body_md)
                ) STORED,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT posts_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT posts_ack_only_on_announcements CHECK (kind = 'announcement' OR NOT requires_ack),
  CONSTRAINT posts_published_has_time CHECK (status <> 'published' OR published_at IS NOT NULL),
  CONSTRAINT posts_department_id_fkey FOREIGN KEY (org_id, department_id)
    REFERENCES departments (org_id, id),
  CONSTRAINT posts_author_id_fkey FOREIGN KEY (org_id, author_id)
    REFERENCES users (org_id, id) ON DELETE SET NULL (author_id)
);
CREATE INDEX posts_feed_idx ON posts (org_id, status, published_at DESC);
CREATE INDEX posts_search_idx ON posts USING gin (search);
CREATE INDEX posts_department_idx ON posts (org_id, department_id) WHERE department_id IS NOT NULL;
CREATE INDEX posts_due_announcements_idx ON posts (published_at)
  WHERE kind = 'announcement' AND status = 'published' AND notified_at IS NULL;
CREATE TRIGGER posts_set_updated_at BEFORE UPDATE ON posts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE post_acknowledgements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  post_id         uuid NOT NULL,
  user_id         uuid NOT NULL,
  acknowledged_at timestamptz NOT NULL,
  CONSTRAINT post_acknowledgements_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT post_acknowledgements_once UNIQUE (org_id, post_id, user_id),
  CONSTRAINT post_acknowledgements_post_id_fkey FOREIGN KEY (org_id, post_id)
    REFERENCES posts (org_id, id) ON DELETE CASCADE,
  CONSTRAINT post_acknowledgements_user_id_fkey FOREIGN KEY (org_id, user_id)
    REFERENCES users (org_id, id) ON DELETE CASCADE
);
CREATE INDEX post_acknowledgements_user_idx ON post_acknowledgements (org_id, user_id);

CREATE TABLE notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,
  type       text NOT NULL CHECK (type ~ '^[a-z]+(\.[a-z_]+)+$'),
  title      text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  body       text NOT NULL DEFAULT '' CHECK (length(body) <= 1000),
  link       text CHECK (link IS NULL OR (link LIKE '/%' AND length(link) <= 500)),
  read_at    timestamptz,
  created_at timestamptz NOT NULL,
  CONSTRAINT notifications_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT notifications_user_id_fkey FOREIGN KEY (org_id, user_id)
    REFERENCES users (org_id, id) ON DELETE CASCADE
);
CREATE INDEX notifications_list_idx ON notifications (org_id, user_id, created_at DESC, id DESC);
CREATE INDEX notifications_unread_idx ON notifications (org_id, user_id) WHERE read_at IS NULL;

-- Row-level security, exactly as on the other tenant tables (20261205100000_tenancy.sql).
ALTER TABLE posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE posts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON posts TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON posts TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE post_acknowledgements ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_acknowledgements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON post_acknowledgements TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON post_acknowledgements TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON notifications TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON notifications TO staffhub_platform USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON posts, post_acknowledgements, notifications TO staffhub_app;
GRANT SELECT ON posts, post_acknowledgements, notifications TO staffhub_platform;

-- migrate:down
DROP TABLE notifications;
DROP TABLE post_acknowledgements;
DROP TABLE posts;
