ALTER TABLE project_event_records ADD COLUMN open_to_volunteers INTEGER NOT NULL DEFAULT 0 CHECK (open_to_volunteers IN (0,1));
