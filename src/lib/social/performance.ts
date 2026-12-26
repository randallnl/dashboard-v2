export type FacebookPage = { id: string; name: string };
export type PerformanceRow = {
	id: string;
	caption: string;
	url: string;
	date: string;
	reach: number | null;
	views: number | null;
	reactions: number | null;
	comments: number | null;
	shares: number | null;
	saves: number | null;
	interactions: number | null;
};
export type PerformanceReport = {
	account: string;
	rows: PerformanceRow[];
	partial: boolean;
	fetchedAt: string;
};

export function sumKnown(values: (number | null)[]) {
	return values.length && values.every((v) => v !== null)
		? values.reduce<number>((sum, v) => sum + (v ?? 0), 0)
		: null;
}
