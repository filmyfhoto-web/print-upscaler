-- NATTA AI DESIGN STUDIO — โครงสร้างฐานข้อมูลเริ่มต้น
-- ใช้ schema แยก (natta_studio) เพื่อไม่กระทบตารางของระบบ NATTA GROUP เดิม

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'employee')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assets (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('logo', 'image', 'font', 'reference', 'generated', 'icc')),
  name        TEXT NOT NULL DEFAULT '',
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  sha256      TEXT NOT NULL,
  width       INTEGER,
  height      INTEGER,
  font_family TEXT,
  font_weight INTEGER,
  font_style  TEXT,
  data        BYTEA NOT NULL,
  thumbnail   BYTEA,
  shared      BOOLEAN NOT NULL DEFAULT TRUE,
  owner_id    INTEGER REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted     BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS assets_kind_idx ON assets (kind) WHERE NOT deleted;
CREATE INDEX IF NOT EXISTS assets_sha_idx ON assets (sha256);

CREATE TABLE IF NOT EXISTS projects (
  id            TEXT PRIMARY KEY,
  job_no        TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'design'
                CHECK (status IN ('design', 'review', 'approved', 'waiting_production', 'producing', 'done')),
  note          TEXT NOT NULL DEFAULT '',
  document      JSONB NOT NULL,
  thumbnail     BYTEA,
  created_by    INTEGER REFERENCES users(id),
  updated_by    INTEGER REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted       BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS projects_updated_idx ON projects (updated_at DESC) WHERE NOT deleted;

CREATE TABLE IF NOT EXISTS project_revisions (
  id          SERIAL PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  document    JSONB NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_by  INTEGER REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS revisions_project_idx ON project_revisions (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS templates (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  document    JSONB NOT NULL,
  thumbnail   BYTEA,
  created_by  INTEGER REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted     BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS ai_usage (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id),
  provider    TEXT NOT NULL,
  operation   TEXT NOT NULL,
  model       TEXT NOT NULL DEFAULT '',
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  images      INTEGER NOT NULL DEFAULT 0,
  cost_usd    NUMERIC(12, 6) NOT NULL DEFAULT 0,
  ok          BOOLEAN NOT NULL DEFAULT TRUE,
  detail      TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON ai_usage (created_at);

CREATE TABLE IF NOT EXISTS job_counters (
  prefix  TEXT PRIMARY KEY,
  value   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id),
  action     TEXT NOT NULL,
  target     TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
