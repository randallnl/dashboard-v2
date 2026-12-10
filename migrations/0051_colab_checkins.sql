CREATE TABLE colab_checkins (
 id INTEGER PRIMARY KEY,
 monday_item_id TEXT NOT NULL UNIQUE,
 summary TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX colab_checkins_recent ON colab_checkins(created_at DESC, id DESC);
