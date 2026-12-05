-- migrate:up

-- 1. Nothing is deployed yet, and the dev seed rebuilds this data, so the tenant tables are
--    emptied rather than back-filled with an organisation.
TRUNCATE users, departments, department_links, refresh_tokens, password_tokens, audit_log CASCADE;

-- 2. org_id on every tenant table. UNIQUE (org_id, id) is the target of the composite foreign keys
--    below, and its index leads with org_id, so no table needs a separate (org_id) index: it serves
--    the per-organisation scans and the ON DELETE CASCADE from organizations.
ALTER TABLE users
  ADD COLUMN org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ADD CONSTRAINT users_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE departments
  ADD COLUMN org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ADD CONSTRAINT departments_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE department_links
  ADD COLUMN org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ADD CONSTRAINT department_links_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE refresh_tokens
  ADD COLUMN org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ADD CONSTRAINT refresh_tokens_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE password_tokens
  ADD COLUMN org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ADD CONSTRAINT password_tokens_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE audit_log
  ADD COLUMN org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  ADD CONSTRAINT audit_log_org_id_id_key UNIQUE (org_id, id);

-- 3. Emails and department names are unique per organisation. token_hash stays globally unique.
ALTER TABLE users
  DROP CONSTRAINT users_email_key,
  ADD CONSTRAINT users_org_id_email_key UNIQUE (org_id, email);
ALTER TABLE departments
  DROP CONSTRAINT departments_name_key,
  DROP CONSTRAINT departments_slug_key,
  ADD CONSTRAINT departments_org_id_name_key UNIQUE (org_id, name),
  ADD CONSTRAINT departments_org_id_slug_key UNIQUE (org_id, slug);

-- 4. Every reference between tenant tables carries org_id, so it can never cross organisations.
--    SET NULL (column) clears only the reference, never org_id.
ALTER TABLE users
  DROP CONSTRAINT users_department_id_fkey,
  ADD CONSTRAINT users_department_id_fkey FOREIGN KEY (org_id, department_id)
    REFERENCES departments (org_id, id) ON DELETE SET NULL (department_id),
  DROP CONSTRAINT users_manager_id_fkey,
  ADD CONSTRAINT users_manager_id_fkey FOREIGN KEY (org_id, manager_id)
    REFERENCES users (org_id, id) ON DELETE SET NULL (manager_id);
ALTER TABLE departments
  DROP CONSTRAINT departments_head_user_id_fkey,
  ADD CONSTRAINT departments_head_user_id_fkey FOREIGN KEY (org_id, head_user_id)
    REFERENCES users (org_id, id) ON DELETE SET NULL (head_user_id);
ALTER TABLE department_links
  DROP CONSTRAINT department_links_department_id_fkey,
  ADD CONSTRAINT department_links_department_id_fkey FOREIGN KEY (org_id, department_id)
    REFERENCES departments (org_id, id) ON DELETE CASCADE;
