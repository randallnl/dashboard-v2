import { isCommunityEvent } from '$lib/community-consent';
import { projectVolunteerTasks } from '$lib/server/volunteer-tasks';
import {
	CommentRepository,
	GivebutterRepository,
	HostRepository,
	MemberRepository,
	ProjectEventRepository,
	ProjectDriveRepository,
	QuickLinkRepository,
	ShopifyEventPostRepository,
	VolunteerRepository
} from '$lib/server/db';
import { attendeeEmails } from '$lib/server/monday/events';
import type { ProjectEventSource } from '$lib/types/domain';
import {
	assignedSubmissionGroups,
	canViewProjectTools,
	canViewProject
} from '$lib/server/project-access';
import { loadMemberContext, requireProjectManager } from '$lib/server/auth/member-context';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

const PROJECT_EMAIL_INBOX = 'projects@nhsolidarityecosystem.com';

function projectEmailAddress(token: string): string {
	const [localPart, domain] = PROJECT_EMAIL_INBOX.split('@');
	return `${localPart}+${token}@${domain}`;
}

async function projectEmailToken(
	db: D1Database,
	projectId: string,
	readOnly: boolean
): Promise<string> {
	const existing = await db
		.prepare(`SELECT inbox_token FROM project_email_addresses WHERE project_id = ?1 LIMIT 1`)
		.bind(projectId)
		.first<{ inbox_token: string }>();
	if (existing?.inbox_token) return existing.inbox_token;
	if (readOnly) return '';

	const now = new Date().toISOString();
	for (let attempt = 0; attempt < 3; attempt += 1) {
		await db
			.prepare(
				`INSERT OR IGNORE INTO project_email_addresses (
					project_id, inbox_token, created_at, updated_at
				) VALUES (?1, ?2, ?3, ?3)`
			)
			.bind(projectId, crypto.randomUUID(), now)
			.run();
		const created = await db
			.prepare(`SELECT inbox_token FROM project_email_addresses WHERE project_id = ?1 LIMIT 1`)
			.bind(projectId)
			.first<{ inbox_token: string }>();
		if (created?.inbox_token) return created.inbox_token;
	}
	error(500, 'Could not prepare the project email address.');
}

