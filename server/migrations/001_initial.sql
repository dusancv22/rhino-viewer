CREATE TABLE owners (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  id_hash text PRIMARY KEY,
  data jsonb NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE projects (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE revisions (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  number integer NOT NULL CHECK (number > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  manifest jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  UNIQUE(project_id, number),
  CHECK (status <> 'published' OR (manifest IS NOT NULL AND published_at IS NOT NULL))
);
CREATE TABLE assets (
  id uuid PRIMARY KEY,
  revision_id uuid NOT NULL REFERENCES revisions(id) ON DELETE CASCADE,
  storage_key uuid NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('model', 'rendering')),
  mime_type text NOT NULL,
  byte_size bigint,
  checksum text,
  state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading', 'ready')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX asset_revision ON assets(revision_id);
CREATE TABLE share_links (
  id uuid PRIMARY KEY,
  revision_id uuid NOT NULL REFERENCES revisions(id),
  token_hash text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX share_revision ON share_links(revision_id);
