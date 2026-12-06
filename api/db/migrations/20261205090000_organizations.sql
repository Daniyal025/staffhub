-- migrate:up
CREATE TABLE organizations (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                  citext NOT NULL UNIQUE
                          CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 3 AND 32),
  name                  text NOT NULL CHECK (length(trim(name)) > 0),
  template              text NOT NULL DEFAULT 'company'
                          CHECK (template IN ('company', 'healthcare', 'education', 'other')),
  status                text NOT NULL DEFAULT 'active'
                          CHECK (status IN ('pending_verification', 'active', 'suspended', 'pending_deletion')),
  is_sandbox            boolean NOT NULL DEFAULT false,
  expires_at            timestamptz,
  max_users             int NOT NULL DEFAULT 50,
  storage_quota_bytes   bigint NOT NULL DEFAULT 524288000,
  logo_key              text,
  last_active_at        timestamptz,
  deletion_requested_at timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER organizations_set_updated_at BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Once app.org_id has been used in a session, an unset value reads as '' rather than null.
CREATE FUNCTION app_current_org() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;

-- The only way the app role reads organizations before it knows which one it is serving.
CREATE FUNCTION app_resolve_workspace(p_slug citext)
RETURNS TABLE (id uuid, slug citext, name text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT o.id, o.slug, o.name, o.status FROM organizations o WHERE o.slug = p_slug $$;
-- Changing the owner needs the new owner to hold CREATE on the schema (public has none since PG15).
-- Grant it only for the duration of the ALTER. The migration role must also be a member of
-- staffhub_platform, which db-roles.ts arranges.
GRANT CREATE ON SCHEMA public TO staffhub_platform;
ALTER FUNCTION app_resolve_workspace(citext) OWNER TO staffhub_platform;
REVOKE CREATE ON SCHEMA public FROM staffhub_platform;
REVOKE ALL ON FUNCTION app_resolve_workspace(citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_workspace(citext) TO staffhub_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO staffhub_app;
REVOKE INSERT, UPDATE, DELETE ON organizations FROM staffhub_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO staffhub_platform;
GRANT INSERT, UPDATE, DELETE ON organizations TO staffhub_platform;
REVOKE ALL ON schema_migrations FROM staffhub_app, staffhub_platform;

-- migrate:down
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM staffhub_app, staffhub_platform;
DROP FUNCTION app_resolve_workspace(citext);
DROP FUNCTION app_current_org();
DROP TABLE organizations;