export const load: PageServerLoad = async ({ params, parent, platform }) => {
	const layout = await parent();
	if (!layout.session || !layout.member || !layout.capabilities || !layout.viewerCapabilities) {
		error(401, 'Authentication required');
	}
	if (params.source !== 'project' && params.source !== 'community') {
		error(404, 'Project or event not found');
	}
	const source = params.source as ProjectEventSource;
	const record = await new ProjectEventRepository(platform!.env.DB).findById(source, params.id);
	const canEdit =
		!layout.isViewingAs &&
		(source === 'project'
			? layout.viewerCapabilities.canManageProjects
			: layout.viewerCapabilities.isAdmin);
	const openProject = source === 'project' && record?.openToVolunteers;
	const db = platform!.env.DB;
	if (!record || !(await canViewProject(db, record, layout.member, layout.capabilities))) {
		error(404, 'Project or event not found');
	}
	if (layout.capabilities.isRetailOnly && isCommunityEvent(record)) {
		error(403, 'This event is not included with this membership.');
	}
	const volunteerTasks = openProject ? await projectVolunteerTasks(db, record.id) : [];
	const showProjectTools =
		source === 'project' &&
		(await canViewProjectTools(
			db,
			record.id,
			layout.member.id,
			layout.capabilities.canManageProjects
		));
	const projectEmailInboxToken = showProjectTools
		? await projectEmailToken(db, record.id, !!layout.isViewingAs)
		: '';
	const quickLinkIncluded =
		source === 'project' && canEdit
			? (await new QuickLinkRepository(db).listProjectIds()).includes(record.id)
			: false;
	const shopifyEventPost =
		source === 'project' && canEdit
			? await new ShopifyEventPostRepository(db).findByProjectId(record.id)
			: null;
	const host = await new HostRepository(db).find(record.source, record.id);
	const discord =
		source === 'project' && canEdit
			? await db
					.prepare(
						'SELECT guild_id,event_id,announcement_id FROM project_discord_events WHERE project_id=?'
					)
					.bind(record.id)
					.first<{ guild_id: string; event_id: string | null; announcement_id: string | null }>()
			: null;
	const memberRepository = new MemberRepository(db);
	const driveRepository = new ProjectDriveRepository(db);
	const [
		submissionGroups,
		hostMember,
		members,
		comments,
		participants,
		projectRecords,
		projectDriveFolder,
		projectDriveFiles
	] = await Promise.all([
		source === 'project' && layout.capabilities.isAdmin
			? db
					.prepare(
						'SELECT group_id AS id,group_title AS title FROM submission_project_links WHERE project_id=? ORDER BY group_title COLLATE NOCASE'
					)
					.bind(record.id)
					.all<{ id: string; title: string }>()
					.then((r) => r.results)
			: source === 'project' && (showProjectTools || host?.memberId === layout.member.id)
				? assignedSubmissionGroups(db, layout.member, record.id)
				: [],
		host?.memberId ? memberRepository.findById(host.memberId) : Promise.resolve(null),
		memberRepository.search('', 100),
		new CommentRepository(db).list(record.source, record.id),
		new VolunteerRepository(db).listParticipantsForEvent(record.source, record.id),
		source === 'project' && canEdit
			? new ProjectEventRepository(db).list({ source: 'project', includeAdminOnly: true })
			: Promise.resolve([]),
		source === 'project' ? driveRepository.findFolder(source, record.id) : Promise.resolve(null),
		source === 'project' ? driveRepository.listFiles(source, record.id) : Promise.resolve([])
	]);
	const projectStatusOptions = [
		...new Map(
			projectRecords
				.map((project) => project.status.trim())
				.filter(Boolean)
				.map((status) => [status.toLocaleLowerCase('en-US'), status] as const)
		).values()
	].sort((left, right) => left.localeCompare(right));
	const memberByEmail = new Map(
		members.flatMap((member) =>
			[member.email, ...member.otherEmails]
				.filter(Boolean)
				.map((email) => [email.trim().toLocaleLowerCase('en-US'), member] as const)
		)
	);
	const attendeeByMemberId = new Map(
		attendeeEmails(record.record.attendees).map((email) => {
			const member = memberByEmail.get(email.toLocaleLowerCase('en-US'));
			return [
				member?.id || `email:${email}`,
				{
					email,
					name: member?.preferredName || email,
					memberId: member?.id || '',
					role:
						member?.id && participants.get(member.id) === 'volunteer'
							? ('volunteer' as const)
							: ('attendee' as const)
				}
			] as const;
		})
	);
	for (const [memberId, role] of participants) {
		if (attendeeByMemberId.has(memberId)) continue;
		const member = members.find((candidate) => candidate.id === memberId);
		if (!member?.email) continue;
		attendeeByMemberId.set(memberId, {
			email: member.email,
			name: member.preferredName,
			memberId: member.id,
			role
		});
	}
	const attendees = [...attendeeByMemberId.values()];
	const memberEmails = new Set(
		[layout.member.email, ...layout.member.otherEmails]
			.filter(Boolean)
			.map((email) => email.trim().toLocaleLowerCase('en-US'))
	);
	const hasJoined =
		host?.memberId === layout.member.id ||
		participants.has(layout.member.id) ||
		attendees.some((attendee) => memberEmails.has(attendee.email.toLocaleLowerCase('en-US')));
	const campaignId =
		typeof record.record.campaignId === 'string' ? record.record.campaignId.trim() : '';
	const signups =
		layout.viewerCapabilities.isAdmin && campaignId
			? await new GivebutterRepository(platform!.env.DB).listByCampaign(campaignId)
			: [];
	const hidden = layout.viewerCapabilities.isAdmin
		? new Set<string>()
		: new Set(['organizerEmail', 'additionalDetails', 'mondayUrl', 'itemId', 'creationLog']);
	return {
		showProjectTools,
		submissionGroups,
		record: {
			...record,
			record: Object.fromEntries(Object.entries(record.record).filter(([key]) => !hidden.has(key)))
		},
		host,
		hostContact: hostMember
			? { email: hostMember.email, phone: hostMember.phone, name: hostMember.preferredName }
			: null,
		attendees,
		hasJoined,
		volunteerTasks,
		recentComments: comments.slice(-5).reverse(),
		signups,
		member: layout.member,
		capabilities: layout.capabilities,
		viewerCapabilities: layout.viewerCapabilities,
		isAdmin: layout.viewerCapabilities.isAdmin && !layout.isViewingAs,
		canEdit,
		isViewingAs: layout.isViewingAs,
		readOnly: layout.isViewingAs,
		quickLinkIncluded,
		shopifyEventPost,
		discordUrl: discord?.event_id
			? `https://discord.com/events/${discord.guild_id}/${discord.event_id}`
			: '',
		discordAnnounced: !!discord?.announcement_id,
		discordPending: !!discord && !discord.event_id,
		projectStatusOptions,
		projectDriveFolder,
		projectDriveFiles,
		projectEmailForwarding: projectEmailInboxToken
			? {
					address: projectEmailAddress(projectEmailInboxToken)
				}
			: null
	};
};

export const actions: Actions = {
	volunteerTask: async ({ locals, platform, params, request }) => {
		const env = platform!.env;
		const context = await loadMemberContext({ session: locals.session, env });
		requireProjectManager(context);
		if (params.source !== 'project') error(404);
		const form = await request.formData();
		const taskId = String(form.get('taskId') ?? '').trim();
		const description = String(form.get('description') ?? '').trim();
		const commitment = String(form.get('commitment') ?? '').trim();
		const skills = String(form.get('skills') ?? '').trim();
		if (!taskId) error(400, 'Choose a task.');
		if (form.get('action') === 'remove') {
			await env.DB.prepare('DELETE FROM volunteer_tasks WHERE project_id=? AND task_id=?')
				.bind(params.id, taskId)
				.run();
		} else {
			if (commitment.length > 150 || skills.length > 300)
				return fail(400, { message: 'Shorten the time commitment or skills.' });
			if (!description || description.length > 3000)
				return fail(400, { message: 'Describe the volunteer role in up to 3,000 characters.' });
			const result = await env.DB.prepare(
				`INSERT INTO volunteer_tasks (project_id,task_id,description,commitment,skills)
				SELECT project_id,task_id,?3,?4,?5 FROM eligible_volunteer_tasks
				WHERE project_id=?1 AND task_id=?2
				ON CONFLICT(project_id,task_id) DO UPDATE SET description=excluded.description,commitment=excluded.commitment,skills=excluded.skills`
			)
				.bind(params.id, taskId, description, commitment, skills)
				.run();
			if (!result.meta.changes) return fail(409, { message: 'This task is no longer available.' });
		}
		return { message: 'Volunteer listing saved.' };
	}
};
