CREATE TABLE colab_item_conditions (
  item_id TEXT PRIMARY KEY,
  condition TEXT NOT NULL
);
CREATE TABLE colab_request_links (
  activity_id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL
);
CREATE TABLE colab_quantity_edits (
  item_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires INTEGER NOT NULL
);
