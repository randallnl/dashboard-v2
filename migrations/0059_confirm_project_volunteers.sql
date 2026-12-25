-- Legacy signups do not distinguish self-service from an explicit assignment.
ALTER TABLE event_volunteer_signups ADD COLUMN confirmed_assignment INTEGER NOT NULL DEFAULT 0
 CHECK (confirmed_assignment IN (0,1));
