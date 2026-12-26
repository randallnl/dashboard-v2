import type { Member, ProjectEventRecord, Shift } from '$lib/types/domain';
import { describe, expect, it, vi } from 'vitest';
import { AuthRepository } from './auth-repository';
import { CalendarSubscriptionRepository } from './calendar-subscription-repository';
import { CommentRepository } from './comment-repository';
import { HostRepository } from './host-repository';
import { memberNames, MemberRepository } from './member-repository';
import { ProjectEventRepository } from './project-repository';
import { ShiftRepository } from './shift-repository';
import type { Database } from './types';
import { VolunteerRepository } from './volunteer-repository';
import { WorkTradeRepository } from './work-trade-repository';

function createDatabaseMock(options: { changes?: number; first?: unknown } = {}) {
	const bind = vi.fn();
	const run = vi.fn().mockResolvedValue({
		success: true,
		results: [],
		meta: { changes: options.changes ?? 1 }
	});
	const first = vi.fn().mockResolvedValue(options.first ?? null);
	const all = vi.fn().mockResolvedValue({ success: true, results: [], meta: { changes: 0 } });
	const raw = vi.fn().mockResolvedValue([]);
	const statement = { bind, run, first, all, raw } as D1PreparedStatement;
	bind.mockReturnValue(statement);
	const prepare = vi.fn().mockReturnValue(statement);
	const batch = vi.fn().mockResolvedValue([]);
	const db = { prepare, batch } as Database;

	return { db, statement, prepare, bind, run, first, all, raw, batch };
}

describe('AuthRepository', () => {
	it('inserts only the hashed login token and normalized metadata', async () => {
		const mock = createDatabaseMock();
		const repository = new AuthRepository(mock.db);

		await repository.createLoginToken({
			tokenHash: 'hashed-token',
			email: 'member@example.com',
			expiresAt: '2026-07-24T12:15:00.000Z'
		});

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('magic_login_tokens'));
		expect(mock.bind).toHaveBeenCalledWith(
			'hashed-token',
			'member@example.com',
			'2026-07-24T12:15:00.000Z'
		);
		expect(mock.run).toHaveBeenCalledOnce();
	});

	it('checks both unused state and expiration when reading a token', async () => {
		const mock = createDatabaseMock();
		const repository = new AuthRepository(mock.db);

		await repository.findValidLoginToken('hashed-token', '2026-07-24T12:00:00.000Z');

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining("used_at = ''"));
		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('expires_at > ?2'));
		expect(mock.bind).toHaveBeenCalledWith('hashed-token', '2026-07-24T12:00:00.000Z');
	});

	it('reports whether a single-use token was consumed', async () => {
		const successful = createDatabaseMock({ changes: 1 });
		const alreadyUsed = createDatabaseMock({ changes: 0 });

		await expect(
			new AuthRepository(successful.db).consumeLoginToken(
				'hashed-token',
				'2026-07-24T12:00:00.000Z'
			)
		).resolves.toBe(true);
		await expect(
			new AuthRepository(alreadyUsed.db).consumeLoginToken(
				'hashed-token',
				'2026-07-24T12:00:00.000Z'
			)
		).resolves.toBe(false);
	});

	it('stores view-as state against the authenticated session only', async () => {
		const mock = createDatabaseMock({ changes: 1 });
		const repository = new AuthRepository(mock.db);

		await expect(repository.setViewedMember('session-hash', 'member-2')).resolves.toBe(true);
		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('viewed_member_id = ?2'));
		expect(mock.bind).toHaveBeenCalledWith('session-hash', 'member-2');
	});
});

