CREATE TABLE volunteer_tasks (
 project_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 description TEXT NOT NULL,
 PRIMARY KEY(project_id,task_id)
);

-- Project-level permission alone never authorizes publishing a task.
UPDATE project_event_records SET open_to_volunteers=0 WHERE open_to_volunteers=1;

CREATE VIEW eligible_volunteer_tasks AS
SELECT p.id AS project_id, json_extract(t.value,'$.id') AS task_id, p.title AS project_title,
 p.date_value, p.end_date_value, p.location,
 json_extract(t.value,'$.title') AS title, json_extract(t.value,'$.dueDate') AS due_date
FROM project_event_records p JOIN json_each(p.record_json,'$.tasks') t
WHERE p.source='project' AND COALESCE(json_extract(t.value,'$.completed'),0)=0
 AND COALESCE(json_extract(t.value,'$.completionDate'),'')=''
 AND lower(trim(COALESCE(json_extract(t.value,'$.status'),''))) NOT IN ('done','complete','completed','cancelled','canceled');

CREATE VIEW open_volunteer_tasks AS
SELECT t.*, v.description FROM volunteer_tasks v
JOIN eligible_volunteer_tasks t ON t.project_id=v.project_id AND t.task_id=v.task_id;

CREATE TRIGGER volunteer_task_added AFTER INSERT ON volunteer_tasks BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM open_volunteer_tasks WHERE project_id=NEW.project_id AND task_id=NEW.task_id)
 THEN RAISE(ABORT,'Task unavailable') END;
 UPDATE project_event_records SET open_to_volunteers=1 WHERE source='project' AND id=NEW.project_id;
END;

CREATE TRIGGER volunteer_task_removed AFTER DELETE ON volunteer_tasks BEGIN
 UPDATE project_event_records SET open_to_volunteers=EXISTS(SELECT 1 FROM volunteer_tasks WHERE project_id=OLD.project_id)
 WHERE source='project' AND id=OLD.project_id;
END;

CREATE TRIGGER volunteer_tasks_synced AFTER UPDATE OF record_json ON project_event_records
WHEN NEW.source='project' AND NEW.open_to_volunteers=1 BEGIN
 DELETE FROM volunteer_tasks WHERE project_id=NEW.id AND task_id NOT IN
 (SELECT task_id FROM open_volunteer_tasks WHERE project_id=NEW.id);
END;

CREATE TRIGGER volunteer_project_removed AFTER DELETE ON project_event_records
WHEN OLD.source='project' BEGIN
 DELETE FROM volunteer_tasks WHERE project_id=OLD.id;
END;
