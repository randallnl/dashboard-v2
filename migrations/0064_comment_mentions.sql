CREATE TABLE comment_mentions (
 comment_id TEXT NOT NULL REFERENCES project_event_comments(id) ON DELETE CASCADE,
 member_id TEXT NOT NULL,
 email_status TEXT NOT NULL DEFAULT 'pending' CHECK(email_status IN ('pending','sent','skipped')),
 attempts INTEGER NOT NULL DEFAULT 0,
 retry_at INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(comment_id,member_id)
);
CREATE INDEX comment_mentions_member ON comment_mentions(member_id,comment_id);
CREATE INDEX comment_mentions_queue ON comment_mentions(email_status,retry_at);
