CREATE TABLE submission_project_links (
  group_id TEXT PRIMARY KEY NOT NULL,
  group_title TEXT NOT NULL,
  project_id TEXT NOT NULL
);
CREATE INDEX submission_links_by_project ON submission_project_links(project_id);
