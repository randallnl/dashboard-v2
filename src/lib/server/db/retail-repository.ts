import {
	RETAIL_STEPS,
	type RetailOrder,
	type RetailProduct,
	type RetailWorkInstruction
} from '$lib/retail/orders';
import type { Database } from './types';

type RetailOrderRow = Omit<RetailOrder, 'products' | 'steps'>;
type RetailProductRow = RetailProduct & { order_id: string; position: number };
type RetailWorkInstructionRow = {
	id: number;
	step_id: string;
	url: string;
	label: string;
	updated_by: string;
	updated_at: string;
};

export type ShopifyRetailProduct = {
	externalProductId: string;
	title: string;
	vendor: string;
	price: string;
	thumbnailUrl: string;
	createdAt: string;
};

export type ShopifyImportResult = {
	created: number;
	matchedFaire: number;
};

function normalizedVendorKey(value: string): string {
	return value
		.trim()
		.toLocaleLowerCase('en-US')
		.replaceAll(/[^a-z0-9]+/giu, ' ')
		.trim()
		.slice(0, 180);
}

function displayVendor(value: string): string {
	return value.trim().slice(0, 200) || 'Unassigned vendor';
}

function instructionFromRow(row: RetailWorkInstructionRow): RetailWorkInstruction {
	return {
		id: row.id,
		stepId: row.step_id,
		url: row.url,
		label: row.label,
		updatedBy: row.updated_by,
		updatedAt: row.updated_at
	};
}

export class RetailRepository {
	constructor(
		private readonly db: Database,
		private readonly actorLabel = ''
	) {}

	private async write(statement: D1PreparedStatement) {
		if (!this.actorLabel) return statement.run();
		const [result] = await this.writeBatch([statement]);
		return result;
	}

