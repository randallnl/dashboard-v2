import { expect, it, vi } from 'vitest';
import { mapProjectEvent } from '../monday/events';
import { syncOwnerAccess } from './owners';
import { syncEvents } from './sync';

it('resolves individual Monday owners without treating team names as members or exposing IDs in project data', async () => {
	const project = mapProjectEvent(
		{
			id: '42',
			name: 'Gallery',
			column_values: [
				{
					id: 'person',
					text: 'Alex, Team',
					value: null,
					persons_and_teams: [
						{ id: '98', kind: 'person' },
						{ id: '77', kind: 'team' }
					]
				}
			]
		},
		''
	);
	const request = vi.fn().mockResolvedValue({
		users: [
			{ id: '98', email: ' Alex@Example.org ' },
			{ id: '77', email: 'other@example.org' }
		]
	});
	const bind = vi.fn(),
		batch = vi.fn(),
		prepare = vi.fn(() => ({ bind }));
	const db = { prepare, batch } as unknown as D1Database;
	await syncOwnerAccess(db, { request }, [project]);
	expect(request).toHaveBeenCalledWith(expect.any(String), { ids: ['98'] });
	expect(bind).toHaveBeenCalledWith('[{"project":"42","email":"alex@example.org"}]');
	const upsert = vi.fn();
	await syncEvents({ list: async () => [project] }, { upsert });
	expect(upsert.mock.calls[0][0].record).not.toHaveProperty('_ownerIds');
	prepare.mockClear();
	await syncOwnerAccess(db, { request }, []);
	expect(prepare.mock.calls).toEqual([['DELETE FROM project_owner_access']]);
});
