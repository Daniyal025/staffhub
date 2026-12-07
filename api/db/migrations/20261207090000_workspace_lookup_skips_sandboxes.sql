-- migrate:up

-- "Find my workspace" leaves sandboxes out: their demo accounts cannot sign in with a password,
-- their addresses are fictional, and a list mailed for them would bypass sandbox mail suppression
-- (workspace lists belong to no organisation). Same signature, owner and grants as before.
CREATE OR REPLACE FUNCTION app_workspaces_for_email(p_email citext)
RETURNS TABLE (slug citext, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT o.slug, o.name
    FROM organizations o
   WHERE o.status = 'active'
     AND NOT o.is_sandbox
     AND EXISTS (SELECT 1 FROM users u WHERE u.org_id = o.id AND u.email = p_email AND u.is_active)
   ORDER BY o.name, o.slug
$$;

-- migrate:down
CREATE OR REPLACE FUNCTION app_workspaces_for_email(p_email citext)
RETURNS TABLE (slug citext, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT o.slug, o.name
    FROM organizations o
   WHERE o.status = 'active'
     AND EXISTS (SELECT 1 FROM users u WHERE u.org_id = o.id AND u.email = p_email AND u.is_active)
   ORDER BY o.name, o.slug
$$;
