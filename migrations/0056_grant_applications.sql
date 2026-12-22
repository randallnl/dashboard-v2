CREATE TABLE grant_applications (
 id TEXT PRIMARY KEY,
 details TEXT NOT NULL CHECK(json_valid(details)),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE grant_outreach (
 id TEXT PRIMARY KEY,
 grant_id TEXT NOT NULL REFERENCES grant_applications(id),
 contact TEXT NOT NULL,
 contact_info TEXT NOT NULL DEFAULT '',
 contacted_on TEXT NOT NULL,
 channel TEXT NOT NULL,
 notes TEXT NOT NULL DEFAULT '',
 follow_up TEXT NOT NULL DEFAULT '',
 completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1)),
 recorded_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX grant_outreach_history ON grant_outreach(grant_id, contacted_on);
