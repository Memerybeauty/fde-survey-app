import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS surveys (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'draft',
  step INTEGER NOT NULL DEFAULT 1,
  employee_no TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  supervisor TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  survey_date TEXT NOT NULL DEFAULT '',
  tools_json TEXT NOT NULL DEFAULT '[]',
  ai_tools_json TEXT NOT NULL DEFAULT '[]',
  models_json TEXT NOT NULL DEFAULT '[]',
  positioning TEXT NOT NULL DEFAULT '',
  duties_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  submitted_at TEXT,
  snapshot_json TEXT
);

CREATE TABLE IF NOT EXISTS survey_versions (
  version INTEGER PRIMARY KEY,
  survey_id TEXT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  submitted_at TEXT,
  reopened_at TEXT NOT NULL,
  snapshot_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  survey_id TEXT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  has_sop INTEGER NOT NULL DEFAULT 0,
  sop_type TEXT NOT NULL DEFAULT '',
  sop_name TEXT NOT NULL DEFAULT '',
  sop_steps TEXT NOT NULL DEFAULT '',
  freq_label TEXT NOT NULL DEFAULT '中频',
  freq_desc TEXT NOT NULL DEFAULT '',
  volatility TEXT NOT NULL DEFAULT '稳定',
  peak INTEGER NOT NULL DEFAULT 0,
  monthly_count REAL,
  minutes REAL,
  people REAL,
  standard_process INTEGER NOT NULL DEFAULT 1,
  participant TEXT NOT NULL DEFAULT '',
  biz_object TEXT NOT NULL DEFAULT '',
  systems TEXT NOT NULL DEFAULT '',
  data_used TEXT NOT NULL DEFAULT '',
  deliverable TEXT NOT NULL DEFAULT '',
  data_form TEXT NOT NULL DEFAULT 'export',
  sensitive INTEGER NOT NULL DEFAULT 0,
  included INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activities_survey ON activities(survey_id, seq);

CREATE TABLE IF NOT EXISTS requirements (
  id TEXT PRIMARY KEY,
  survey_id TEXT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  activity_id TEXT,
  form TEXT NOT NULL DEFAULT '',
  has_sop TEXT NOT NULL DEFAULT '',
  problem TEXT NOT NULL DEFAULT '',
  input TEXT NOT NULL DEFAULT '',
  output TEXT NOT NULL DEFAULT '',
  acceptance TEXT NOT NULL DEFAULT '',
  ref_case_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_requirements_survey ON requirements(survey_id, seq);
`;

export function openDatabase(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  try { db.exec('PRAGMA journal_mode = WAL;'); } catch { /* memory db */ }
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);
  if (!db.prepare('PRAGMA table_info(activities)').all().some(c => c.name === 'participant_department'))
    db.exec("ALTER TABLE activities ADD COLUMN participant_department TEXT NOT NULL DEFAULT ''");
  if (!db.prepare('PRAGMA table_info(requirements)').all().some(c => c.name === 'has_sop'))
    db.exec("ALTER TABLE requirements ADD COLUMN has_sop TEXT NOT NULL DEFAULT ''");
  return db;
}
