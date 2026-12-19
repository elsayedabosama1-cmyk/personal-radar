-- PERSONAL RADAR — المخطط الأولي لقاعدة D1
-- كل الأوقات UTC بصيغة ISO-8601 نصية.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sources (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  key                   TEXT NOT NULL UNIQUE,
  name                  TEXT NOT NULL,
  platform              TEXT NOT NULL,              -- rss | website | youtube | telegram | facebook | instagram | tiktok | x
  kind                  TEXT NOT NULL,              -- feed | page | channel | search | profile
  url                   TEXT NOT NULL,
  homepage              TEXT,
  category              TEXT,
  scope                 TEXT NOT NULL DEFAULT 'egypt',   -- mahalla | gharbia | egypt | regional
  access                TEXT NOT NULL DEFAULT 'public',  -- public | public_preview | requires_key | requires_approval | unavailable
  status                TEXT NOT NULL DEFAULT 'active',  -- active | paused | error | needs_setup | limited
  interval_minutes      INTEGER NOT NULL DEFAULT 30,
  enabled               INTEGER NOT NULL DEFAULT 1,
  config_json           TEXT,
  last_run_at           TEXT,
  last_success_at       TEXT,
  last_error            TEXT,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  notes                 TEXT,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS collected_items (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id         INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  external_id       TEXT,
  url               TEXT NOT NULL,
  canonical_url     TEXT NOT NULL,
  title             TEXT NOT NULL,
  excerpt           TEXT,
  body              TEXT,
  author            TEXT,
  platform          TEXT NOT NULL,
  published_at      TEXT,
  collected_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  language          TEXT NOT NULL DEFAULT 'ar',
  content_hash      TEXT NOT NULL,
  title_hash        TEXT NOT NULL,
  engagement_json   TEXT,
  geo_scope         TEXT,                           -- mahalla | gharbia | egypt | other
  locations_json    TEXT,                           -- [{id,name,kind}]
  category          TEXT,
  topic_id          INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  processing_status TEXT NOT NULL DEFAULT 'pending', -- pending | assigned | skipped
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (canonical_url, content_hash)
);

CREATE TABLE IF NOT EXISTS topics (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  slug                TEXT NOT NULL UNIQUE,
  title               TEXT NOT NULL,
  summary             TEXT,
  category            TEXT,
  geo_scope           TEXT,
  primary_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  keywords_json       TEXT,
  item_count          INTEGER NOT NULL DEFAULT 0,
  source_count        INTEGER NOT NULL DEFAULT 0,
  first_seen_at       TEXT NOT NULL,
  last_activity_at    TEXT NOT NULL,
  trend_score         REAL NOT NULL DEFAULT 0,
  trend_state         TEXT NOT NULL DEFAULT 'monitoring', -- monitoring | rising | fast_growth | high_activity | declining
  sentiment_label     TEXT,                               -- مؤيد | معارض | قلق | غاضب | محايد | غير واضح
  sentiment_score     REAL,
  confidence          REAL NOT NULL DEFAULT 0.4,
  status              TEXT NOT NULL DEFAULT 'open',        -- open | merged | archived
  merged_into_id      INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS topic_items (
  topic_id   INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  item_id    INTEGER NOT NULL REFERENCES collected_items(id) ON DELETE CASCADE,
  similarity REAL NOT NULL DEFAULT 0,
  added_by   TEXT NOT NULL DEFAULT 'auto',   -- auto | manual
  added_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (topic_id, item_id)
);

CREATE TABLE IF NOT EXISTS locations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  aliases_json TEXT,                        -- ["...","..."]
  kind        TEXT NOT NULL DEFAULT 'district', -- governorate | district | village | street | facility | hospital | school | service | club | landmark
  parent_id   INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  governorate TEXT,
  lat         REAL,
  lon         REAL,
  scope       TEXT NOT NULL DEFAULT 'mahalla',  -- mahalla | gharbia | egypt
  active      INTEGER NOT NULL DEFAULT 1,
  needs_review INTEGER NOT NULL DEFAULT 1,
  notes       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (name, kind, scope)
);

CREATE TABLE IF NOT EXISTS entities (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  aliases_json TEXT,
  type         TEXT NOT NULL DEFAULT 'other', -- authority | company | club | hospital | school | person_public | other
  notes        TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (name, type)
);

CREATE TABLE IF NOT EXISTS trend_snapshots (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id        INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  captured_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  window_hours    INTEGER NOT NULL DEFAULT 24,
  signal_count    INTEGER NOT NULL DEFAULT 0,
  prev_signal_count INTEGER NOT NULL DEFAULT 0,
  source_count    INTEGER NOT NULL DEFAULT 0,
  velocity        REAL NOT NULL DEFAULT 0,
  acceleration    REAL NOT NULL DEFAULT 0,
  engagement_total INTEGER NOT NULL DEFAULT 0,
  geo_relevance   REAL NOT NULL DEFAULT 0,
  score           REAL NOT NULL DEFAULT 0,
  state           TEXT NOT NULL DEFAULT 'monitoring',
  components_json TEXT
);

CREATE TABLE IF NOT EXISTS alerts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id    INTEGER REFERENCES topics(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,     -- new_topic | surge | acceleration | development | claim_review
  severity    TEXT NOT NULL DEFAULT 'info', -- info | important | urgent
  title       TEXT NOT NULL,
  body        TEXT,
  dedupe_key  TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL DEFAULT 'pending', -- pending | sent | pending_config | read | dismissed
  channel     TEXT NOT NULL DEFAULT 'in_app',
  sent_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kind         TEXT NOT NULL,             -- morning | evening | manual
  period_start TEXT NOT NULL,
  period_end   TEXT NOT NULL,
  title        TEXT NOT NULL,
  body_md      TEXT NOT NULL,
  data_json    TEXT,
  channel      TEXT NOT NULL DEFAULT 'in_app',
  sent_at      TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS claim_checks (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id         INTEGER REFERENCES topics(id) ON DELETE CASCADE,
  item_id          INTEGER REFERENCES collected_items(id) ON DELETE SET NULL,
  claim_text       TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'needs_verification', -- confirmed | unverified | misleading | needs_verification
  confidence       REAL NOT NULL DEFAULT 0.3,
  reason           TEXT,
  evidence_json    TEXT,   -- [{title,url,source,published_at,note}]
  reviewer_note    TEXT,
  last_reviewed_at TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS user_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS collection_runs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id   INTEGER REFERENCES sources(id) ON DELETE CASCADE,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  status      TEXT NOT NULL DEFAULT 'running', -- running | ok | error | skipped
  items_found INTEGER NOT NULL DEFAULT 0,
  items_new   INTEGER NOT NULL DEFAULT 0,
  error       TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL,
  last_seen_at TEXT,
  revoked    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  ip        TEXT NOT NULL,
  ok        INTEGER NOT NULL DEFAULT 0,
  at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