describe('CommentRepository', () => {
	it('stores comments with privacy-safe author and mention labels', async () => {
		const mock = createDatabaseMock();
		const repository = new CommentRepository(mock.db);

		await repository.create({
			id: 'comment-1',
			source: 'project',
			eventId: 'project-1',
			memberId: 'member-1',
			authorLabel: 'Alex M.',
			body: 'I can help with setup.',
			mentionLabels: ['Rae J.'],
			createdAt: '2026-07-26T21:30:00.000Z'
		});

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('project_event_comments'));
		expect(mock.bind).toHaveBeenCalledWith(
			'comment-1',
			'project',
			'project-1',
			'member-1',
			'Alex M.',
			'I can help with setup.',
			'["Rae J."]',
			'2026-07-26T21:30:00.000Z'
		);
	});

	it('upserts Monday updates with a stable external comment id', async () => {
		const mock = createDatabaseMock();
		const repository = new CommentRepository(mock.db);

		await repository.upsertMondayUpdate({
			updateId: 'update-42',
			source: 'community',
			eventId: 'event-1',
			creatorId: 'user-7',
			creatorName: 'Alex Morgan',
			body: 'The room is confirmed.',
			createdAt: '2026-07-27T14:00:00.000Z'
		});

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT(id) DO UPDATE'));
		expect(mock.bind).toHaveBeenCalledWith(
			'monday:update-42',
			'community',
			'event-1',
			'monday:user-7',
			'Alex Morgan',
			'The room is confirmed.',
			'2026-07-27T14:00:00.000Z'
		);
	});

	it('creates a system comment only once when an external upload is reprocessed', async () => {
		const mock = createDatabaseMock({ changes: 1 });
		const repository = new CommentRepository(mock.db);

		await expect(
			repository.createIfAbsent({
				id: 'drive-upload:dashboard:project:project-1:file-1',
				source: 'project',
				eventId: 'project-1',
				memberId: 'system:drive:dashboard',
				authorLabel: 'Project Drive',
				body: '1 file was added to the project Drive folder by Alex.',
				mentionLabels: [],
				createdAt: '2026-11-13T15:00:00.000Z'
			})
		).resolves.toBe(true);

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('INSERT OR IGNORE'));
		expect(mock.bind).toHaveBeenCalledWith(
			'drive-upload:dashboard:project:project-1:file-1',
			'project',
			'project-1',
			'system:drive:dashboard',
			'Project Drive',
			'1 file was added to the project Drive folder by Alex.',
			'[]',
			'2026-11-13T15:00:00.000Z'
		);
	});
});

describe('CalendarSubscriptionRepository', () => {
	it('stores one stable private subscription token per member', async () => {
		const mock = createDatabaseMock();
		await new CalendarSubscriptionRepository(mock.db).save('member-1', 'private-token');

		expect(mock.prepare).toHaveBeenCalledWith(
			expect.stringContaining('ON CONFLICT(member_id) DO UPDATE')
		);
		expect(mock.bind).toHaveBeenCalledWith('member-1', 'private-token');
		expect(mock.run).toHaveBeenCalledOnce();
	});

	it('resolves a calendar capability token to its member', async () => {
		const mock = createDatabaseMock({ first: { member_id: 'member-1' } });

		await expect(
			new CalendarSubscriptionRepository(mock.db).findMemberId('private-token')
		).resolves.toBe('member-1');
		expect(mock.bind).toHaveBeenCalledWith('private-token');
	});
});

describe('VolunteerRepository', () => {
	it('records an explicit volunteer role', async () => {
		const mock = createDatabaseMock();

		await new VolunteerRepository(mock.db).setVolunteer('project', 'project-1', 'member-1', true);

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT'));
		expect(mock.bind).toHaveBeenCalledWith('project', 'project-1', 'member-1', 'Signed up', 1);
		expect(mock.run).toHaveBeenCalledOnce();
	});

	it('clears volunteer status while retaining attendee membership', async () => {
		const mock = createDatabaseMock();

		await new VolunteerRepository(mock.db).setVolunteer('project', 'project-1', 'member-1', false);

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('excluded.status'));
		expect(mock.bind).toHaveBeenCalledWith('project', 'project-1', 'member-1', 'Attendee', 0);
	});
});

describe('HostRepository', () => {
	it('upserts a member host and records who made the change', async () => {
		const mock = createDatabaseMock();
		const repository = new HostRepository(mock.db);

		await expect(
			repository.upsert(
				'project',
				'project-1',
				'member-2',
				'Casey R.',
				'admin-1',
				'2026-07-26T22:00:00.000Z'
			)
		).resolves.toEqual({
			source: 'project',
			eventId: 'project-1',
			memberId: 'member-2',
			hostLabel: 'Casey R.',
			updatedAt: '2026-07-26T22:00:00.000Z'
		});
		expect(mock.prepare).toHaveBeenCalledWith(
			expect.stringContaining('ON CONFLICT(source, event_id) DO UPDATE')
		);
		expect(mock.bind).toHaveBeenCalledWith(
			'project',
			'project-1',
			'member-2',
			'Casey R.',
			'admin-1',
			'2026-07-26T22:00:00.000Z'
		);
	});
});

