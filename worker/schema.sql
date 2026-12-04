-- D1 schema for the edge. Apply: bunx wrangler d1 execute qrl --remote --file worker/schema.sql
CREATE TABLE IF NOT EXISTS scans (
  id TEXT PRIMARY KEY,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  address TEXT,
  stage TEXT NOT NULL,
  score INTEGER NOT NULL,
  ms INTEGER,
  created_at INTEGER NOT NULL,
  result TEXT NOT NULL,
  country TEXT,
  referrer TEXT,
  client TEXT NOT NULL DEFAULT 'web',
  cache_hit INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS scans_host_created ON scans (host, port, created_at DESC);
CREATE INDEX IF NOT EXISTS scans_created ON scans (created_at);

CREATE TABLE IF NOT EXISTS failures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT,
  port INTEGER
);
CREATE INDEX IF NOT EXISTS failures_created ON failures (created_at);

CREATE TABLE IF NOT EXISTS opens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- One row per PDF report served (cache hits included; demo ids excluded).
CREATE TABLE IF NOT EXISTS downloads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS downloads_created ON downloads (created_at);

CREATE TABLE IF NOT EXISTS rate (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  host TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- One row per page view, counted by the page after it loads. No cookie, no address, no id; the
-- path is the view (never the host scanned or the share id). The metrics view reads visits per day.
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  path TEXT NOT NULL,
  locale TEXT NOT NULL,
  referrer TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  utm_term TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS visits_created_at ON visits (created_at);
