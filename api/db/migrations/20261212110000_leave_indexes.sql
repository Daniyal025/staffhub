-- migrate:up
-- Lookups by leave type (deleting a type, the admin type filter) and by decider (deleting a user
-- sets decided_by to null) no longer scan every request in the workspace.
CREATE INDEX leave_requests_leave_type_idx ON leave_requests (org_id, leave_type_id);
CREATE INDEX leave_requests_decided_by_idx ON leave_requests (org_id, decided_by);

-- migrate:down
DROP INDEX leave_requests_decided_by_idx;
DROP INDEX leave_requests_leave_type_idx;