describe('MemberRepository', () => {
	it('splits names for predictive search and caches complete member data', async () => {
		expect(memberNames('Alex Morgan')).toEqual({ firstName: 'Alex', lastName: 'Morgan' });
		const mock = createDatabaseMock();
		const member: Member = {
			id: 'member-1',
			preferredName: 'Alex Morgan',
			membershipType: 'CoLab Member',
			email: 'alex@example.com',
			otherEmails: ['studio@example.com'],
			phone: '',
			businessName: '',
			website: '',
			socialMedia: '',
			creativeGroundUrl: '',
			artistDescription: '',
			artistPhotoUrl: '',
			artistBannerUrl: '',
			signUpDate: '2026-01-01'
		};

		await new MemberRepository(mock.db).upsert(member, '2026-07-26T22:30:00.000Z');

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT(id) DO UPDATE'));
		expect(mock.bind).toHaveBeenCalledWith(
			'member-1',
			'Alex Morgan',
			'Alex',
			'Morgan',
			'CoLab Member',
			'alex@example.com',
			'["studio@example.com"]',
			'',
			'',
			'',
			'',
			'',
			'',
			'',
			'',
			'2026-01-01',
			'2026-07-26T22:30:00.000Z'
		);
	});

	it('searches cached first, last, and preferred names in D1', async () => {
		const mock = createDatabaseMock();
		await new MemberRepository(mock.db).search(' Alex ', 10);
		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('first_name'));
		expect(mock.bind).toHaveBeenCalledWith('alex', 10);
	});
});

describe('ShiftRepository', () => {
	it('performs a complete idempotent upsert', async () => {
		const mock = createDatabaseMock();
		const repository = new ShiftRepository(mock.db);
		const shift: Shift = {
			id: 'shift-1',
			boardId: '8374554428',
			parentId: 'month-1',
			month: 'July',
			title: 'Studio shift',
			dateLabel: 'Jul 28',
			dateValue: '2026-07-28',
			timeLabel: '6pm-8pm',
			memberId: '',
			person: '',
			coveredBy: '',
			coverageStatus: 'Open',
			isCovered: false,
			tags: ['weekday'],
			syncedAt: '2026-07-24T12:00:00.000Z'
		};

		await repository.upsert(shift);

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT(id) DO UPDATE'));
		expect(mock.bind).toHaveBeenCalledWith(
			'shift-1',
			'8374554428',
			'month-1',
			'July',
			'Studio shift',
			'Jul 28',
			'2026-07-28',
			'6pm-8pm',
			'',
			'',
			'',
			'Open',
			0,
			'["weekday"]',
			'2026-07-24T12:00:00.000Z'
		);
	});

	it('claims only a shift that is still open', async () => {
		const claimed = createDatabaseMock({ changes: 1 });
		const unavailable = createDatabaseMock({ changes: 0 });

		await expect(
			new ShiftRepository(claimed.db).claimIfOpen(
				'shift-1',
				'member-1',
				'Alex M. | member-1',
				'2026-07-26T12:00:00.000Z'
			)
		).resolves.toBe(true);
		await expect(
			new ShiftRepository(unavailable.db).claimIfOpen(
				'shift-1',
				'member-2',
				'Casey R. | member-2',
				'2026-07-26T12:00:00.000Z'
			)
		).resolves.toBe(false);

		expect(claimed.prepare).toHaveBeenCalledWith(expect.stringContaining('is_covered = 0'));
	});
});

