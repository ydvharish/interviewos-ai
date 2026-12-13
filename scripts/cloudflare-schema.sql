CREATE TABLE IF NOT EXISTS edge_users (
 id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, name TEXT NOT NULL, verifier TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS edge_tokens (
 digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES edge_users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS edge_token_expiry ON edge_tokens(expires);
CREATE TABLE IF NOT EXISTS edge_sessions (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES edge_users(id) ON DELETE CASCADE,
 status TEXT NOT NULL, created INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS edge_history ON edge_sessions(owner,created);
CREATE UNIQUE INDEX IF NOT EXISTS edge_one_active ON edge_sessions(owner) WHERE status IN ('paused','active');
CREATE TABLE IF NOT EXISTS edge_rates (key TEXT PRIMARY KEY, used INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS edge_rate_expiry ON edge_rates(expires);
