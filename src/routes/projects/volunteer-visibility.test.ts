import { expect, it, vi } from 'vitest';
import { memberCapabilities } from '$lib/auth/capabilities';
import { load as details } from '../items/[source]/[id]/+page.server';
import { load as publicPage } from '../volunteer/+page.server';
import { load } from './+page.server';

it.each(['Volunteer', 'Retail Only Member', 'CoLab Only Membership'])(
	'serves approved summaries without loading the management workspace for %s',
	async (membershipType) => {
		const capabilities = memberCapabilities({ membershipType });
		const entry = {
			project_id: '123',
			task_id: '5',
			project_title: 'Workshop',
			title: 'Set up tables',
			date_value: '',
			location: 'CoLab',
			end_date_value: '',
			due_date: null,
			description: 'Help set up'
		};
		const prepare = vi.fn(() => ({ bind: () => ({ all: async () => ({ results: [entry] }) }) }));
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
		expect(prepare).toHaveBeenCalledWith(expect.stringContaining('FROM open_volunteer_tasks'));
	}
);

it('allows anonymous browsing of listings while requiring login for project details', async () => {
	const prepare = vi.fn(() => ({ bind: () => ({ all: async () => ({ results: [] }) }) }));
	const platform = { env: { DB: { prepare } } };
	expect(
		await publicPage({
			parent: async () => ({ member: null }),
			platform,
			setHeaders: vi.fn()
		} as unknown as Parameters<typeof publicPage>[0])
	).toEqual({ opportunities: [] });
	expect(prepare).toHaveBeenCalledWith(expect.stringContaining('FROM open_volunteer_tasks'));
	await expect(
		details({ parent: async () => ({ session: null }) } as unknown as Parameters<typeof details>[0])
	).rejects.toMatchObject({ status: 401 });
});

it.each([0, 1])('checks volunteer project detail access with open flag %i', async (open) => {
	const member = { membershipType: 'Volunteer', email: 'volunteer@example.org', otherEmails: [] };
	const capabilities = memberCapabilities(member);
	const prepare = (sql: string) => ({
		bind: () => ({
			first: async () =>
				sql.includes('FROM project_event_records')
					? {
							id: '123',
							source: 'project',
							admin_only: 1,
							open_to_volunteers: open,
							record_json: JSON.stringify({ tasks: [{ id: '5' }] })
						}
					: null,
			all: async () => ({
				results: sql.includes('FROM open_volunteer_tasks')
					? [{ task_id: '5', description: 'Set up tables' }]
					: []
			})
		})
	});
	const result = details({
		parent: async () => ({ session: {}, member, capabilities, viewerCapabilities: capabilities }),
		params: { source: 'project', id: '123' },
		platform: { env: { DB: { prepare } } }
	} as unknown as Parameters<typeof details>[0]);
	if (!open) await expect(result).rejects.toMatchObject({ status: 404 });
	else
		await expect(result).resolves.toMatchObject({
			canEdit: false,
			projectEmailForwarding: null,
			record: { id: '123', record: { tasks: [{ id: '5' }] } },
			volunteerTasks: [{ task_id: '5' }]
		});
});
