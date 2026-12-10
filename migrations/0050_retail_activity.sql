CREATE TABLE retail_activity (
 id INTEGER PRIMARY KEY,
 title TEXT NOT NULL,
 vendor TEXT NOT NULL DEFAULT '',
 summary TEXT NOT NULL,
 member_id TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX retail_activity_recent ON retail_activity(created_at DESC,id DESC);

CREATE TRIGGER retail_intake_created AFTER INSERT ON retail_orders BEGIN
 INSERT INTO retail_activity(title,vendor,summary) VALUES(NEW.title,NEW.brand,'Created a retail intake.');
END;

CREATE TRIGGER retail_intake_updated AFTER UPDATE ON retail_orders
WHEN OLD.title <> NEW.title OR OLD.brand <> NEW.brand OR OLD.notes <> NEW.notes
 OR OLD.item_count <> NEW.item_count OR OLD.total <> NEW.total BEGIN
 INSERT INTO retail_activity(title,vendor,summary) VALUES(NEW.title,NEW.brand,'Updated retail intake details.');
END;

CREATE TRIGGER retail_intake_deleted AFTER DELETE ON retail_orders BEGIN
 INSERT INTO retail_activity(title,vendor,summary) VALUES(OLD.title,OLD.brand,'Removed a retail intake.');
END;

CREATE TRIGGER retail_step_changed AFTER UPDATE ON retail_order_steps
WHEN (OLD.completed_at='') <> (NEW.completed_at='') BEGIN
 INSERT INTO retail_activity(title,vendor,summary,member_id)
 SELECT title,brand,(CASE WHEN NEW.completed_at='' THEN 'Reopened' ELSE 'Completed' END)
 || ' the ' || CASE NEW.step_id WHEN 'received' THEN 'shipment check' WHEN 'shopify' THEN 'Shopify inventory'
 WHEN 'totally-tea' THEN 'Totally Tea inventory' WHEN 'labels' THEN 'pricing and labeling'
 WHEN 'display' THEN 'retail display' ELSE NEW.step_id END || ' step.', NEW.completed_by
 FROM retail_orders WHERE id=NEW.order_id;
END;

CREATE TRIGGER retail_shopify_product_added AFTER INSERT ON retail_order_products
WHEN NEW.source='shopify' BEGIN
 INSERT INTO retail_activity(title,vendor,summary)
 SELECT title,brand,'Added Shopify product: ' || NEW.name FROM retail_orders WHERE id=NEW.order_id;
END;

CREATE TRIGGER retail_shopify_product_matched AFTER UPDATE OF external_product_id ON retail_order_products
WHEN OLD.external_product_id='' AND NEW.external_product_id<>'' BEGIN
 INSERT INTO retail_activity(title,vendor,summary)
 SELECT title,brand,'Matched a Shopify product to Faire: ' || NEW.name FROM retail_orders WHERE id=NEW.order_id;
END;

CREATE TRIGGER retail_instruction_added AFTER INSERT ON retail_work_instructions BEGIN
 INSERT INTO retail_activity(title,summary,member_id)
 VALUES('Retail work instructions','Added a work instruction.',NEW.updated_by);
END;
CREATE TRIGGER retail_instruction_updated AFTER UPDATE ON retail_work_instructions
WHEN NEW.url<>OLD.url OR NEW.label<>OLD.label BEGIN
 INSERT INTO retail_activity(title,summary,member_id)
 VALUES('Retail work instructions','Updated a work instruction.',NEW.updated_by);
END;
CREATE TRIGGER retail_instruction_removed AFTER DELETE ON retail_work_instructions BEGIN
 INSERT INTO retail_activity(title,summary) VALUES('Retail work instructions','Removed a work instruction.');
END;
