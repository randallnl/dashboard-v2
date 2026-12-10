ALTER TABLE retail_activity ADD COLUMN actor_label TEXT NOT NULL DEFAULT '';
ALTER TABLE colab_checkins ADD COLUMN actor_label TEXT NOT NULL DEFAULT '';

-- Old checklist and instruction events already identify some members.
UPDATE retail_activity SET actor_label = COALESCE(
 (SELECT preferred_name FROM member_directory WHERE id = retail_activity.member_id), ''
) WHERE member_id <> '';

-- Populated and cleared inside the same D1 batch as each attributed retail write.
CREATE TABLE retail_activity_actor (
 id INTEGER PRIMARY KEY CHECK (id = 1),
 label TEXT NOT NULL
);
CREATE TRIGGER retail_activity_capture_actor AFTER INSERT ON retail_activity
WHEN EXISTS (SELECT 1 FROM retail_activity_actor WHERE id = 1) BEGIN
 UPDATE retail_activity SET actor_label = (SELECT label FROM retail_activity_actor WHERE id = 1)
 WHERE id = NEW.id;
END;
