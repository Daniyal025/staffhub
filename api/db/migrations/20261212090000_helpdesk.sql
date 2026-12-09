-- migrate:up

-- Helpdesk (base spec §7.5 and §8), per organisation from the start (multi-organisation spec §5.2,
-- §8 and §11): categories are a table seeded from the template, and HD-#### numbers are counted
-- per organisation in ticket_counters.

CREATE TABLE ticket_categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  position   integer NOT NULL DEFAULT 0,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ticket_categories_org_id_id_key UNIQUE (org_id, id)
);
CREATE UNIQUE INDEX ticket_categories_name_key ON ticket_categories (org_id, lower(name));
CREATE TRIGGER ticket_categories_set_updated_at BEFORE UPDATE ON ticket_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One row per organisation: the last HD number handed out. Taken with an upsert, which serialises
-- concurrent tickets of one organisation on this row.
CREATE TABLE ticket_counters (
  org_id      uuid PRIMARY KEY DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  last_number integer NOT NULL CHECK (last_number >= 1001)
);

-- A category with tickets cannot be deleted (no ON DELETE action); deactivate it instead.
CREATE TABLE tickets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  number       integer NOT NULL,
  requester_id uuid NOT NULL,
  assignee_id  uuid,
  category_id  uuid NOT NULL,
  priority     text NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status       text NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  subject      text NOT NULL CHECK (length(subject) BETWEEN 1 AND 200),
  description  text NOT NULL CHECK (length(description) BETWEEN 1 AND 5000),
  due_at       timestamptz NOT NULL,
  resolved_at  timestamptz,
  satisfaction smallint CHECK (satisfaction BETWEEN 1 AND 5),
  rated_at     timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  search       tsvector GENERATED ALWAYS AS (to_tsvector('simple', subject || ' ' || description)) STORED,
  CONSTRAINT tickets_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT tickets_number_key UNIQUE (org_id, number),
  CONSTRAINT tickets_rated_has_time CHECK ((satisfaction IS NULL) = (rated_at IS NULL)),
  CONSTRAINT tickets_requester_id_fkey FOREIGN KEY (org_id, requester_id)
    REFERENCES users (org_id, id) ON DELETE CASCADE,
  CONSTRAINT tickets_assignee_id_fkey FOREIGN KEY (org_id, assignee_id)
    REFERENCES users (org_id, id) ON DELETE SET NULL (assignee_id),
  CONSTRAINT tickets_category_id_fkey FOREIGN KEY (org_id, category_id)
    REFERENCES ticket_categories (org_id, id)
);
CREATE INDEX tickets_requester_idx ON tickets (org_id, requester_id, created_at DESC);
CREATE INDEX tickets_queue_idx ON tickets (org_id, status, due_at);
CREATE INDEX tickets_assignee_idx ON tickets (org_id, assignee_id);
CREATE INDEX tickets_category_idx ON tickets (org_id, category_id);
CREATE INDEX tickets_search_idx ON tickets USING gin (search);
CREATE TRIGGER tickets_set_updated_at BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE ticket_comments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ticket_id   uuid NOT NULL,
  author_id   uuid,
  body        text NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  is_internal boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ticket_comments_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT ticket_comments_ticket_id_fkey FOREIGN KEY (org_id, ticket_id)
    REFERENCES tickets (org_id, id) ON DELETE CASCADE,
  CONSTRAINT ticket_comments_author_id_fkey FOREIGN KEY (org_id, author_id)
    REFERENCES users (org_id, id) ON DELETE SET NULL (author_id)
);
CREATE INDEX ticket_comments_ticket_idx ON ticket_comments (org_id, ticket_id, created_at);

CREATE TABLE ticket_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ticket_id  uuid NOT NULL,
  actor_id   uuid,
  type       text NOT NULL CHECK (type IN ('created', 'status_changed', 'priority_changed',
                                           'category_changed', 'assigned', 'attachment_added',
                                           'rated')),
  from_value text,
  to_value   text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ticket_events_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT ticket_events_ticket_id_fkey FOREIGN KEY (org_id, ticket_id)
    REFERENCES tickets (org_id, id) ON DELETE CASCADE,
  CONSTRAINT ticket_events_actor_id_fkey FOREIGN KEY (org_id, actor_id)
    REFERENCES users (org_id, id) ON DELETE SET NULL (actor_id)
);
CREATE INDEX ticket_events_ticket_idx ON ticket_events (org_id, ticket_id, created_at);

CREATE TABLE ticket_attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ticket_id   uuid NOT NULL,
  storage_key text NOT NULL UNIQUE,
  file_name   text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  mime        text NOT NULL,
  size_bytes  bigint NOT NULL CHECK (size_bytes > 0),
  uploaded_by uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ticket_attachments_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT ticket_attachments_ticket_id_fkey FOREIGN KEY (org_id, ticket_id)
    REFERENCES tickets (org_id, id) ON DELETE CASCADE,
  CONSTRAINT ticket_attachments_uploaded_by_fkey FOREIGN KEY (org_id, uploaded_by)
    REFERENCES users (org_id, id) ON DELETE SET NULL (uploaded_by)
);
CREATE INDEX ticket_attachments_ticket_idx ON ticket_attachments (org_id, ticket_id, created_at);

-- Row-level security, exactly as on the other tenant tables (20261205100000_tenancy.sql).
ALTER TABLE ticket_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_categories FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticket_categories TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON ticket_categories TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE ticket_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticket_counters TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON ticket_counters TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE tickets FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tickets TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON tickets TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE ticket_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_comments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticket_comments TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON ticket_comments TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE ticket_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticket_events TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON ticket_events TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE ticket_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_attachments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ticket_attachments TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON ticket_attachments TO staffhub_platform USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE
  ON ticket_categories, ticket_counters, tickets, ticket_comments, ticket_events, ticket_attachments TO staffhub_app;
GRANT SELECT ON ticket_categories, ticket_counters, tickets, ticket_comments, ticket_events, ticket_attachments TO staffhub_platform;

-- migrate:down

DROP TABLE ticket_attachments;
DROP TABLE ticket_events;
DROP TABLE ticket_comments;
DROP TABLE tickets;
DROP TABLE ticket_counters;
DROP TABLE ticket_categories;
