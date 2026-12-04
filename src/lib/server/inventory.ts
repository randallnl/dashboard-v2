import type { InventoryItem, InventoryResponse } from '$lib/inventory';

type InventoryRow = {
	id: string;
	name: string;
	quantity: number | null;
	in_stock: number;
	location: string;
	description: string;
	image: string;
	categories_json: string;
	images_json: string;
	synced_at: string;
};

export async function readInventory(db: D1Database): Promise<InventoryResponse> {
	const result = await db
		.prepare(
			`
      SELECT id, name, quantity, in_stock, location, description, image,
             categories_json, images_json, synced_at
      FROM inventory_items
      ORDER BY name COLLATE NOCASE
    `
		)
		.all<InventoryRow>();

	const items = result.results.map(rowToItem);
	const syncedAt = result.results.reduce(
		(latest, row) => (row.synced_at > latest ? row.synced_at : latest),
		''
	);

	return {
		items,
		source: 'd1',
		syncedAt: syncedAt || new Date(0).toISOString()
	};
}

function rowToItem(row: InventoryRow): InventoryItem {
	return {
		id: row.id,
		name: row.name,
		quantity: row.quantity,
		inStock: row.in_stock === 1,
		category: parseStringArray(row.categories_json),
		location: row.location,
		description: row.description,
		image: row.image,
		images: parseStringArray(row.images_json)
	};
}

function parseStringArray(value: string): string[] {
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed)
			? parsed.filter((entry): entry is string => typeof entry === 'string')
			: [];
	} catch {
		return [];
	}
}
