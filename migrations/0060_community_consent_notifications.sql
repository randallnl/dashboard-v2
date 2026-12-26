-- NULL preserves the original deadline of pre-existing proposals. Empty means
-- notice delivery is still pending. Later Monday syncs leave this column alone.
ALTER TABLE project_event_records ADD COLUMN consent_started_at TEXT;
CREATE TRIGGER queue_community_consent AFTER INSERT ON project_event_records
WHEN NEW.source='community' AND lower(trim(NEW.status))='pending'
BEGIN
 UPDATE project_event_records SET consent_started_at=''
 WHERE source='community' AND id=NEW.id;
END;

CREATE TABLE community_consent_emails (
 event_id TEXT NOT NULL,
 member_id TEXT NOT NULL,
 reserved_at INTEGER NOT NULL,
 sent_at TEXT,
 PRIMARY KEY(event_id,member_id)
);
