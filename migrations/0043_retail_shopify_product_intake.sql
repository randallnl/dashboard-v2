ALTER TABLE retail_orders ADD COLUMN source TEXT NOT NULL DEFAULT 'faire';
ALTER TABLE retail_orders ADD COLUMN vendor_key TEXT NOT NULL DEFAULT '';
ALTER TABLE retail_orders ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

ALTER TABLE retail_order_products ADD COLUMN external_product_id TEXT NOT NULL DEFAULT '';
ALTER TABLE retail_order_products ADD COLUMN source TEXT NOT NULL DEFAULT 'faire';
ALTER TABLE retail_order_products ADD COLUMN product_created_at TEXT NOT NULL DEFAULT '';

UPDATE retail_orders
	SET vendor_key = lower(trim(brand)),
		updated_at = created_at
	WHERE vendor_key = '';

CREATE INDEX IF NOT EXISTS idx_retail_orders_vendor_key
	ON retail_orders (vendor_key, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_retail_order_products_external_product
	ON retail_order_products (external_product_id)
	WHERE external_product_id <> '';
