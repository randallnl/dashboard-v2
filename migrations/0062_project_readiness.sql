CREATE TABLE project_readiness_exclusions (
 project_id TEXT NOT NULL,
 requirement TEXT NOT NULL,
 member_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(project_id,requirement)
);
