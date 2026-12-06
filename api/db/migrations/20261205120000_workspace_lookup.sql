-- migrate:up

-- "Find my workspace": the active organisations where an email has an active account, by name.
-- It reads users across organisations, so like app_resolve_workspace it runs as staffhub_platform.
CREATE FUNCTION app_workspaces_for_email(p_email citext)
RETURNS TABLE (slug citext, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT o.slug, o.name
    FROM organizations o
   WHERE o.status = 'active'
     AND EXISTS (SELECT 1 FROM users u WHERE u.org_id = o.id AND u.email = p_email AND u.is_active)
   ORDER BY o.name, o.slug
$$;
-- Changing the owner needs the new owner to hold CREATE on the schema (public has none since PG15).
-- Grant it only for the duration of the ALTER. The migration role must also be a member of
-- staffhub_platform, which db-roles.ts arranges.
GRANT CREATE ON SCHEMA public TO staffhub_platform;
ALTER FUNCTION app_workspaces_for_email(citext) OWNER TO staffhub_platform;
REVOKE CREATE ON SCHEMA public FROM staffhub_platform;
REVOKE ALL ON FUNCTION app_workspaces_for_email(citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_workspaces_for_email(citext) TO staffhub_app;

-- The app role records activity on the organisation it is serving, and may change nothing else.
GRANT UPDATE (last_active_at) ON organizations TO staffhub_app;
CREATE POLICY org_self_touch ON organizations FOR UPDATE TO staffhub_app
  USING (id = (select app_current_org())) WITH CHECK (id = (select app_current_org()));

-- migrate:down
DROP POLICY org_self_touch ON organizations;
REVOKE UPDATE (last_active_at) ON organizations FROM staffhub_app;
DROP FUNCTION app_workspaces_for_email(citext);
