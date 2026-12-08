-- migrate:up
-- app_resolve_workspace also returns whether the workspace is a sandbox and when it expires, so
-- sign-in can refuse an expired sandbox without a second read. A new return type needs a new function.
DROP FUNCTION app_resolve_workspace(citext);
CREATE FUNCTION app_resolve_workspace(p_slug citext)
RETURNS TABLE (id uuid, slug citext, name text, status text, is_sandbox boolean, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT o.id, o.slug, o.name, o.status, o.is_sandbox, o.expires_at
    FROM organizations o WHERE o.slug = p_slug
$$;
GRANT CREATE ON SCHEMA public TO staffhub_platform;
ALTER FUNCTION app_resolve_workspace(citext) OWNER TO staffhub_platform;
REVOKE CREATE ON SCHEMA public FROM staffhub_platform;
REVOKE ALL ON FUNCTION app_resolve_workspace(citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_workspace(citext) TO staffhub_app;

-- migrate:down
DROP FUNCTION app_resolve_workspace(citext);
CREATE FUNCTION app_resolve_workspace(p_slug citext)
RETURNS TABLE (id uuid, slug citext, name text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT o.id, o.slug, o.name, o.status FROM organizations o WHERE o.slug = p_slug $$;
GRANT CREATE ON SCHEMA public TO staffhub_platform;
ALTER FUNCTION app_resolve_workspace(citext) OWNER TO staffhub_platform;
REVOKE CREATE ON SCHEMA public FROM staffhub_platform;
REVOKE ALL ON FUNCTION app_resolve_workspace(citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_workspace(citext) TO staffhub_app;
