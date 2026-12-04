import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url, platform, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	const guest = url.searchParams.get('from') === 'kiosk';
	return { guest, editable: !guest && (platform?.env.INVENTORY_KIOSK_CODE?.length ?? 0) >= 16 };
};
