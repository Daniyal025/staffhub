-- migrate:up

-- The owner sets the workspace logo through the app role, on the organisation it is serving
-- (the org_self_touch policy already limits updates to that row).
GRANT UPDATE (logo_key) ON organizations TO staffhub_app;

-- migrate:down
REVOKE UPDATE (logo_key) ON organizations FROM staffhub_app;
