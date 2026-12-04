export type InventoryItem = {
	id: string;
	name: string;
	quantity: number | null;
	inStock: boolean;
	category: string[];
	location: string;
	description: string;
	image: string;
	images: string[];
};

export type InventoryResponse = {
	items: InventoryItem[];
	source: 'monday' | 'd1';
	syncedAt: string;
};

export const conditions = ['Not assessed', 'Good', 'Needs maintenance', 'Out of service'];
export const toolRequest = 'Tool & Materials Requests(Repairs & Restock)';
export const requestStatuses = ['Open', 'Completed', 'Archived'];
export const requestCategories = [toolRequest, 'Snack Requests'];
export type InventoryChoice = Pick<InventoryItem, 'id' | 'name' | 'location'>;
export function choiceLabel(item: InventoryChoice) {
	return [item.name, item.location, item.id].filter(Boolean).join(' · ');
}
export type InventoryRequest = {
	id: string;
	type: string;
	description: string;
	date: string;
	itemId: string;
	tracking?: {
		status: string;
		version: number;
		notes: { author: string; date: string; text: string }[];
	};
};
