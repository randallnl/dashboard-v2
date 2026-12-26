CREATE TABLE project_tag_access (
 project_id TEXT NOT NULL,
 member_id TEXT NOT NULL,
 granted_by TEXT NOT NULL,
 granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (member_id, project_id)
);
CREATE INDEX project_tag_access_project ON project_tag_access(project_id);

-- Rebuilt from the project board independently of comment grants.
CREATE TABLE project_owner_access (
 project_id TEXT NOT NULL,
 member_id TEXT NOT NULL,
 PRIMARY KEY (member_id, project_id)
);