	private async writeBatch(statements: D1PreparedStatement[]) {
		if (!this.actorLabel) return this.db.batch(statements);
		const results = await this.db.batch([
			this.db
				.prepare('INSERT INTO retail_activity_actor(id,label) VALUES (1,?)')
				.bind(this.actorLabel),
			...statements,
			this.db.prepare('DELETE FROM retail_activity_actor WHERE id=1')
		]);
		return results.slice(1, -1);
	}
	async listInstructions(): Promise<RetailWorkInstruction[]> {
		const result = await this.db
			.prepare(
				`SELECT id, step_id, url, label, updated_by, updated_at
				 FROM retail_work_instructions
				 ORDER BY step_id ASC, id ASC`
			)
			.all<RetailWorkInstructionRow>();
		return result.results.map(instructionFromRow);
	}
	async setInstruction(input: {
		id?: number;
		stepId: string;
		url: string;
		label: string;
		updatedBy: string;
	}): Promise<void> {
		if (!input.url) {
			if (!input.id) return;
			await this.write(
				this.db
					.prepare('DELETE FROM retail_work_instructions WHERE id = ?1 AND step_id = ?2')
					.bind(input.id, input.stepId)
			);
			return;
		}
		if (input.id) {
			await this.write(
				this.db
					.prepare(
						`UPDATE retail_work_instructions
					 SET url = ?1, label = ?2, updated_by = ?3, updated_at = ?4
					 WHERE id = ?5 AND step_id = ?6`
					)
					.bind(
						input.url,
						input.label,
						input.updatedBy,
						new Date().toISOString(),
						input.id,
						input.stepId
					)
			);
			return;
		}
		await this.write(
			this.db
				.prepare(
					`INSERT INTO retail_work_instructions (step_id, url, label, updated_by, updated_at)
				 VALUES (?1, ?2, ?3, ?4, ?5)
				 ON CONFLICT(step_id, url) DO UPDATE SET
					label = excluded.label,
					updated_by = excluded.updated_by,
					updated_at = excluded.updated_at`
				)
				.bind(input.stepId, input.url, input.label, input.updatedBy, new Date().toISOString())
		);
	}
	async list(): Promise<RetailOrder[]> {
		const [orders, steps, products] = await Promise.all([
			this.db
				.prepare(
					`SELECT id, title, brand, source, vendor_key, item_count, total, order_number, notes,
						created_at, updated_at
					 FROM retail_orders
					 ORDER BY created_at DESC`
				)
				.all<RetailOrderRow>(),
			this.db
				.prepare('SELECT order_id, step_id, completed_at FROM retail_order_steps')
				.all<{ order_id: string; step_id: string; completed_at: string }>(),
			this.db
				.prepare(
					`SELECT order_id, position, name, quantity, unit_price, thumbnail_url, external_product_id,
						source, product_created_at
					 FROM retail_order_products
					 ORDER BY order_id, position`
				)
				.all<RetailProductRow>()
		]);
		return orders.results.map((order) => ({
			...order,
			products: products.results
				.filter((product) => product.order_id === order.id)
				.map((product) => ({
					position: product.position,
					name: product.name,
					quantity: product.quantity,
					unit_price: product.unit_price,
					thumbnail_url: product.thumbnail_url,
					external_product_id: product.external_product_id,
					source: product.source,
					product_created_at: product.product_created_at
				})),
			steps: Object.fromEntries(
				steps.results
					.filter((step) => step.order_id === order.id)
					.map((step) => [step.step_id, step.completed_at])
			)
		}));
	}
	async create(input: {
		title: string;
		orderNumber: string;
		notes: string;
		messageId?: string;
		source?: 'faire' | 'manual';
		brand?: string;
		itemCount?: number;
		total?: string;
		products?: RetailProduct[];
		enrich?: boolean;
	}): Promise<void> {
		const source = input.source ?? 'faire';
		const brand = input.brand ?? '';
		const vendorKey = normalizedVendorKey(brand);
		const key = input.orderNumber
			? `faire:${input.orderNumber.toUpperCase()}`
			: source === 'manual'
				? `manual:${input.messageId || crypto.randomUUID()}`
				: `email:${input.messageId || crypto.randomUUID()}`;
		const now = new Date().toISOString();
		const statements = [
			this.db
				.prepare(
					`INSERT OR IGNORE INTO retail_orders
					 (id, dedupe_key, title, brand, source, vendor_key, item_count, total, order_number, notes, created_at, updated_at)
					 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
				)
				.bind(
					crypto.randomUUID(),
					key,
					input.title,
					brand,
					source,
					vendorKey,
					input.itemCount ?? 0,
					input.total ?? '',
					input.orderNumber,
					input.notes,
					now,
					now
				),
			...RETAIL_STEPS.map((step) =>
				this.db
					.prepare(
						'INSERT OR IGNORE INTO retail_order_steps (order_id, step_id) SELECT id, ?1 FROM retail_orders WHERE dedupe_key = ?2'
					)
					.bind(step.id, key)
			)
		];
		if (input.enrich) {
			statements.push(
				this.db
					.prepare(
						`UPDATE retail_orders
						SET brand = CASE WHEN ?1 <> '' THEN ?1 ELSE brand END,
							vendor_key = CASE WHEN ?1 <> '' THEN ?2 ELSE vendor_key END,
							item_count = CASE WHEN ?3 > 0 THEN ?3 ELSE item_count END,
							total = CASE WHEN ?4 <> '' THEN ?4 ELSE total END,
							notes = CASE WHEN ?5 <> '' THEN ?5 ELSE notes END,
							updated_at = ?6
						WHERE dedupe_key = ?7`
					)
					.bind(brand, vendorKey, input.itemCount ?? 0, input.total ?? '', input.notes, now, key)
			);
		}
		if (input.products?.length) {
			statements.push(
				this.db
					.prepare(
						'DELETE FROM retail_order_products WHERE order_id = (SELECT id FROM retail_orders WHERE dedupe_key = ?1)'
					)
					.bind(key),
				...input.products.slice(0, 100).map((product, position) =>
					this.db
						.prepare(
							`INSERT INTO retail_order_products
							(order_id, position, name, quantity, unit_price, thumbnail_url, external_product_id, source, product_created_at)
							SELECT id, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 FROM retail_orders WHERE dedupe_key = ?9`
						)
						.bind(
							position,
							product.name.slice(0, 300),
							product.quantity,
							product.unit_price.slice(0, 40),
							product.thumbnail_url.slice(0, 2000),
							product.external_product_id ?? '',
							product.source ?? source,
							product.product_created_at ?? '',
							key
						)
				)
			);
		}
		await this.writeBatch(statements);
	}
	async update(input: {
		id: string;
		title: string;
		brand: string;
		notes: string;
	}): Promise<boolean> {
		const now = new Date().toISOString();
		const result = await this.write(
			this.db
				.prepare(
					`UPDATE retail_orders
				 SET title = ?1, brand = ?2, vendor_key = ?3, notes = ?4, updated_at = ?5
				 WHERE id = ?6`
				)
				.bind(
					input.title,
					input.brand,
					normalizedVendorKey(input.brand),
					input.notes,
					now,
					input.id
				)
		);
		return result.meta.changes > 0;
	}
	async removeProduct(orderId: string, position: number): Promise<boolean> {
		const [, result] = await this.writeBatch([
			this.db
				.prepare(
					`INSERT INTO retail_activity(title,vendor,summary)
				SELECT o.title,o.brand,'Removed product: ' || p.name FROM retail_order_products p
				JOIN retail_orders o ON o.id=p.order_id WHERE p.order_id=? AND p.position=?`
				)
				.bind(orderId, position),
			this.db
				.prepare('DELETE FROM retail_order_products WHERE order_id = ?1 AND position = ?2')
				.bind(orderId, position)
		]);
		return result.meta.changes > 0;
	}
	async knownShopifyProductIds(): Promise<Set<string>> {
		const result = await this.db
			.prepare(
				"SELECT external_product_id FROM retail_order_products WHERE external_product_id <> ''"
			)
			.all<{ external_product_id: string }>();
		return new Set(result.results.map((product) => product.external_product_id));
	}
	async addShopifyProducts(products: ShopifyRetailProduct[]): Promise<ShopifyImportResult> {
		let created = 0;
		let matchedFaire = 0;
		for (const product of products) {
			const linkedFaireProduct = await this.findUnlinkedFaireProduct(product);
			if (linkedFaireProduct) {
				const result = await this.write(
					this.db
						.prepare(
							`UPDATE retail_order_products
						 SET external_product_id = ?1,
							thumbnail_url = CASE WHEN ?2 <> '' THEN ?2 ELSE thumbnail_url END,
							product_created_at = ?3
						 WHERE order_id = ?4 AND position = ?5 AND external_product_id = ''`
						)
						.bind(
							product.externalProductId,
							product.thumbnailUrl,
							product.createdAt,
							linkedFaireProduct.order_id,
							linkedFaireProduct.position
						)
				);
				if (result.meta.changes > 0) {
					matchedFaire += 1;
					continue;
				}
			}
			const batch = await this.shopifyVendorBatch(product.vendor);
			const positionRow = await this.db
				.prepare(
					'SELECT COALESCE(MAX(position), -1) AS last_position FROM retail_order_products WHERE order_id = ?1'
				)
				.bind(batch.id)
				.first<{ last_position: number }>();
			const position = Number(positionRow?.last_position ?? -1) + 1;
			const result = await this.write(
				this.db
					.prepare(
						`INSERT OR IGNORE INTO retail_order_products
					(order_id, position, name, quantity, unit_price, thumbnail_url, external_product_id, source, product_created_at)
					VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, 'shopify', ?7)`
					)
					.bind(
						batch.id,
						position,
						product.title.slice(0, 300),
						product.price.slice(0, 40),
						product.thumbnailUrl.slice(0, 2000),
						product.externalProductId,
						product.createdAt
					)
			);
			created += result.meta.changes;
		}
		return { created, matchedFaire };
	}
	private async findUnlinkedFaireProduct(product: ShopifyRetailProduct): Promise<{
		order_id: string;
		position: number;
	} | null> {
		return await this.db
			.prepare(
				`SELECT products.order_id, products.position
				 FROM retail_order_products AS products
				 JOIN retail_orders AS orders ON orders.id = products.order_id
				 WHERE orders.source = 'faire'
					AND orders.vendor_key = ?1
					AND lower(trim(products.name)) = lower(trim(?2))
					AND products.external_product_id = ''
				 LIMIT 1`
			)
			.bind(normalizedVendorKey(product.vendor), product.title)
			.first<{ order_id: string; position: number }>();
	}
	private async shopifyVendorBatch(vendor: string): Promise<{ id: string }> {
		const brand = displayVendor(vendor);
		const vendorKey = normalizedVendorKey(brand);
		const dedupeKey = `shopify-vendor:${vendorKey || 'unassigned'}`;
		const now = new Date().toISOString();
		await this.write(
			this.db
				.prepare(
					`INSERT OR IGNORE INTO retail_orders
				(id, dedupe_key, title, brand, source, vendor_key, item_count, total, order_number, notes, created_at, updated_at)
				VALUES (?1, ?2, ?3, ?4, 'shopify', ?5, 0, '', '', ?6, ?7, ?7)`
				)
				.bind(
					crypto.randomUUID(),
					dedupeKey,
					`Shopify product intake — ${brand}`,
					brand,
					vendorKey,
					'New products imported from Shopify. Review the vendor grouping and remove anything that should not be processed here.',
					now
				)
		);
		for (const step of RETAIL_STEPS) {
			await this.write(
				this.db
					.prepare(
						`INSERT OR IGNORE INTO retail_order_steps (order_id, step_id)
					 SELECT id, ?1 FROM retail_orders WHERE dedupe_key = ?2`
					)
					.bind(step.id, dedupeKey)
			);
		}
		const batch = await this.db
			.prepare('SELECT id FROM retail_orders WHERE dedupe_key = ?1')
			.bind(dedupeKey)
			.first<{ id: string }>();
		if (!batch?.id) throw new Error('Could not create a Shopify retail intake batch.');
		return batch;
	}
	async setStep(id: string, step: string, complete: boolean, actor: string): Promise<boolean> {
		const result = await this.write(
			this.db
				.prepare(
					'UPDATE retail_order_steps SET completed_at = ?1, completed_by = ?2 WHERE order_id = ?3 AND step_id = ?4'
				)
				.bind(complete ? new Date().toISOString() : '', complete ? actor : '', id, step)
		);
		return result.meta.changes > 0;
	}
	async remove(id: string): Promise<boolean> {
		const result = await this.write(
			this.db.prepare('DELETE FROM retail_orders WHERE id = ?1').bind(id)
		);
		return result.meta.changes > 0;
	}
}
