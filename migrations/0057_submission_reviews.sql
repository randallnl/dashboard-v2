CREATE TABLE submission_reviews (
 id TEXT PRIMARY KEY,
 item_id TEXT NOT NULL,
 reviewer_id TEXT NOT NULL,
 reviewer_name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('note','decision')),
 body TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX submission_reviews_history ON submission_reviews(item_id,created_at);
