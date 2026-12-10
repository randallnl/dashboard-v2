CREATE TABLE finance_reconciliation_activity (
	id INTEGER PRIMARY KEY,
	month TEXT NOT NULL,
	account_label TEXT NOT NULL,
	summary TEXT NOT NULL,
	member_id TEXT NOT NULL,
	created_at TEXT NOT NULL
);
CREATE INDEX finance_activity_by_date ON finance_reconciliation_activity(created_at DESC);
