-- migrate:up

-- The owner schedules and cancels a workspace deletion through these two functions, so the app role
-- keeps only UPDATE (last_active_at) on organizations. Each allows exactly one status change, on the
-- organisation the transaction is serving. Owned by staffhub_platform, like the other app_ functions.

-- active -> pending_deletion, returning when it was requested. A workspace already pending keeps its
-- first request time, so asking again never restarts the grace period. Null in any other status.
CREATE FUNCTION app_request_workspace_deletion(p_at timestamptz)
RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  requested timestamptz;
BEGIN
  UPDATE organizations
     SET status = 'pending_deletion', deletion_requested_at = p_at
   WHERE id = app_current_org() AND status = 'active' AND NOT is_sandbox
  RETURNING deletion_requested_at INTO requested;
  IF requested IS NOT NULL THEN
    RETURN requested;
  END IF;
  SELECT deletion_requested_at INTO requested
    FROM organizations
   WHERE id = app_current_org() AND status = 'pending_deletion';
  RETURN requested;
END
$$;

-- pending_deletion -> active. True only if a row changed. A purge holding the row lock makes this
-- wait; once the purge commits there is no row and the answer is false.
CREATE FUNCTION app_cancel_workspace_deletion()
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE organizations
     SET status = 'active', deletion_requested_at = NULL
   WHERE id = app_current_org() AND status = 'pending_deletion';
  RETURN FOUND;
END
$$;

-- Changing the owner needs the new owner to hold CREATE on the schema (public has none since PG15).
-- Grant it only for the duration of the ALTER.
GRANT CREATE ON SCHEMA public TO staffhub_platform;
ALTER FUNCTION app_request_workspace_deletion(timestamptz) OWNER TO staffhub_platform;
ALTER FUNCTION app_cancel_workspace_deletion() OWNER TO staffhub_platform;
REVOKE CREATE ON SCHEMA public FROM staffhub_platform;
REVOKE ALL ON FUNCTION app_request_workspace_deletion(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_cancel_workspace_deletion() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_request_workspace_deletion(timestamptz) TO staffhub_app;
GRANT EXECUTE ON FUNCTION app_cancel_workspace_deletion() TO staffhub_app;

-- migrate:down
DROP FUNCTION app_cancel_workspace_deletion();
DROP FUNCTION app_request_workspace_deletion(timestamptz);
