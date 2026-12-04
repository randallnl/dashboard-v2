CREATE TABLE inventory_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  quantity INTEGER,
  in_stock INTEGER NOT NULL CHECK (in_stock IN (0, 1)),
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  categories_json TEXT NOT NULL DEFAULT '[]',
  images_json TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT 'monday',
  source_updated_at TEXT,
  synced_at TEXT NOT NULL
);

CREATE INDEX inventory_items_name_idx ON inventory_items(name COLLATE NOCASE);
CREATE INDEX inventory_items_location_idx ON inventory_items(location COLLATE NOCASE);
CREATE INDEX inventory_items_stock_idx ON inventory_items(in_stock);

CREATE TABLE inventory_syncs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  item_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('running', 'complete', 'failed')),
  error_message TEXT
);
