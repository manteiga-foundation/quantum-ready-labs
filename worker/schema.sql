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
-- Every count on the metrics view and on its glass asks for one client ('web', or a study's rows):
-- without this each of them walked the whole table, studies included (11 December 2026).
CREATE INDEX IF NOT EXISTS scans_client_created ON scans (client, created_at);

-- Figures that cost many rows to count and change seldom (a study's populations, the glass of the
-- metrics view), with the moment they were counted: worker/src/kept.ts.
CREATE TABLE IF NOT EXISTS kept (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  at INTEGER NOT NULL
);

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

-- Requests for the whole-organization report (9 December 2026): the address someone left under a
-- finished result, the host the report starts from, the result it was made under, the language and
-- where the visit came from. A person prepares and sends the report; the edge sends nothing.
CREATE TABLE IF NOT EXISTS org_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  email TEXT NOT NULL,
  host TEXT NOT NULL,
  scan_id TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'en',
  country TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  utm_term TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS org_requests_created_at ON org_requests (created_at);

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

-- Conversions for Google Ads (4 December 2026): a scan an ad brought, one per page load (order id
-- scan-<the page load's random number>). Google's click identifiers only; nothing else about the
-- visitor beyond the keyword and the country. Rows past Google's 90-day click window are deleted
-- as new ones arrive. Exported behind Access from /api/metrics?conversions=csv|json.
CREATE TABLE IF NOT EXISTS conversions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  name TEXT NOT NULL,
  order_id TEXT NOT NULL,
  gclid TEXT NOT NULL DEFAULT '',
  gbraid TEXT NOT NULL DEFAULT '',
  wbraid TEXT NOT NULL DEFAULT '',
  utm_term TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  UNIQUE (name, order_id)
);
CREATE INDEX IF NOT EXISTS conversions_created_at ON conversions (created_at);
