-- migrate:up

-- Document library (base spec §7.6 and §8), per organisation. Department scope is set on top-level
-- folders and copied to subfolders and documents by the service, so visibility never needs a
-- recursive query. A department or folder that still holds folders or documents cannot be deleted
-- (no ON DELETE action), so scoped content never becomes workspace-wide. The current version of a
-- document is its highest version_no (no current_version_id, which would make the keys circular).

CREATE TABLE document_folders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  parent_id     uuid,
  department_id uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_folders_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT document_folders_not_own_parent CHECK (parent_id IS DISTINCT FROM id),
  CONSTRAINT document_folders_parent_id_fkey FOREIGN KEY (org_id, parent_id)
    REFERENCES document_folders (org_id, id),
  CONSTRAINT document_folders_department_id_fkey FOREIGN KEY (org_id, department_id)
    REFERENCES departments (org_id, id)
);
CREATE UNIQUE INDEX document_folders_name_key
  ON document_folders (org_id, parent_id, lower(name)) NULLS NOT DISTINCT;
CREATE INDEX document_folders_department_idx ON document_folders (org_id, department_id);
CREATE TRIGGER document_folders_set_updated_at BEFORE UPDATE ON document_folders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE documents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  folder_id     uuid,
  department_id uuid,
  title         text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description   text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  search        tsvector GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || description)) STORED,
  CONSTRAINT documents_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT documents_folder_id_fkey FOREIGN KEY (org_id, folder_id)
    REFERENCES document_folders (org_id, id),
  CONSTRAINT documents_department_id_fkey FOREIGN KEY (org_id, department_id)
    REFERENCES departments (org_id, id),
  CONSTRAINT documents_created_by_fkey FOREIGN KEY (org_id, created_by)
    REFERENCES users (org_id, id) ON DELETE SET NULL (created_by)
);
CREATE INDEX documents_folder_idx ON documents (org_id, folder_id, title);
CREATE INDEX documents_department_idx ON documents (org_id, department_id);
CREATE INDEX documents_search_idx ON documents USING gin (search);
CREATE TRIGGER documents_set_updated_at BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE document_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  version_no  integer NOT NULL CHECK (version_no >= 1),
  storage_key text NOT NULL UNIQUE,
  file_name   text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  mime        text NOT NULL,
  size_bytes  bigint NOT NULL CHECK (size_bytes > 0),
  uploaded_by uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_versions_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT document_versions_number_key UNIQUE (org_id, document_id, version_no),
  CONSTRAINT document_versions_document_id_fkey FOREIGN KEY (org_id, document_id)
    REFERENCES documents (org_id, id) ON DELETE CASCADE,
  CONSTRAINT document_versions_uploaded_by_fkey FOREIGN KEY (org_id, uploaded_by)
    REFERENCES users (org_id, id) ON DELETE SET NULL (uploaded_by)
);

-- Row-level security, exactly as on the other tenant tables (20261205100000_tenancy.sql).
ALTER TABLE document_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_folders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON document_folders TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON document_folders TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON documents TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON documents TO staffhub_platform USING (true) WITH CHECK (true);

ALTER TABLE document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON document_versions TO staffhub_app
  USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()));
CREATE POLICY platform_access ON document_versions TO staffhub_platform USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE
  ON document_folders, documents, document_versions TO staffhub_app;
GRANT SELECT ON document_folders, documents, document_versions TO staffhub_platform;

-- migrate:down

DROP TABLE document_versions;
DROP TABLE documents;
DROP TABLE document_folders;
