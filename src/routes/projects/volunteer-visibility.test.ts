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
		const assignment = { id: '456', title: 'Private project', hosting: 1 };
		const prepare = vi.fn((sql: string) => ({
			bind: (id: string) => ({
				all: async () => ({
					results: sql.includes('FROM submission_project_links')
						? [{ id: 'abc', title: 'Market' }]
						: sql.includes('FROM open_volunteer_tasks')
							? [entry]
							: sql.includes('FROM project_event_hosts') && id === 'member'
								? [assignment]
								: []
				})
			})
		}));
		const data = await load({
			parent: async () => ({
				session: {},
				member: { id: 'member', membershipType },
				viewerCapabilities: capabilities,
				capabilities
			}),
			platform: { env: { DB: { prepare } } }
		} as unknown as Parameters<typeof load>[0]);
		expect(data).toMatchObject({
			manager: false,
			opportunities: [entry],
			assignments: [assignment],
			projects: []
		});
		expect(prepare).toHaveBeenCalledTimes(membershipType === 'CoLab Only Membership' ? 3 : 2);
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

it.each([
	[0, false, false, 'Volunteer'],
	[1, false, false, 'Volunteer'],
	[0, true, false, 'Volunteer'],
	[1, true, false, 'Volunteer'],
	[1, false, true, 'Volunteer'],
	[0, true, true, 'Volunteer'],
	[0, true, true, 'Key Holder'],
	[0, false, true, 'Key Holder']
] as const)(
	'checks volunteer detail access with open flag %i and assignment %s in preview %s for %s',
	async (open, assigned, preview, membershipType) => {
		const member = {
			id: 'member',
			membershipType,
			email: 'volunteer@example.org',
			otherEmails: []
		};
		const capabilities = memberCapabilities(member);
		const prepare = (sql: string) => ({
			bind: (memberId: string, projectId: string) => ({
				first: async () =>
					sql.includes('FROM project_email_addresses')
						? { inbox_token: 'mock-token' }
						: sql.includes('FROM event_volunteer_signups') &&
							  !sql.includes('FROM project_event_hosts')
							? assigned && memberId === '123' && projectId === 'member'
								? { 1: 1 }
								: null
							: sql.includes('FROM project_event_hosts') &&
								  sql.includes('FROM event_volunteer_signups') &&
								  assigned &&
								  memberId === 'member' &&
								  projectId === '123'
								? { 1: 1 }
								: sql.includes('FROM project_event_records')
									? {
											id: '123',
											source: 'project',
											admin_only: 1,
											open_to_volunteers: open,
											record_json: JSON.stringify({ tasks: [{ id: '5' }] })
										}
									: null,
				all: async () => ({
					results:
						sql.includes('FROM submission_project_links') && assigned
							? [{ id: 'abc', title: 'Market' }]
							: sql.includes('FROM open_volunteer_tasks')
								? [{ task_id: '5', description: 'Set up tables' }]
								: []
				})
			})
		});
		const result = details({
			parent: async () => ({
				session: {},
				member,
				capabilities,
				isViewingAs: preview,
				viewerCapabilities: preview ? memberCapabilities({ membershipType: 'Admin' }) : capabilities
			}),
			params: { source: 'project', id: '123' },
			platform: { env: { DB: { prepare } } }
		} as unknown as Parameters<typeof details>[0]);
		const tools = assigned || capabilities.canManageProjects;
		if (!open && !tools) await expect(result).rejects.toMatchObject({ status: 404 });
		else
			await expect(result).resolves.toMatchObject({
				canEdit: false,
				showProjectTools: tools,
				readOnly: preview,
				projectEmailForwarding: tools
					? { address: 'projects+mock-token@nhsolidarityecosystem.com' }
					: null,
				record: { id: '123', record: { tasks: [{ id: '5' }] } },
				submissionGroups:
					assigned && membershipType === 'Key Holder' ? [{ id: 'abc', title: 'Market' }] : [],
				volunteerTasks: open ? [{ task_id: '5' }] : []
			});
	}
);

it.each(['Admin', 'Key Holder'])(
	'loads community proposals alongside projects for %s',
	async (membershipType) => {
		const capabilities = memberCapabilities({ membershipType });
		const records = ['project', 'community'].map((source) => ({
			id: '1',
			source,
			title: source,
			status: 'Pending',
			record_json: '{}',
			date_value: '',
			location: ''
		}));
		const prepare = vi.fn((sql: string) => ({
			bind: (source: string) => ({
				all: async () => ({
					results: sql.includes('SELECT * FROM project_event_records')
						? records.filter((row) => !source || source === row.source)
						: []
				})
			})
		}));
		const data = await load({
			parent: async () => ({
				session: {},
				member: { id: 'member', membershipType },
				viewerCapabilities: capabilities,
				capabilities
			}),
			platform: { env: { DB: { prepare } } }
		} as unknown as Parameters<typeof load>[0]);
		expect(data).toMatchObject({
			manager: true,
			projects: [{ source: 'project' }, { source: 'community', status: 'Pending' }]
		});
	}
);
