CREATE TABLE colab_request_tracking (
  activity_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('Open','Completed','Archived')),
  notes TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL
);
