CREATE TABLE vote_motion_archive (
 vote_key TEXT PRIMARY KEY,
 motion_json TEXT NOT NULL CHECK(json_valid(motion_json)),
 archived_by TEXT NOT NULL,
 archived_at TEXT NOT NULL
);
