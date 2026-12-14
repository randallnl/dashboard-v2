ALTER TABLE volunteer_tasks ADD COLUMN commitment TEXT NOT NULL DEFAULT '';
ALTER TABLE volunteer_tasks ADD COLUMN skills TEXT NOT NULL DEFAULT '';

CREATE TABLE volunteer_task_signups (
    project_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (project_id, task_id, member_id),
    FOREIGN KEY (project_id, task_id) REFERENCES volunteer_tasks(project_id, task_id) ON DELETE CASCADE
);
