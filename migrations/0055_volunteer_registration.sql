CREATE TABLE volunteer_registrations (
 email TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 task_id TEXT NOT NULL DEFAULT '',
 expires_at TEXT NOT NULL,
 claimed_at TEXT
);
CREATE INDEX volunteer_registrations_expiry ON volunteer_registrations(expires_at);
