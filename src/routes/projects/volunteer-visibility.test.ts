import { expect, it, vi } from 'vitest';
import { memberCapabilities } from '$lib/auth/capabilities';
import { load } from './+page.server';

it.each(['Volunteer', 'Retail Only Member', 'CoLab Only Membership'])(
	'serves approved summaries without loading the management workspace for %s',
	async (membershipType) => {
		const capabilities = memberCapabilities({ membershipType });
		const entry = {
			id: '123',
			title: 'Workshop',
			date_value: '',
			location: 'CoLab',
			status: 'Planning',
			description: 'Help set up'
		};
		const prepare = vi.fn(() => ({ all: async () => ({ results: [entry] }) }));
		const data = await load({
			parent: async () => ({
				session: {},
				member: { membershipType },
				viewerCapabilities: capabilities,
				capabilities
			}),
			platform: { env: { DB: { prepare } } }
		} as unknown as Parameters<typeof load>[0]);
		expect(data).toMatchObject({ manager: false, opportunities: [entry], projects: [] });
		expect(prepare).toHaveBeenCalledOnce();
		expect(prepare).toHaveBeenCalledWith(
			expect.stringContaining("WHERE source='project' AND open_to_volunteers=1")
		);
	}
);