describe('ProjectEventRepository', () => {
	it('stores the normalized fields and complete JSON record', async () => {
		const mock = createDatabaseMock();
		const repository = new ProjectEventRepository(mock.db);
		const event: ProjectEventRecord = {
			id: 'event-1',
			source: 'project',
			title: 'Open studio',
			dateValue: '2026-08-01',
			endDateValue: '',
			status: 'Scheduled',
			location: 'CoLab',
			owner: 'Queerlective',
			adminOnly: false,
			record: { registrationUrl: 'https://example.com' },
			syncedAt: '2026-07-24T12:00:00.000Z'
		};

		await repository.upsert(event);

		expect(mock.prepare).toHaveBeenCalledWith(
			expect.stringContaining('ON CONFLICT(source, id) DO UPDATE')
		);
		expect(mock.bind).toHaveBeenCalledWith(
			'event-1',
			'project',
			'Open studio',
			'2026-08-01',
			'',
			'Scheduled',
			'CoLab',
			'Queerlective',
			0,
			'{"registrationUrl":"https://example.com"}',
			'2026-07-24T12:00:00.000Z'
		);
	});

	it('does not create dashboard activity for a location-only sync change', async () => {
		const mock = createDatabaseMock({
			first: {
				id: 'event-1',
				source: 'project',
				title: 'Open studio',
				date_value: '2026-08-01',
				end_date_value: '',
				status: 'Scheduled',
				location: 'Old location field',
				owner: 'Queerlective',
				admin_only: 0,
				record_json: '{}',
				synced_at: '2026-07-24T12:00:00.000Z'
			}
		});
		const repository = new ProjectEventRepository(mock.db);

		await repository.upsert({
			id: 'event-1',
			source: 'project',
			title: 'Open studio',
			dateValue: '2026-08-01',
			endDateValue: '',
			status: 'Scheduled',
			location: 'New location field',
			owner: 'Queerlective',
			adminOnly: false,
			record: {},
			syncedAt: '2026-07-24T12:30:00.000Z'
		});

		expect(
			mock.prepare.mock.calls.some(([query]) => String(query).includes('project_event_change_log'))
		).toBe(false);
	});

	it('applies search, date, and pagination filters in D1', async () => {
		const mock = createDatabaseMock();
		const repository = new ProjectEventRepository(mock.db);

		await repository.listPage(
			{
				source: 'project',
				status: 'Scheduled',
				fromDate: '2026-08-01',
				throughDate: '2026-08-31',
				search: ' Open Studio ',
				includeAdminOnly: true
			},
			2,
			20
		);

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('LIMIT ?8 OFFSET ?9'));
		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('instr(lower'));
		expect(mock.prepare).toHaveBeenCalledWith(
			expect.stringContaining("CASE WHEN date_value >= date('now') THEN 0 ELSE 1 END")
		);
		expect(mock.bind).toHaveBeenCalledWith(
			'project',
			'Scheduled',
			'2026-08-01',
			'2026-08-31',
			'open studio',
			1,
			'[]',
			20,
			20
		);
	});

	it('filters completed statuses before pagination and in the status summary', async () => {
		const mock = createDatabaseMock();
		await new ProjectEventRepository(mock.db).listPage({ source: 'project', hideCompleted: true });
		const excluded = expect.stringContaining('"did not attend","no!"');
		expect(mock.bind).toHaveBeenCalledWith('project', '', '', '', '', 0, excluded, 24, 0);
		expect(mock.bind).toHaveBeenCalledWith('project', '', '', '', '', 0, excluded);
		expect(
			mock.prepare.mock.calls.filter(([sql]) => String(sql).includes('lower(trim(status)) NOT IN'))
		).toHaveLength(3);
	});

	it('uses the requested safe project sort expression', async () => {
		const mock = createDatabaseMock();
		const repository = new ProjectEventRepository(mock.db);

		await repository.listPage({ sort: 'priority', includeAdminOnly: true });

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining("WHEN 'high' THEN 0"));
		expect(mock.prepare).toHaveBeenCalledWith(
			expect.stringContaining("json_extract(record_json, '$.priority')")
		);
	});
});

describe('WorkTradeRepository generation runs', () => {
	it('records the latest generation timestamp even when no summaries were created', async () => {
		const mock = createDatabaseMock();
		const repository = new WorkTradeRepository(mock.db);

		await repository.recordGeneration('2026-07', 'admin-1', 0, '2026-08-28T14:30:00.000Z');

		expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT(month)'));
		expect(mock.bind).toHaveBeenCalledWith('2026-07', '2026-08-28T14:30:00.000Z', 'admin-1', 0);
	});

	it('returns generation metadata for the member-facing empty state', async () => {
		const mock = createDatabaseMock({
			first: {
				month: '2026-07',
				generated_at: '2026-08-28T14:30:00.000Z',
				generated_by: 'admin-1',
				summaries_generated: 3
			}
		});

		await expect(new WorkTradeRepository(mock.db).findGeneration('2026-07')).resolves.toEqual({
			month: '2026-07',
			generatedAt: '2026-08-28T14:30:00.000Z',
			generatedBy: 'admin-1',
			summariesGenerated: 3
		});
	});
});

it('binds a large Givebutter snapshot as a single list and skips empty snapshots', async () => {
	const { GivebutterRepository } = await import('./givebutter-repository');
	const mock = createDatabaseMock();
	const repo = new GivebutterRepository(mock.db);
	expect(await repo.removeMissing([])).toBe(0);
	expect(mock.prepare).not.toHaveBeenCalled();
	const ids = Array.from({ length: 887 }, (_, i) => String(i));
	await repo.removeMissing(ids);
	expect(mock.prepare).toHaveBeenCalledWith(expect.stringContaining('json_each(?1)'));
	expect(mock.bind).toHaveBeenCalledWith(JSON.stringify(ids));
});