ALTER TABLE refresh_tokens
  DROP CONSTRAINT refresh_tokens_user_id_fkey,
  ADD CONSTRAINT refresh_tokens_user_id_fkey FOREIGN KEY (org_id, user_id)
    REFERENCES users (org_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT refresh_tokens_replaced_by_fkey,
  ADD CONSTRAINT refresh_tokens_replaced_by_fkey FOREIGN KEY (org_id, replaced_by)
    REFERENCES refresh_tokens (org_id, id) ON DELETE SET NULL (replaced_by);
ALTER TABLE password_tokens
  DROP CONSTRAINT password_tokens_user_id_fkey,
  ADD CONSTRAINT password_tokens_user_id_fkey FOREIGN KEY (org_id, user_id)
    REFERENCES users (org_id, id) ON DELETE CASCADE;
ALTER TABLE audit_log
  DROP CONSTRAINT audit_log_actor_id_fkey,
  ADD CONSTRAINT audit_log_actor_id_fkey FOREIGN KEY (org_id, actor_id)
    REFERENCES users (org_id, id) ON DELETE SET NULL (actor_id);

-- 5. Row-level security. FORCE applies it to the table owner too. The (select ...) wrapper makes
--    Postgres evaluate app_current_org() once per query instead of once per row.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON users TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON users TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON departments TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON departments TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE department_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE department_links FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON department_links TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON department_links TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON refresh_tokens TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON refresh_tokens TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE password_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON password_tokens TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON password_tokens TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_log TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON audit_log TO staffhub_platform USING (true) WITH CHECK (true);

-- 6. The app role may read only the organisation it is serving, and never writes organizations
--    (it holds no INSERT, UPDATE or DELETE grant). app_resolve_workspace still sees every row,
--    because it runs as its owner, staffhub_platform.
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY org_self ON organizations FOR SELECT TO staffhub_app
  USING (id = (select app_current_org()));
CREATE POLICY platform_access ON organizations TO staffhub_platform USING (true) WITH CHECK (true);

-- migrate:down
-- Local use only. It reverses steps 6 to 2; the data truncated in step 1 is not restored, and
-- restoring the global uniques fails if two organisations now share an email or department name.

DROP POLICY platform_access ON organizations;
DROP POLICY org_self ON organizations;
ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations DISABLE ROW LEVEL SECURITY;

DROP POLICY platform_access ON audit_log;
DROP POLICY tenant_isolation ON audit_log;
ALTER TABLE audit_log NO FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_log DISABLE ROW LEVEL SECURITY;
DROP POLICY platform_access ON password_tokens;
DROP POLICY tenant_isolation ON password_tokens;
ALTER TABLE password_tokens NO FORCE ROW LEVEL SECURITY;
ALTER TABLE password_tokens DISABLE ROW LEVEL SECURITY;
DROP POLICY platform_access ON refresh_tokens;
DROP POLICY tenant_isolation ON refresh_tokens;
ALTER TABLE refresh_tokens NO FORCE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens DISABLE ROW LEVEL SECURITY;
DROP POLICY platform_access ON department_links;
DROP POLICY tenant_isolation ON department_links;
ALTER TABLE department_links NO FORCE ROW LEVEL SECURITY;
ALTER TABLE department_links DISABLE ROW LEVEL SECURITY;
DROP POLICY platform_access ON departments;
DROP POLICY tenant_isolation ON departments;
ALTER TABLE departments NO FORCE ROW LEVEL SECURITY;
ALTER TABLE departments DISABLE ROW LEVEL SECURITY;
DROP POLICY platform_access ON users;
DROP POLICY tenant_isolation ON users;
ALTER TABLE users NO FORCE ROW LEVEL SECURITY;
ALTER TABLE users DISABLE ROW LEVEL SECURITY;

ALTER TABLE audit_log
  DROP CONSTRAINT audit_log_actor_id_fkey,
  ADD CONSTRAINT audit_log_actor_id_fkey FOREIGN KEY (actor_id)
    REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE password_tokens
  DROP CONSTRAINT password_tokens_user_id_fkey,
  ADD CONSTRAINT password_tokens_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE refresh_tokens
  DROP CONSTRAINT refresh_tokens_replaced_by_fkey,
  ADD CONSTRAINT refresh_tokens_replaced_by_fkey FOREIGN KEY (replaced_by)
    REFERENCES refresh_tokens (id) ON DELETE SET NULL,
  DROP CONSTRAINT refresh_tokens_user_id_fkey,
  ADD CONSTRAINT refresh_tokens_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE department_links
  DROP CONSTRAINT department_links_department_id_fkey,
  ADD CONSTRAINT department_links_department_id_fkey FOREIGN KEY (department_id)
    REFERENCES departments (id) ON DELETE CASCADE;
ALTER TABLE departments
  DROP CONSTRAINT departments_head_user_id_fkey,
  ADD CONSTRAINT departments_head_user_id_fkey FOREIGN KEY (head_user_id)
    REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE users
  DROP CONSTRAINT users_manager_id_fkey,
  ADD CONSTRAINT users_manager_id_fkey FOREIGN KEY (manager_id)
    REFERENCES users (id) ON DELETE SET NULL,
  DROP CONSTRAINT users_department_id_fkey,
  ADD CONSTRAINT users_department_id_fkey FOREIGN KEY (department_id)
    REFERENCES departments (id) ON DELETE SET NULL;

ALTER TABLE departments
  DROP CONSTRAINT departments_org_id_slug_key,
  DROP CONSTRAINT departments_org_id_name_key,
  ADD CONSTRAINT departments_slug_key UNIQUE (slug),
  ADD CONSTRAINT departments_name_key UNIQUE (name);
ALTER TABLE users
  DROP CONSTRAINT users_org_id_email_key,
  ADD CONSTRAINT users_email_key UNIQUE (email);

-- Dropping org_id also drops its foreign key to organizations.
ALTER TABLE audit_log DROP CONSTRAINT audit_log_org_id_id_key, DROP COLUMN org_id;
ALTER TABLE password_tokens DROP CONSTRAINT password_tokens_org_id_id_key, DROP COLUMN org_id;
ALTER TABLE refresh_tokens DROP CONSTRAINT refresh_tokens_org_id_id_key, DROP COLUMN org_id;
ALTER TABLE department_links DROP CONSTRAINT department_links_org_id_id_key, DROP COLUMN org_id;
ALTER TABLE departments DROP CONSTRAINT departments_org_id_id_key, DROP COLUMN org_id;
ALTER TABLE users DROP CONSTRAINT users_org_id_id_key, DROP COLUMN org_id;
