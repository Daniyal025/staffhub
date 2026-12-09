-- migrate:up

-- Leave (base spec §7.4 and §8), per organisation from the start (multi-organisation spec §11).
-- Day counts are numeric(4,1) in whole or half days.

CREATE TABLE leave_types (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  name           text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  default_days   numeric(4,1) NOT NULL DEFAULT 0
                   CHECK (default_days BETWEEN 0 AND 365 AND default_days * 2 = trunc(default_days * 2)),
  tracks_balance boolean NOT NULL DEFAULT true,
  is_paid        boolean NOT NULL DEFAULT true,
  colour         text NOT NULL DEFAULT '#2563EB' CHECK (colour ~ '^#[0-9A-F]{6}$'),
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_types_org_id_id_key UNIQUE (org_id, id)
);
CREATE UNIQUE INDEX leave_types_name_key ON leave_types (org_id, lower(name));
CREATE TRIGGER leave_types_set_updated_at BEFORE UPDATE ON leave_types
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A person's days of one type in one year. Without a row the type's default_days applies.
CREATE TABLE leave_entitlements (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  user_id       uuid NOT NULL,
  leave_type_id uuid NOT NULL,
  year          smallint NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  days          numeric(4,1) NOT NULL CHECK (days BETWEEN 0 AND 365 AND days * 2 = trunc(days * 2)),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_entitlements_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT leave_entitlements_once UNIQUE (org_id, user_id, leave_type_id, year),
  CONSTRAINT leave_entitlements_user_id_fkey FOREIGN KEY (org_id, user_id)
    REFERENCES users (org_id, id) ON DELETE CASCADE,
  CONSTRAINT leave_entitlements_leave_type_id_fkey FOREIGN KEY (org_id, leave_type_id)
    REFERENCES leave_types (org_id, id) ON DELETE CASCADE
);
CREATE TRIGGER leave_entitlements_set_updated_at BEFORE UPDATE ON leave_entitlements
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE public_holidays (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  date       date NOT NULL,
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  CONSTRAINT public_holidays_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT public_holidays_date_key UNIQUE (org_id, date)
);

-- working_days is counted when the request is submitted and is not recomputed when holidays change.
-- A leave type with requests cannot be deleted (no ON DELETE action); deactivate it instead.
CREATE TABLE leave_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  user_id       uuid NOT NULL,
  leave_type_id uuid NOT NULL,
  start_date    date NOT NULL,
  end_date      date NOT NULL,
  period        daterange GENERATED ALWAYS AS (daterange(start_date, end_date, '[]')) STORED,
  half_day      boolean NOT NULL DEFAULT false,
  working_days  numeric(4,1) NOT NULL CHECK (working_days > 0),
  reason        text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  status        text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text NOT NULL DEFAULT '' CHECK (length(decision_note) <= 500),
  cancelled_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_requests_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT leave_requests_dates_in_order CHECK (end_date >= start_date),
  CONSTRAINT leave_requests_one_year
    CHECK (extract(year FROM start_date) = extract(year FROM end_date)),
  CONSTRAINT leave_requests_half_day_single CHECK (NOT half_day OR start_date = end_date),
  CONSTRAINT leave_requests_decided_has_time
    CHECK (status NOT IN ('approved', 'rejected') OR decided_at IS NOT NULL),
  CONSTRAINT leave_requests_user_id_fkey FOREIGN KEY (org_id, user_id)
    REFERENCES users (org_id, id) ON DELETE CASCADE,
  CONSTRAINT leave_requests_leave_type_id_fkey FOREIGN KEY (org_id, leave_type_id)
    REFERENCES leave_types (org_id, id),
  CONSTRAINT leave_requests_decided_by_fkey FOREIGN KEY (org_id, decided_by)
    REFERENCES users (org_id, id) ON DELETE SET NULL (decided_by),
  CONSTRAINT leave_requests_no_overlap EXCLUDE USING gist
    (org_id WITH =, user_id WITH =, period WITH &&) WHERE (status IN ('pending', 'approved'))
);
CREATE INDEX leave_requests_user_idx ON leave_requests (org_id, user_id, start_date DESC);
CREATE INDEX leave_requests_status_idx ON leave_requests (org_id, status, created_at);
CREATE INDEX leave_requests_calendar_idx ON leave_requests (org_id, start_date)
  WHERE status = 'approved';
CREATE TRIGGER leave_requests_set_updated_at BEFORE UPDATE ON leave_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Row-level security, exactly as on the other tenant tables (20261205100000_tenancy.sql).
ALTER TABLE leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_types FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON leave_types TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON leave_types TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE leave_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_entitlements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON leave_entitlements TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON leave_entitlements TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE public_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_holidays FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public_holidays TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON public_holidays TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON leave_requests TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON leave_requests TO staffhub_platform USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE
  ON leave_types, leave_entitlements, public_holidays, leave_requests TO staffhub_app;
GRANT SELECT ON leave_types, leave_entitlements, public_holidays, leave_requests TO staffhub_platform;

-- The spec's v_leave_balances, as a function because balances are per year. SECURITY INVOKER, so
-- row-level security on the tables it reads still applies to the caller.
CREATE FUNCTION leave_balances(p_year integer)
RETURNS TABLE (
  user_id       uuid,
  leave_type_id uuid,
  year          integer,
  entitled      numeric,
  approved      numeric,
  pending       numeric,
  available     numeric
)
LANGUAGE sql STABLE SECURITY INVOKER
AS $$
  SELECT u.id,
         t.id,
         p_year,
         coalesce(e.days, t.default_days),
         coalesce(r.approved, 0),
         coalesce(r.pending, 0),
         coalesce(e.days, t.default_days) - coalesce(r.approved, 0) - coalesce(r.pending, 0)
    FROM users u
    JOIN leave_types t ON t.org_id = u.org_id
    LEFT JOIN leave_entitlements e
      ON e.org_id = u.org_id AND e.user_id = u.id AND e.leave_type_id = t.id AND e.year = p_year
    LEFT JOIN LATERAL (
      SELECT sum(lr.working_days) FILTER (WHERE lr.status = 'approved') AS approved,
             sum(lr.working_days) FILTER (WHERE lr.status = 'pending') AS pending
        FROM leave_requests lr
       WHERE lr.org_id = u.org_id
         AND lr.user_id = u.id
         AND lr.leave_type_id = t.id
         AND lr.start_date >= make_date(p_year, 1, 1)
         AND lr.start_date < make_date(p_year + 1, 1, 1)
    ) r ON true
$$;
REVOKE ALL ON FUNCTION leave_balances(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION leave_balances(integer) TO staffhub_app;

-- migrate:down
DROP FUNCTION leave_balances(integer);
DROP TABLE leave_requests;
DROP TABLE public_holidays;
DROP TABLE leave_entitlements;
DROP TABLE leave_types;
