<script lang="ts">
	import EventScheduleFields from '$lib/components/EventScheduleFields.svelte';
	import { eventTimeInput, withEventTime } from '$lib/event-time';
	import { enhance } from '$app/forms';
	import { page as currentPage } from '$app/state';
	import DiscordEventPublisher from '$lib/components/DiscordEventPublisher.svelte';
	import { projectPhotoPath, canDisplayProjectPhoto } from '$lib/project-photo';
	let savingPoster = $state(false);
	let posterMessage = $state('');
	async function selectPoster(id: string) {
		savingPoster = true;
		try {
			const response = await fetch(projectPhotoPath(data.record.id, id), { method: 'POST' });
			if (!response.ok) throw new Error();
			const { posterUrl, discordMessage } = await response.json() as { posterUrl: string; discordMessage: string };
			recordFields = { ...recordFields, posterUrl, selectedPosterFileId: id };
			posterMessage = ['Project poster saved.', discordMessage].filter(Boolean).join(' ');
		} catch { posterMessage = 'Could not save the poster. Please try again.'; }
		finally { savingPoster = false; }
	}
	import { resolve } from '$app/paths';
	import DataFreshness from '$lib/components/DataFreshness.svelte';
	import CollapsibleCommentText from '$lib/components/CollapsibleCommentText.svelte';
	import ItemComments from '$lib/components/ItemComments.svelte';
	import MemberPredictivePicker from '$lib/components/MemberPredictivePicker.svelte';
	import ProjectDashboardHeader from '$lib/components/ProjectDashboardHeader.svelte';
	import type {
		EventAttachment,
		ProjectDriveFile,
		ProjectDriveFolder,
		ProjectTask
	} from '$lib/types/domain';
	import { onMount } from 'svelte';
	import { rememberProject } from '$lib/project-workspace';
	import { untrack } from 'svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	$effect(() => {
		if (!data.isViewingAs && data.capabilities.canManageProjects) {
			rememberProject(data.member.id, data.record.source + ':' + data.record.id);
		}
	});

	type MemberOption = { id: string; label: string };
	type Attendee = (typeof data.attendees)[number];
	type UpdatedProjectRecord = {
		title: string;
		dateValue: string;
		endDateValue: string;
		status: string;
		location: string;
		record: Record<string, unknown>;
	};

	let host = $state(untrack(() => data.host));
	let hostContact = $state(untrack(() => data.hostContact));
	let hostSelection = $state<MemberOption | null>(null);
	let savingHost = $state(false);
	let hostMessage = $state('');
	let attendeeSelection = $state<MemberOption | null>(null);
	let attendees = $state(untrack(() => data.attendees));
	let hasJoined = $state(untrack(() => data.hasJoined));
	let attendeeRole = $state<'attendee' | 'volunteer'>('attendee');
	let savingAttendee = $state(false);
	let joiningProject = $state(false);
	let attendeeMessage = $state('');
	let attendeePickerKey = $state(0);
	let recordTitle = $state(untrack(() => data.record.title));
	let recordDate = $state(untrack(() => data.record.dateValue));
	let recordEndDate = $state(untrack(() => data.record.endDateValue));
	let recordStatus = $state(untrack(() => data.record.status));
	let recordLocation = $state(untrack(() => data.record.location));
	let recordFields = $state(untrack(() => ({ ...data.record.record })));
	let statusDraft = $state(untrack(() => recordStatus));
	let savingStatus = $state(false);
	let statusMessage = $state('');
	let editTitle = $state(untrack(() => recordTitle));
	function currentSchedule() {
		return {
			dateValue: recordDate,
			endDateValue: recordEndDate,
			startTime: eventTimeInput(recordFields.startAt),
			endTime: eventTimeInput(recordFields.endAt)
		};
	}

	function scheduleChanges(schedule: ReturnType<typeof currentSchedule>) {
		return {
			...schedule,
			startTime: schedule.startTime === eventTimeInput(recordFields.startAt)
				? undefined : schedule.dateValue ? schedule.startTime : '',
			endTime: schedule.endTime === eventTimeInput(recordFields.endAt)
				? undefined : schedule.endDateValue ? schedule.endTime : ''
		};
	}

	let editSchedule = $state(untrack(currentSchedule));
	let editStatus = $state(untrack(() => recordStatus));
	let editLocation = $state(untrack(() => recordLocation));
	let editDescription = $state(
		untrack(() => (typeof recordFields.description === 'string' ? recordFields.description : ''))
	);
	let editRegistrationUrl = $state(
		untrack(() => (typeof recordFields.registrationUrl === 'string' ? recordFields.registrationUrl : ''))
	);
	let savingDetails = $state(false);
	let editMessage = $state('');
	let editingDetails = $state(false);
	let editingDates = $state(false);
	let dateDraft = $state(untrack(currentSchedule));
	let savingDates = $state(false);
	let dateMessage = $state('');
	let pinnedUrls = $state<string[]>([]);
	let projectDriveFolder = $state<ProjectDriveFolder | null>(
		untrack(() => data.projectDriveFolder)
	);
	let projectDriveFiles = $state<ProjectDriveFile[]>(untrack(() => data.projectDriveFiles));
	let selectedProjectFiles = $state<File[]>([]);
	let projectFileInput = $state<HTMLInputElement>();
	let uploadingProjectFiles = $state(false);
	let preparingProjectDriveFolder = $state(false);
	let projectFileMessage = $state('');
	let projectFileUploadFailed = $state(false);
	let projectEmailForwardingMessage = $state('');
	const sections = [
		{ id: 'overview', label: 'Overview' },
		{ id: 'files', label: 'Files & links' },
		{ id: 'schedule', label: 'Schedule' },
		{ id: 'people', label: 'People' },
		{ id: 'comments', label: 'Comments' },
		{ id: 'activity', label: 'Activity' }
	];

	const entries = $derived(
		Object.entries(recordFields).filter(
			([key, value]) =>
				!['startAt', 'endAt', 'attendees', 'goal', 'category', 'strategicGoal', 'priority', 'selectedPosterFileId'].includes(key) &&
				typeof value === 'string' &&
				value
		) as Array<[string, string]>
	);
	const attachments = $derived(
		Array.isArray(recordFields.attachments) ? (recordFields.attachments as EventAttachment[]) : []
	);
	const projectHeaderPhotos = $derived.by(() => {
		const photos = [
			...attachments
				.filter((attachment) => attachment.isImage && Boolean(safeUrl(attachment.url)))
				.map((attachment) => ({
					name: attachment.name,
					url: safeUrl(attachment.url),
					thumbnailUrl: safeUrl(attachment.url)
				})),
			...projectDriveFiles
				.filter((file) => canDisplayProjectPhoto(file.mimeType) && Boolean(safeUrl(file.url)))
				.map((file) => ({
					name: file.name,
					url: safeUrl(file.url),
					thumbnailUrl: projectPhotoPath(data.record.id, file.id)
				}))
		];
		return [...new Map(photos.map((photo) => [photo.url, photo])).values()];
	});
	const visibleProjectHeaderPhotos = $derived(projectHeaderPhotos.slice(0, 2));
	const additionalProjectHeaderPhotos = $derived(
		Math.max(0, projectHeaderPhotos.length - visibleProjectHeaderPhotos.length)
	);
	const projectDriveFolderUrl = $derived(
		projectDriveFolder
			? `https://drive.google.com/drive/folders/${encodeURIComponent(projectDriveFolder.folderId)}`
			: ''
	);
	const projectEmailMailto = $derived(
		data.projectEmailForwarding
			? `mailto:${data.projectEmailForwarding.address}?subject=${encodeURIComponent(`Project email — ${recordTitle}`)}`
			: ''
	);
	let tasks = $state(
		untrack(() => (Array.isArray(recordFields.tasks) ? (recordFields.tasks as ProjectTask[]) : []))
	);
	let newTaskTitle = $state('');
	let newTaskStatus = $state('');
	let newTaskDueDate = $state('');
	let creatingTask = $state(false);
	let taskMessage = $state('');
	let taskCommentBodies = $state<Record<string, string>>({});
	let postingTaskComment = $state('');
	let completingTask = $state('');
	let quickLinkIncluded = $state(untrack(() => data.quickLinkIncluded));
	let savingQuickLink = $state(false);
	let quickLinkMessage = $state('');
	let shopifyEventPost = $state(untrack(() => data.shopifyEventPost));
	let savingShopifyEventPost = $state(false);
	let shopifyEventPostMessage = $state('');
	const quickLinkUrl = $derived(safeUrl(recordFields.registrationUrl));
	const publicEventDescription = $derived(field('description').trim());
	const publicLinkImageUrl = $derived(safeUrl(recordFields.posterUrl));
	const projectStatusOptions = $derived(
		[
			...new Map(
				[...data.projectStatusOptions, recordStatus]
					.map((status) => status.trim())
					.filter(Boolean)
					.map((status) => [status.toLocaleLowerCase('en-US'), status] as const)
			).values()
		].sort((left, right) => left.localeCompare(right))
	);
	const milestone = $derived.by(() => {
		const today = new Date().toISOString().slice(0, 10);
		const nextTask = tasks
			.filter((task) => !task.completed && task.dueDate && task.dueDate >= today)
			.sort((left, right) => left.dueDate.localeCompare(right.dueDate))[0];
		const candidates = [
			{ label: 'Next milestone', value: field('nextMilestone'), explicit: true },
			{ label: 'Deadline', value: field('deadline'), explicit: true },
			...(nextTask ? [{ label: nextTask.title, value: nextTask.dueDate, explicit: true }] : []),
			{ label: 'Project start', value: recordDate, at: field('startAt'), explicit: false },
			{ label: 'Project end', value: recordEndDate, at: field('endAt'), explicit: false }
		].filter((entry) => Boolean(entry.value));
		return candidates.find(({ value }) => value >= today) ?? candidates.at(-1) ?? null;
	});
	let recentComments = $derived(data.recentComments);
	const activity = $derived(
		[
			...recentComments.map((comment) => ({
				id: `comment-${comment.id}`,
				label: `${comment.authorLabel} commented`,
				detail: comment.body,
				at: comment.createdAt
			})),
			...(host?.updatedAt
				? [
						{
							id: 'host',
							label: 'Host assignment updated',
							detail: host.hostLabel,
							at: host.updatedAt
						}
					]
				: []),
			{
				id: 'sync',
				label: 'Project data synchronized',
				detail: 'Latest changes imported from Monday.',
				at: data.record.syncedAt
			}
		]
			.filter((item) => item.at)
			.sort((left, right) => right.at.localeCompare(left.at))
			.slice(0, 8)
	);

	onMount(() => {
		const stored = localStorage.getItem(`project-pins:${data.record.source}:${data.record.id}`);
		if (stored) {
			try {
				const parsed: unknown = JSON.parse(stored);
				if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'string')) {
					pinnedUrls = parsed;
				}
			} catch {
				// Ignore invalid legacy browser storage.
			}
		}
	});

	function selectProjectFiles(event: Event) {
		const selected = Array.from((event.currentTarget as HTMLInputElement).files ?? []);
		selectedProjectFiles = selected.slice(0, 10);
		projectFileUploadFailed = false;
		projectFileMessage = selected.length
			? selected.length > 10
				? 'Only the first 10 files are ready to upload.'
				: `${selected.length} ${selected.length === 1 ? 'file is' : 'files are'} ready to upload.`
			: '';
	}

	function clearSelectedProjectFiles() {
		selectedProjectFiles = [];
		if (projectFileInput) projectFileInput.value = '';
	}

	async function uploadProjectFiles() {
		if (!selectedProjectFiles.length || uploadingProjectFiles) return;
		uploadingProjectFiles = true;
		projectFileMessage = 'Creating the project folder and saving files to Drive…';
		projectFileUploadFailed = false;
		try {
			const body = new FormData();
			body.set('projectId', data.record.id);
			selectedProjectFiles.forEach((file) => body.append('files', file, file.name));
			const response = await fetch('/api/projects/files', { method: 'POST', body });
			const result = (await response.json()) as {
				folder?: ProjectDriveFolder;
				files?: ProjectDriveFile[];
				message?: string;
			};
			if (!response.ok || !result.folder || !result.files) {
				throw new Error(result.message || 'Could not save the files to Google Drive.');
			}
			projectDriveFolder = result.folder;
			projectDriveFiles = result.files;
			refreshProjectComments();
			clearSelectedProjectFiles();
			projectFileMessage = result.message || 'Files saved to the project Drive folder.';
		} catch (cause) {
			projectFileUploadFailed = true;
			projectFileMessage =
				cause instanceof Error ? cause.message : 'Could not save the files to Google Drive.';
		} finally {
			uploadingProjectFiles = false;
		}
	}

	async function prepareProjectDriveFolder() {
		if (preparingProjectDriveFolder) return;
		preparingProjectDriveFolder = true;
		projectFileUploadFailed = false;
		projectFileMessage = projectDriveFolder
			? 'Refreshing files from the project Drive folder…'
			: 'Creating the project Drive folder…';
		try {
			const body = new FormData();
			body.set('projectId', data.record.id);
			const response = await fetch('/api/projects/folder', { method: 'POST', body });
			const result = (await response.json()) as {
				folder?: ProjectDriveFolder;
				files?: ProjectDriveFile[];
				message?: string;
			};
			if (!response.ok || !result.folder || !result.files) {
				throw new Error(result.message || 'Could not prepare the project Drive folder.');
			}
			projectDriveFolder = result.folder;
			projectDriveFiles = result.files;
			projectFileMessage = result.message || 'Project Drive folder is ready.';
		} catch (cause) {
			projectFileUploadFailed = true;
			projectFileMessage =
				cause instanceof Error ? cause.message : 'Could not prepare the project Drive folder.';
		} finally {
			preparingProjectDriveFolder = false;
		}
	}

	async function copyProjectEmailAddress() {
		if (!data.projectEmailForwarding) return;
		try {
			await navigator.clipboard.writeText(data.projectEmailForwarding.address);
			projectEmailForwardingMessage = 'Project email address copied.';
		} catch {
			projectEmailForwardingMessage = 'Select and copy the project email address above.';
		}
	}

	function togglePin(url: string) {
		pinnedUrls = pinnedUrls.includes(url)
			? pinnedUrls.filter((candidate) => candidate !== url)
			: [...pinnedUrls, url];
		localStorage.setItem(
			`project-pins:${data.record.source}:${data.record.id}`,
			JSON.stringify(pinnedUrls)
		);
	}

	function confirmMonday(action: string, updatesMonday = true): boolean {
		return window.confirm(
			`${action} ${updatesMonday ? 'This will update the connected Monday record.' : 'This will update the dashboard calendar.'} Continue?`
		);
	}

	function label(key: string): string {
		return key
			.replace(/Url$/u, '')
			.replace(/([a-z])([A-Z])/gu, '$1 $2')
			.replace(/^./u, (character) => character.toUpperCase());
	}

	function field(key: string): string {
		const value = recordFields[key];
		return typeof value === 'string' ? value : '';
	}

	function safeUrl(value: unknown): string {
		if (typeof value !== 'string') return '';
		try {
			const url = new URL(value);
			return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
		} catch {
			return '';
		}
	}

	type DescriptionPart = { text: string; url?: string };

	function descriptionParts(value: string): DescriptionPart[] {
		const parts: DescriptionPart[] = [];
		const links = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+)/giu;
		let cursor = 0;

		for (const match of value.matchAll(links)) {
			const index = match.index ?? 0;
			if (index > cursor) parts.push({ text: value.slice(cursor, index) });

			const markdownLabel = match[1];
			let url = match[2] || match[3] || '';
			let punctuation = '';
			if (!markdownLabel) {
				const trailing = url.match(/[.,;:!?]+$/u)?.[0] ?? '';
				url = url.slice(0, url.length - trailing.length);
				punctuation = trailing;
			}
			const href = safeUrl(url);
			parts.push(
				href ? { text: markdownLabel || friendlyLinkLabel(href), url: href } : { text: url }
			);
			if (punctuation) parts.push({ text: punctuation });
			cursor = index + match[0].length;
		}

		if (cursor < value.length) parts.push({ text: value.slice(cursor) });
		return parts.length ? parts : [{ text: value }];
	}

	function friendlyLinkLabel(value: string): string {
		const url = new URL(value);
		const host = url.hostname.replace(/^www\./u, '');
		const finalPath = url.pathname.split('/').filter(Boolean).at(-1);
		let pathLabel = finalPath && finalPath.length <= 32 ? finalPath : '';
		try {
			pathLabel = decodeURIComponent(pathLabel);
		} catch {
			// Keep the encoded path when a source URL contains malformed escapes.
		}
		return pathLabel ? `${host} · ${pathLabel.replace(/[-_]+/gu, ' ')}` : host;
	}

	function imageUrl(value: unknown): string {
		const url = safeUrl(value);
		return url && /\.(?:avif|gif|jpe?g|png|webp)(?:\?.*)?$/iu.test(url) ? url : '';
	}

	function dateTimeLabel(value: string): string {
		if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
			const [year, month, day] = value.split('-').map(Number);
			const localDate = new Date(year, month - 1, day);
			return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(localDate);
		}
		const parsed = new Date(value);
		return Number.isNaN(parsed.getTime())
			? value
			: new Intl.DateTimeFormat('en-US', {
					dateStyle: 'medium',
					timeStyle: 'short'
				}).format(parsed);
	}

	function fileSizeLabel(byteSize: number): string {
		if (byteSize < 1024) return `${byteSize} B`;
		if (byteSize < 1024 * 1024) return `${Math.round(byteSize / 1024)} KB`;
		return `${(byteSize / (1024 * 1024)).toFixed(1)} MB`;
	}

	function driveFileTypeLabel(mimeType: string): string {
		const types: Record<string, string> = {
			'application/vnd.google-apps.document': 'Google Doc',
			'application/vnd.google-apps.spreadsheet': 'Google Sheet',
			'application/vnd.google-apps.presentation': 'Google Slides',
			'application/vnd.google-apps.shortcut': 'Google Drive shortcut',
			'application/vnd.google-apps.folder': 'Google Drive folder',
			'application/pdf': 'PDF'
		};
		return types[mimeType] || (mimeType.startsWith('image/') ? 'Image' : 'File');
	}

	async function addAttendee() {
		if (!attendeeSelection) {
			attendeeMessage = 'Type and choose a member from the suggestions.';
			return;
		}
		const roleLabel = attendeeRole === 'volunteer' ? 'a volunteer' : 'an attendee';
		if (
			!confirmMonday(
				`Add ${attendeeSelection.label} as ${roleLabel}?`,
				data.record.source === 'project'
			)
		)
			return;
		const member = attendeeSelection;
		savingAttendee = true;
		attendeeMessage = '';
		try {
			const response = await fetch('/api/admin/events/attendees', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					source: data.record.source,
					eventId: data.record.id,
					memberId: member.id,
					role: attendeeRole
				})
			});
			const result = (await response.json()) as {
				attendees?: string[];
				attendee?: Attendee;
				message?: string;
			};
			if (!response.ok) throw new Error(result.message || 'Could not add attendee.');
			if (result.attendee) {
				const existingIndex = attendees.findIndex(
					(attendee) => attendee.email === result.attendee?.email
				);
				attendees =
					existingIndex === -1
						? [...attendees, result.attendee]
						: attendees.map((attendee, index) =>
								index === existingIndex ? result.attendee! : attendee
							);
			}
			if (result.attendees)
				recordFields = { ...recordFields, attendees: result.attendees.join(', ') };
			attendeeSelection = null;
			attendeePickerKey += 1;
			attendeeMessage = result.message || 'Attendee added.';
		} catch (cause) {
			attendeeMessage = cause instanceof Error ? cause.message : 'Could not add attendee.';
		} finally {
			savingAttendee = false;
		}
	}

	async function joinProject() {
		const itemLabel = data.record.source === 'project' ? 'project' : 'event';
		if (
			!confirmMonday(
				`Add yourself to this ${itemLabel} and its calendar?`,
				data.record.source === 'project'
			)
		)
			return;
		joiningProject = true;
		attendeeMessage = '';
		try {
			const response = await fetch('/api/events/join', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ source: data.record.source, eventId: data.record.id })
			});
			const result = (await response.json()) as {
				attendees?: string[];
				attendee?: Attendee;
				message?: string;
			};
			if (!response.ok) throw new Error(result.message || `Could not add you to the ${itemLabel}.`);
			if (
				result.attendee &&
				!attendees.some((attendee) => attendee.email === result.attendee?.email)
			) {
				attendees = [...attendees, result.attendee];
			}
			if (result.attendees) {
				recordFields = { ...recordFields, attendees: result.attendees.join(', ') };
			}
			hasJoined = true;
			attendeeMessage = result.message || `You were added to the ${itemLabel}.`;
		} catch (cause) {
			attendeeMessage =
				cause instanceof Error ? cause.message : `Could not add you to the ${itemLabel}.`;
		} finally {
			joiningProject = false;
		}
	}

	async function saveHost() {
		if (!hostSelection) {
			hostMessage = 'Type and choose a member from the suggestions.';
			return;
		}
		if (!confirmMonday(`Assign ${hostSelection.label} as host?`)) return;
		const member = hostSelection;
		savingHost = true;
		const response = await fetch('/api/admin/events/host', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				source: data.record.source,
				eventId: data.record.id,
				memberId: member.id
			})
		});
		const result = (await response.json()) as {
			host?: typeof host;
			hostContact?: typeof hostContact;
			attendee?: Attendee | null;
			message?: string;
		};
		if (response.ok && result.host) {
			host = result.host;
			hostContact = result.hostContact ?? null;
			if (
				result.attendee &&
				!attendees.some((attendee) => attendee.email === result.attendee?.email)
			) {
				attendees = [...attendees, result.attendee];
				recordFields = {
					...recordFields,
					attendees: attendees.map((attendee) => attendee.email).join(', ')
				};
			}
			hostMessage = result.message || `Host changed to ${result.host.hostLabel}.`;
		} else {
			hostMessage = result.message || 'Could not change host.';
		}
		savingHost = false;
	}

	async function saveDetails() {
		if (!confirmMonday('Save these project details?')) return;
		savingDetails = true;
		editMessage = '';
		try {
			const response = await fetch('/api/admin/events/update', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					source: data.record.source,
					eventId: data.record.id,
					title: editTitle,
					...scheduleChanges(editSchedule),
					status: editStatus,
					location: editLocation,
					description: editDescription,
					registrationUrl: editRegistrationUrl
				})
			});
			const result = (await response.json()) as { record?: UpdatedProjectRecord; message?: string };
			if (!response.ok || !result.record) {
				throw new Error(result.message || 'Could not save changes.');
			}
			applySavedProjectRecord(result.record);
			editMessage = result.message || 'Changes saved.';
			editingDetails = false;
		} catch (cause) {
			editMessage = cause instanceof Error ? cause.message : 'Could not save changes.';
		} finally {
			savingDetails = false;
		}
	}

	function openProjectDetailsEditor() {
		if (!editingDetails) editSchedule = currentSchedule();
		editingDetails = true;
		document.getElementById('workspace-overview')?.scrollIntoView({
			behavior: 'smooth',
			block: 'start'
		});
	}

	function toggleDateEditing() {
		dateDraft = currentSchedule();
		dateMessage = '';
		editingDates = !editingDates;
	}

	async function saveDates() {
		const itemLabel = data.record.source === 'project' ? 'project' : 'event';
		if (data.record.source === 'community' && !dateDraft.dateValue) {
			dateMessage = 'An event date is required.';
			return;
		}
		if (dateDraft.endDateValue && !dateDraft.dateValue) {
			dateMessage = 'Add a start date before setting an end date.';
			return;
		}
		if (dateDraft.endDateValue && dateDraft.endDateValue < dateDraft.dateValue) {
			dateMessage = 'The end date cannot be before the start date.';
			return;
		}
		if (!confirmMonday(`Save ${itemLabel} dates and times?`)) return;
		savingDates = true;
		dateMessage = '';
		try {
			const response = await fetch('/api/admin/events/update', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					source: data.record.source,
					eventId: data.record.id,
					title: recordTitle,
					...scheduleChanges(dateDraft),
					status: recordStatus,
					location: recordLocation,
					description: field('description'),
					registrationUrl: field('registrationUrl')
				})
			});
			const result = (await response.json()) as { record?: UpdatedProjectRecord; message?: string };
			if (!response.ok || !result.record) {
				throw new Error(result.message || 'Could not save the schedule.');
			}
			applySavedProjectRecord(result.record);
			dateMessage = result.message || 'Schedule saved in Monday.';
			editingDates = false;
		} catch (cause) {
			dateMessage = cause instanceof Error ? cause.message : 'Could not save the schedule.';
		} finally {
			savingDates = false;
		}
	}

	function applySavedProjectRecord(record: UpdatedProjectRecord) {
		recordTitle = record.title;
		recordDate = record.dateValue;
		recordEndDate = record.endDateValue;
		recordStatus = record.status;
		recordLocation = record.location;
		recordFields = { ...recordFields, ...record.record };
		editTitle = record.title;
		editSchedule = currentSchedule();
		dateDraft = currentSchedule();
		editStatus = record.status;
		editLocation = record.location;
		editDescription =
			typeof record.record.description === 'string' ? record.record.description : '';
		editRegistrationUrl =
			typeof record.record.registrationUrl === 'string' ? record.record.registrationUrl : '';
		statusDraft = record.status;
	}

	async function saveStatus() {
		if (statusDraft === recordStatus || savingStatus) return;
		const statusLabel = statusDraft.trim() || 'Not set';
		if (!confirmMonday(`Change this project's status to “${statusLabel}”?`)) return;
		savingStatus = true;
		statusMessage = '';
		try {
			const response = await fetch('/api/admin/events/update', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					source: data.record.source,
					eventId: data.record.id,
					title: recordTitle,
					dateValue: recordDate,
					endDateValue: recordEndDate,
					status: statusDraft.trim(),
					location: recordLocation,
					description: field('description'),
					registrationUrl: field('registrationUrl')
				})
			});
			const result = (await response.json()) as { record?: UpdatedProjectRecord; message?: string };
			if (!response.ok || !result.record) {
				throw new Error(result.message || 'Could not change the project status.');
			}
			applySavedProjectRecord(result.record);
			statusMessage = result.message || 'Status updated in Monday.';
		} catch (cause) {
			statusMessage =
				cause instanceof Error ? cause.message : 'Could not change the project status.';
		} finally {
			savingStatus = false;
		}
	}

	function refreshProjectComments() {
		window.dispatchEvent(new CustomEvent('project-comments-changed', {
			detail: { source: data.record.source, eventId: data.record.id }
		}));
	}

	async function createTask() {
		if (!newTaskTitle.trim()) return;
		creatingTask = true;
		taskMessage = '';
		try {
			const response = await fetch('/api/projects/tasks', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					projectId: data.record.id,
					title: newTaskTitle,
					status: newTaskStatus,
					dueDate: newTaskDueDate
				})
			});
			const result = (await response.json()) as { task?: ProjectTask; message?: string };
			if (!response.ok || !result.task) {
				throw new Error(result.message || 'Could not create the task.');
			}
			tasks = [...tasks, result.task];
			newTaskTitle = '';
			newTaskStatus = '';
			newTaskDueDate = '';
			refreshProjectComments();
			taskMessage = result.message || 'Task created and confirmed by Monday.';
		} catch (cause) {
			taskMessage = cause instanceof Error ? cause.message : 'Could not create the task.';
		} finally {
			creatingTask = false;
		}
	}

	async function postTaskComment(task: ProjectTask) {
		const body = taskCommentBodies[task.id]?.trim() ?? '';
		if (!body) return;
		postingTaskComment = task.id;
		taskMessage = '';
		try {
			const response = await fetch('/api/projects/tasks/comments', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ projectId: data.record.id, taskId: task.id, body })
			});
			const result = (await response.json()) as {
				comment?: ProjectTask['comments'][number];
				message?: string;
			};
			if (!response.ok || !result.comment) {
				throw new Error(result.message || 'Could not post the task comment.');
			}
			const comment = result.comment;
			tasks = tasks.map((candidate) =>
				candidate.id === task.id
					? { ...candidate, comments: [...(candidate.comments ?? []), comment] }
					: candidate
			);
			taskCommentBodies = { ...taskCommentBodies, [task.id]: '' };
			refreshProjectComments();
			taskMessage = result.message || 'Comment confirmed by Monday.';
		} catch (cause) {
			taskMessage = cause instanceof Error ? cause.message : 'Could not post the task comment.';
		} finally {
			postingTaskComment = '';
		}
	}

	async function completeTask(task: ProjectTask) {
		if (task.completed || completingTask) return;
		if (!confirmMonday(`Mark “${task.title}” complete?`)) return;
		completingTask = task.id;
		taskMessage = '';
		try {
			const response = await fetch('/api/projects/tasks', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					source: data.record.source,
					projectId: data.record.id,
					taskId: task.id
				})
			});
			const result = (await response.json()) as { task?: ProjectTask; message?: string };
			if (!response.ok || !result.task)
				throw new Error(result.message || 'Could not complete task.');
			tasks = tasks.map((candidate) => (candidate.id === task.id ? result.task! : candidate));
			refreshProjectComments();
			taskMessage = result.message || 'Task completed and confirmed by Monday.';
		} catch (cause) {
			taskMessage = cause instanceof Error ? cause.message : 'Could not complete task.';
		} finally {
			completingTask = '';
		}
	}

	async function toggleQuickLink() {
		const included = !quickLinkIncluded;
		savingQuickLink = true;
		quickLinkMessage = '';
		try {
			const response = await fetch('/api/admin/quick-links', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ projectId: data.record.id, included })
			});
			const result = (await response.json()) as { message?: string };
			if (!response.ok) throw new Error(result.message || 'Could not update Queerlective links.');
			quickLinkIncluded = included;
			quickLinkMessage = included
				? quickLinkUrl
					? 'This project is now live on the Queerlective links page.'
					: 'This project is now visible on the Queerlective links page. Add a Registration Link in the project workspace to make it clickable.'
				: 'This project was removed from the Queerlective links page.';
		} catch (cause) {
			quickLinkMessage =
				cause instanceof Error ? cause.message : 'Could not update Queerlective links.';
		} finally {
			savingQuickLink = false;
		}
	}

	async function publishShopifyEventPost() {
		const action = shopifyEventPost ? 'Update the Shopify event post' : 'Create and publish a Shopify event post';
		if (!window.confirm(`${action} using the public-facing project details?`)) return;
		savingShopifyEventPost = true;
		shopifyEventPostMessage = '';
		try {
			const response = await fetch('/api/admin/shopify/event-posts', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ projectId: data.record.id })
			});
			const result = (await response.json()) as {
				post?: typeof shopifyEventPost;
				message?: string;
			};
			if (!response.ok || !result.post) {
				throw new Error(result.message || 'Could not save the Shopify event post.');
			}
			shopifyEventPost = result.post;
			shopifyEventPostMessage = result.message || 'Event post saved in Shopify.';
		} catch (cause) {
			shopifyEventPostMessage =
				cause instanceof Error ? cause.message : 'Could not save the Shopify event post.';
		} finally {
			savingShopifyEventPost = false;
		}
	}
</script>

<svelte:head><title>{recordTitle} · CoLab</title></svelte:head>

<ProjectDashboardHeader
	member={data.member}
	capabilities={data.capabilities}
	viewerCapabilities={data.viewerCapabilities}
	isViewingAs={data.isViewingAs}
	title={recordTitle}
/>

<main class="item-dashboard" id="main-content">
	<a href={resolve('/projects')}
		>← Back to projects</a
	>

	<div
		class="project-detail-rails"
		class:without-project-tools={!data.showProjectTools && !data.submissionGroups.length}
	>
		{#if data.showProjectTools || data.submissionGroups.length}
			<aside class="project-detail-rail project-detail-tools" aria-label="Project tools">
				{#if data.readOnly && data.showProjectTools && !data.projectEmailForwarding}
					<section class="project-email-forwarding">
						<p class="eyebrow">Email to project</p>
						<p>The address will be created when a team member opens this project outside preview.</p>
					</section>
				{:else if data.projectEmailForwarding}
					<section
						class="project-email-forwarding"
						aria-labelledby="project-email-forwarding-title"
					>
						<div>
							<p class="eyebrow">Email to project</p>
							<h3 id="project-email-forwarding-title">Forward email into this project</h3>
						</div>
						<p>
							Forward messages to <code>{data.projectEmailForwarding.address}</code>. Use any
							subject—the email body becomes a project comment and any file attachments are saved to
							this project’s shared Drive folder.
						</p>
						<div class="project-email-forwarding-actions">
							{#if projectEmailMailto && !data.readOnly}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
								<a href={projectEmailMailto}>Start an email</a>{/if}
							<button type="button" onclick={() => void copyProjectEmailAddress()}
								>Copy address</button
							>
						</div>
						<small>Keep this project-specific address within the project team.</small>
						{#if projectEmailForwardingMessage}<p role="status">
								{projectEmailForwardingMessage}
							</p>{/if}
					</section>
				{/if}
				{#if data.isAdmin || data.submissionGroups.length}
					<section class="project-drive-workspace" aria-label="Project submissions">
						<p class="eyebrow">Submissions</p>
						{#if data.isAdmin}
							{#each data.submissionGroups as group (group.id)}
								<a
									href={resolve(`/projects?tab=submissions&group=${encodeURIComponent(group.id)}`)}>Review {group.title} →</a
								>
							{/each}
							<div class="project-drive-workspace-actions">
								<a
									href={resolve(`/projects?tab=submissions&project=${encodeURIComponent(data.record.id)}`)}>Link a submission group</a
								>
							</div>
						{:else}
							{#each data.submissionGroups as group (group.id)}
								<a href={resolve(`/projects?tab=submissions&group=${encodeURIComponent(group.id)}`)}>View {group.title} →</a>
							{/each}
							<small>View only</small>
						{/if}
					</section>
				{/if}
				{#if data.showProjectTools}
				<section class="project-drive-workspace" aria-labelledby="project-drive-workspace-title">
					<div>
						<p class="eyebrow">Google Drive workspace</p>
						<h3 id="project-drive-workspace-title">
							{projectDriveFolder
								? projectDriveFolder.folderName
								: 'Create a shared project folder'}
						</h3>
						<p>
							{#if projectDriveFolder}
								Create Google Docs in the folder or add files there directly. This workspace
								refreshes from Drive every 15 minutes.
							{:else}
								Create a shared folder now so you can open it and start a Google Doc before
								uploading any files.
							{/if}
						</p>
					</div>
					<div class="project-drive-workspace-actions">
						{#if projectDriveFolderUrl}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a href={projectDriveFolderUrl} target="_blank" rel="noreferrer">Open folder ↗</a>
							<button
								type="button"
								class="secondary-action"
								onclick={() => void prepareProjectDriveFolder()}
								disabled={data.readOnly || preparingProjectDriveFolder}
								>{preparingProjectDriveFolder ? 'Refreshing…' : 'Refresh Drive files'}</button
							>
						{:else}
							<button
								type="button"
								onclick={() => void prepareProjectDriveFolder()}
								disabled={data.readOnly || preparingProjectDriveFolder}
								>{preparingProjectDriveFolder
									? 'Creating…'
									: 'Create Google Drive folder'}</button
							>
						{/if}
					</div>
					{#if projectFileMessage}<p
							class:error={projectFileUploadFailed}
							role={projectFileUploadFailed ? 'alert' : 'status'}
						>
							{projectFileMessage}
						</p>{/if}
				</section>
				{/if}
			</aside>
		{/if}

		<div class="project-detail-main">
			<header class="item-dashboard-heading">
				<div class="item-dashboard-heading-content">
					<div class="item-dashboard-hero-top">
						<div class="project-hero-summary">
							<p class="eyebrow">{data.record.source} dashboard</p>
							<div class="project-hero-title-row">
								<div class="project-hero-title-copy">
									<h1>{recordTitle}</h1>
									<p class="item-dashboard-date">{withEventTime(recordDate, field('startAt'))}</p>
								</div>
								{#if visibleProjectHeaderPhotos.length}
									<div
										class="project-header-photos"
										aria-label={`${projectHeaderPhotos.length} project photo${projectHeaderPhotos.length === 1 ? '' : 's'}`}
									>
										{#each visibleProjectHeaderPhotos as photo (photo.url)}
											<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
											<a href={photo.url} class="project-header-photo"
												target="_blank"
												rel="noreferrer"
												title={`Open ${photo.name}`}
											>
												<img src={photo.thumbnailUrl} alt={photo.name} />
											</a>
										{/each}
										{#if additionalProjectHeaderPhotos}
											<a
												class="project-header-photo-more"
												href="#workspace-files"
												aria-label={`View ${additionalProjectHeaderPhotos} more project photos`}
											>
												+{additionalProjectHeaderPhotos}
											</a>
										{/if}
									</div>
								{/if}
							</div>
						</div>
						{#if data.canEdit}
							<div class="project-hero-actions">
								<!-- eslint-disable svelte/no-navigation-without-resolve -->
								<a
									class="project-social-action"
									href={resolve('/social') +
										`?source=${data.record.source}&id=${encodeURIComponent(data.record.id)}`}
									>Create social draft →</a
								>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							</div>
						{/if}
					</div>
					{#if data.record.source === 'project'}
						<section class="public-link-reference" aria-labelledby="public-link-reference-title">
							<div class="public-link-reference-heading">
								<p class="eyebrow">Queerlective links</p>
								<h2 id="public-link-reference-title">Public-facing details</h2>
								<p>
									Check these exact values before publishing this project on Links or Shopify.
									Use Project details → Edit to change the event description.
								</p>
							</div>
							<div class="public-link-reference-preview">
								<div class="public-link-reference-image">
									<span>Image</span>
									{#if publicLinkImageUrl}
										<img src={publicLinkImageUrl} alt={`Public image for ${recordTitle}`} />
									{:else}
										<div class="public-link-reference-image-empty">No public image set</div>
									{/if}
								</div>
								<dl>
									<div>
										<dt>Title</dt>
										<dd>{recordTitle}</dd>
									</div>
								<div class="public-link-reference-description">
									<dt>Event description</dt>
									<dd>
										{#if publicEventDescription}
											{#each descriptionParts(publicEventDescription) as part, index (index)}
												{#if part.url}
													<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
													<a href={part.url} target="_blank" rel="noreferrer">{part.text}</a>
												{:else}
													{part.text}
												{/if}
											{/each}
										{:else}
											<span class="public-link-reference-missing">Not set</span>
										{/if}
									</dd>
								</div>
								<div>
									<dt>Registration link</dt>
										<dd>
											{#if quickLinkUrl}
												<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
												<a href={quickLinkUrl} target="_blank" rel="noreferrer">{quickLinkUrl}</a>
											{:else}
												<span class="public-link-reference-missing">Not set</span>
											{/if}
										</dd>
									</div>
								</dl>
							</div>
							<div class="public-link-reference-actions">
								{#if data.canEdit}
									<button
										type="button"
										class="project-quick-link-action"
										onclick={openProjectDetailsEditor}>Edit public details</button
									>
								{/if}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
								<a href={resolve('/links')} target="_blank" rel="noreferrer">Preview Links page ↗</a
								>
								<a
									href="https://queerlective.com/blogs/upcoming-events"
									target="_blank"
									rel="noreferrer">Preview events blog ↗</a
								>
								{#if data.canEdit}
									<button
										type="button"
										class:included={quickLinkIncluded}
										class="project-quick-link-action"
										onclick={toggleQuickLink}
										disabled={savingQuickLink}
									>
										{savingQuickLink
											? 'Saving…'
											: quickLinkIncluded
												? 'Remove from Queerlective links'
												: 'Add to Queerlective links'}
									</button>
									<button
										type="button"
										class="project-quick-link-action"
										onclick={publishShopifyEventPost}
										disabled={savingShopifyEventPost}
									>
										{savingShopifyEventPost
											? 'Saving…'
											: shopifyEventPost
												? 'Update Shopify event post'
												: 'Publish to Shopify events'}
									</button>
								{/if}
								{#if shopifyEventPost}
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
									<a href={shopifyEventPost.publicUrl} target="_blank" rel="noreferrer"
										>Open Shopify event post ↗</a
									>
								{/if}
								{#if data.canEdit && data.record.source === 'project'}
									{#key data.record.id}
										<div id="discord-publish"><DiscordEventPublisher projectId={data.record.id} startDate={recordDate}
											endDate={recordEndDate} location={recordLocation} existingUrl={data.discordUrl} pending={data.discordPending} hasPoster={!!publicLinkImageUrl || !!recordFields.selectedPosterFileId} alreadyAnnounced={data.discordAnnounced} /></div>
									{/key}
								{/if}
							</div>
							{#if quickLinkMessage}<p class="project-quick-link-message" role="status">
									{quickLinkMessage}
								</p>{/if}
							{#if shopifyEventPostMessage}<p class="project-quick-link-message" role="status">
									{shopifyEventPostMessage}
								</p>{/if}
						</section>
					{/if}
					<div class="project-pills item-dashboard-pills" aria-label="Project attributes">
						{#if recordStatus}
							<span class="project-pill pill-status">Status · {recordStatus}</span>
						{/if}
						{#if field('goal') || field('category')}
							<span class="project-pill pill-goal">
								Goal · {field('goal') || field('category')}
							</span>
						{/if}
						{#if recordLocation}
							<span class="project-pill pill-location">Location · {recordLocation}</span>
						{/if}
						{#if field('strategicGoal')}
							<span class="project-pill pill-strategic">
								Strategic goal · {field('strategicGoal')}
							</span>
						{/if}
						{#if field('priority')}
							<span class="project-pill pill-priority">Priority · {field('priority')}</span>
						{/if}
					</div>
					{#if data.canEdit && data.record.source === 'project'}
						<form
							class="project-status-editor"
							onsubmit={(event) => {
								event.preventDefault();
								void saveStatus();
							}}
						>
							<label>
								<span>Project status</span>
								<select bind:value={statusDraft} disabled={savingStatus}>
									<option value="">Not set</option>
									{#each projectStatusOptions as status (status)}
										<option value={status}>{status}</option>
									{/each}
								</select>
							</label>
							<button type="submit" disabled={savingStatus || statusDraft === recordStatus}>
								{savingStatus ? 'Saving…' : 'Update status'}
							</button>
						</form>
						{#if statusMessage}<p class="project-status-message" role="status">
								{statusMessage}
							</p>{/if}
					{/if}
				</div>
			</header>

			{#if milestone}
				<section class="next-milestone" aria-labelledby="next-milestone-title">
					<div>
						<p class="eyebrow">{milestone.explicit ? 'Next milestone' : 'Next project date'}</p>
						<h2 id="next-milestone-title">{milestone.label}</h2>
					</div>
					<strong>{withEventTime(dateTimeLabel(milestone.value), 'at' in milestone ? milestone.at : '')}</strong>
				</section>
			{/if}

			<nav class="workspace-tabs" aria-label="Project workspace">
				{#each sections as section (section.id)}
					<a href={`#workspace-${section.id}`}>{section.label}</a>
				{/each}
			</nav>

			<section class="item-dashboard-grid workspace-panel" id="workspace-overview">
				<article class:editing={editingDetails} class="inline-project-details">
					<div class="inline-editor-heading">
						<div>
							<p class="eyebrow">Project details</p>
							<h2>Overview</h2>
						</div>
						{#if data.canEdit}
							<button type="button" onclick={() => { editSchedule = currentSchedule(); editingDetails = !editingDetails; }}>
								{editingDetails ? 'Cancel' : 'Edit project details'}
							</button>
						{/if}
					</div>
					{#if editingDetails}
						<form
							class="inline-project-form"
							onsubmit={(event) => {
								event.preventDefault();
								void saveDetails();
							}}
						>
							<label
								><span>Title</span><input bind:value={editTitle} maxlength="255" required /></label
							>
							<EventScheduleFields project={data.record.source === 'project'} bind:schedule={editSchedule} />
							<div>
								<label>
									<span>Status</span>
									{#if data.record.source === 'project'}
										<select bind:value={editStatus}>
											<option value="">Not set</option>
											{#each projectStatusOptions as status (status)}
												<option value={status}>{status}</option>
											{/each}
										</select>
									{:else}
										<input bind:value={editStatus} />
									{/if}
								</label>
								{#if data.record.source === 'project'}
									<label><span>Location</span><input bind:value={editLocation} /></label>
								{/if}
							</div>
							<label>
								<span>Event description</span>
								<textarea bind:value={editDescription} rows="5" maxlength="10000"></textarea>
								<small>Shown on Queerlective Links and published Shopify event posts.</small>
							</label>
							{#if data.record.source === 'project'}
								<label>
									<span>Registration link</span>
									<input
										bind:value={editRegistrationUrl}
										type="url"
										placeholder="https://…"
									/>
									<small>Leave blank to remove the link.</small>
								</label>
							{/if}
							<div class="inline-editor-actions">
								<button type="submit" disabled={savingDetails}>
									{savingDetails ? 'Saving to Monday…' : 'Save changes'}
								</button>
								<button type="button" onclick={() => (editingDetails = false)}>Cancel</button>
							</div>
						</form>
					{:else}
						<dl class="event-extra-fields">
							<div>
								<dt>Host</dt>
								<dd>{host?.hostLabel || data.record.owner || 'Not assigned'}</dd>
							</div>
							{#if recordLocation}
								<div>
									<dt>Location</dt>
									<dd>{recordLocation}</dd>
								</div>
							{/if}
							{#each entries as [key, value] (key)}
								{#if !safeUrl(value)}
									<div class:description-field={key === 'description'}>
										<dt>{label(key)}</dt>
										<dd class:rich-description={key === 'description'}>
											{#if key === 'description'}
												{#each descriptionParts(value) as part, index (index)}
													{#if part.url}
														<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
														<a href={part.url} target="_blank" rel="noreferrer"
															>{part.text}<span aria-hidden="true"> ↗</span></a
														>
													{:else}{part.text}{/if}
												{/each}
											{:else}
												{String(value)}
											{/if}
										</dd>
									</div>
								{/if}
							{/each}
						</dl>
						{#if tasks.length}
							<div class="overview-task-preview">
								<div>
									<h3>Tasks</h3>
									<span
										>{tasks.filter((task) => task.completed).length}/{tasks.length} complete</span
									>
								</div>
								{#each [...tasks].filter((task) => !task.completed).slice(0, 4) as task (task.id)}
									<article>
										<span class="task-check" aria-hidden="true"></span>
										<div>
											<strong>{task.title}</strong>
											{#each data.volunteerTasks.filter((entry) => entry.task_id === task.id) as listing (listing.task_id)}
												<p><b>Volunteer task</b> · {listing.description}</p>
											{/each}
											<small>
												{task.dueDate
													? `Due ${dateTimeLabel(task.dueDate)}`
													: task.status || 'No due date'}
											</small>
											{#if task.comments?.length}
												<div class="overview-task-comment">
													<strong>{task.comments.at(-1)?.author}:</strong>
													<CollapsibleCommentText text={task.comments.at(-1)?.body ?? ''} />
												</div>
											{/if}
											{#if data.canEdit}
												<button
													class="task-complete-action"
													type="button"
													disabled={Boolean(completingTask)}
													onclick={() => completeTask(task)}
												>
													{completingTask === task.id ? 'Completing…' : 'Mark complete'}
												</button>
											{/if}
										</div>
									</article>
								{/each}
								<a class="workspace-action" href="#workspace-schedule">View all tasks</a>
							</div>
						{/if}
					{/if}
					{#if editMessage}<p role="status">{editMessage}</p>{/if}
				</article>
				<article>
					<div class="inline-editor-heading">
						<h2>At a glance</h2>
						{#if data.canEdit}
							<button type="button" onclick={toggleDateEditing}>
								{editingDates ? 'Cancel' : 'Edit dates & times'}
							</button>
						{/if}
					</div>
					{#if editingDates}
						<form
							class="inline-project-form project-dates-editor"
							onsubmit={(event) => {
								event.preventDefault();
								void saveDates();
							}}
						>
							<EventScheduleFields project={data.record.source === 'project'} bind:schedule={dateDraft} />
							<p class="date-editor-note">
								{data.record.source === 'project'
									? 'Leave both dates blank for an ongoing project without a fixed schedule.'
									: 'This date is used on the community calendar.'}
							</p>
							<div class="inline-editor-actions">
								<button type="submit" disabled={savingDates}>
									{savingDates ? 'Saving to Monday…' : 'Save dates & times'}
								</button>
								<button type="button" onclick={toggleDateEditing} disabled={savingDates}
									>Cancel</button
								>
							</div>
						</form>
					{:else}
						<dl class="event-extra-fields">
							<div>
								<dt>{data.record.source === 'project' ? 'Starts' : 'Date'}</dt>
								<dd>{recordDate ? withEventTime(dateTimeLabel(recordDate), field('startAt')) : 'Not scheduled'}</dd>
							</div>
							{#if recordEndDate}
								<div>
									<dt>Ends</dt>
									<dd>{withEventTime(dateTimeLabel(recordEndDate), field('endAt'))}</dd>
								</div>
							{/if}
							<div>
								<dt>People</dt>
								<dd>{attendees.length} attendees or volunteers</dd>
							</div>
							<div>
								<dt>Files</dt>
								<dd>{attachments.length + projectDriveFiles.length} files</dd>
							</div>
							{#if tasks.length}
								<div>
									<dt>Tasks</dt>
									<dd>
										{tasks.filter((task) => task.completed).length} of {tasks.length} completed
									</dd>
								</div>
							{/if}
						</dl>
					{/if}
					{#if dateMessage}<p class="project-date-message" role="status">{dateMessage}</p>{/if}
				</article>
			</section>

			<section class="workspace-panel workspace-card" id="workspace-files">
				<div class="card-heading">
					<div>
						<p class="eyebrow">Shared resources</p>
						<h2>Files and links</h2>
					</div>
					<span class="status-pill">{pinnedUrls.length} pinned</span>
				</div>
				{#if data.canEdit && data.record.source === 'project'}
					<form
						class="project-file-upload"
						onsubmit={(event) => {
							event.preventDefault();
							void uploadProjectFiles();
						}}
					>
						<div>
							<label for="project-file-input">Add files</label>
							<small>
								Images, documents, and other files save to this project's shared Drive folder · up
								to 25 MB each · 10 files at a time
							</small>
						</div>
						<input
							bind:this={projectFileInput}
							id="project-file-input"
							type="file"
							name="files"
							multiple
							disabled={uploadingProjectFiles}
							onchange={selectProjectFiles}
						/>
						{#if selectedProjectFiles.length}
							<ul class="project-file-selection" aria-label="Files ready to upload">
								{#each selectedProjectFiles as file (`${file.name}-${file.size}-${file.lastModified}`)}
									<li><span>{file.name}</span><small>{fileSizeLabel(file.size)}</small></li>
								{/each}
							</ul>
							<div class="project-file-actions">
								<button type="submit" disabled={uploadingProjectFiles}>
									{uploadingProjectFiles
										? 'Saving to Drive…'
										: `Upload ${selectedProjectFiles.length === 1 ? 'file' : 'files'}`}
								</button>
								<button
									type="button"
									class="secondary-action"
									onclick={clearSelectedProjectFiles}
									disabled={uploadingProjectFiles}>Cancel</button
								>
							</div>
						{/if}
					</form>
				{/if}
				{#if projectDriveFolder}
					<section class="project-drive-files" aria-labelledby="project-drive-files-title">
						<div class="project-drive-files-heading">
							<div>
								<p class="eyebrow">Project Drive</p>
								<h3 id="project-drive-files-title">Shared project files</h3>
							</div>
							{#if projectDriveFolderUrl}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
								<a href={projectDriveFolderUrl} target="_blank" rel="noreferrer">Open folder ↗</a>
							{/if}
						</div>
						<div class="project-drive-file-grid">
							{#each projectDriveFiles as file (file.id)}
								<div>
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
								<a class="project-drive-file-card" href={file.url} target="_blank" rel="noreferrer">
									{#if canDisplayProjectPhoto(file.mimeType)}
										<img src={projectPhotoPath(data.record.id, file.id)} alt={file.name} loading="lazy" style="width:100%;height:7rem;object-fit:contain" />
									{/if}
									<span class="project-drive-file-type">{driveFileTypeLabel(file.mimeType)}</span>
									<strong>{file.name}</strong>
									<span class="project-drive-file-meta"
										>Added {dateTimeLabel(file.uploadedAt)} ↗</span
									>
								</a>
								{#if data.canEdit && canDisplayProjectPhoto(file.mimeType)}
									<button disabled={savingPoster || (recordFields.selectedPosterFileId === file.id && !data.discordUrl)} onclick={() => selectPoster(file.id)}>
										{recordFields.selectedPosterFileId === file.id ? (data.discordUrl ? 'Refresh Discord cover' : 'Current poster') : 'Use as public poster'}
									</button>
								{/if}
								</div>
							{/each}
						</div>
						{#if posterMessage}<p role="status">{posterMessage}</p>{/if}
						{#if !projectDriveFiles.length}
							<p class="project-drive-empty">
								No files yet. Open the folder to create a Google Doc.
							</p>
						{/if}
					</section>
				{/if}
				<div class="item-previews">
					{#each attachments as attachment (`${attachment.name}-${attachment.url}`)}
						<div class:pinned-resource={pinnedUrls.includes(attachment.url)} class="resource-tile">
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a href={safeUrl(attachment.url)} target="_blank" rel="noreferrer">
								{#if attachment.isImage}<img
										src={safeUrl(attachment.url)}
										alt={attachment.name}
									/>{/if}
								<strong>{attachment.name}</strong>
								<span>{new URL(safeUrl(attachment.url)).hostname} ↗</span>
							</a>
							<button type="button" onclick={() => togglePin(attachment.url)}>
								{pinnedUrls.includes(attachment.url) ? 'Unpin' : 'Pin'}
							</button>
						</div>
					{/each}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					{#each entries.filter(([, value]) => safeUrl(value)) as [key, value] (key)}
						<div class:pinned-resource={pinnedUrls.includes(value)} class="resource-tile">
							<a href={safeUrl(value)} target="_blank" rel="noreferrer">
								{#if imageUrl(value)}<img src={imageUrl(value)} alt="" />{/if}
								<strong>{label(key)}</strong>
								<span>{new URL(safeUrl(value)).hostname} ↗</span>
							</a>
							<button type="button" onclick={() => togglePin(value)}>
								{pinnedUrls.includes(value) ? 'Unpin' : 'Pin'}
							</button>
						</div>
					{/each}
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</div>
			</section>

			<section class="workspace-panel workspace-card" id="workspace-schedule">
				<p class="eyebrow">Schedule</p>
				<h2>Project timeline</h2>
				<ol class="project-timeline">
					<li><span>Start</span><strong>{withEventTime(dateTimeLabel(recordDate), field('startAt'))}</strong></li>
					{#if field('deadline')}<li>
							<span>Deadline</span><strong>{dateTimeLabel(field('deadline'))}</strong>
						</li>{/if}
					{#if recordEndDate}<li>
							<span>End</span><strong>{withEventTime(dateTimeLabel(recordEndDate), field('endAt'))}</strong>
						</li>{/if}
				</ol>
				<div class="project-task-heading">
					<h3>Project tasks</h3>
					<span>{tasks.filter((task) => task.completed).length}/{tasks.length} complete</span>
				</div>
				{#if data.canEdit && data.record.source === 'project'}
					<form
						class="task-create-form"
						onsubmit={(event) => {
							event.preventDefault();
							void createTask();
						}}
					>
						<label class="task-title-field"
							><span>New task</span><input
								bind:value={newTaskTitle}
								required
								maxlength="255"
								placeholder="What needs to be done?"
							/></label
						>
						<details class="task-create-options">
							<summary>Details</summary>
							<div>
								<label
									><span>Status</span><input
										bind:value={newTaskStatus}
										placeholder="Not started"
									/></label
								>
								<label><span>Due date</span><input bind:value={newTaskDueDate} type="date" /></label
								>
							</div>
						</details>
						<button type="submit" disabled={creatingTask}>
							{creatingTask ? 'Adding…' : 'Add task'}
						</button>
						<small>Saved to Monday</small>
					</form>
				{/if}
				{#if currentPage.form?.message}<p role="status">{currentPage.form.message}</p>{/if}
				{#if taskMessage}<p class="task-message" role="status">{taskMessage}</p>{/if}
				{#if tasks.length}
					<div class="project-task-list">
						{#each [...tasks].sort( (left, right) => (left.dueDate || '9999').localeCompare(right.dueDate || '9999') ) as task (task.id)}
							<article class:completed={task.completed}>
								<span class="task-check" aria-hidden="true">{task.completed ? '✓' : ''}</span>
								<div>
									<strong>{task.title}</strong>
									<div class="task-meta">
										{#if task.status}<span>{task.status}</span>{/if}
										{#if task.owner}<span>{task.owner}</span>{/if}
										{#if task.dueDate}<time datetime={task.dueDate}
												>Due {dateTimeLabel(task.dueDate)}</time
											>{/if}
										{#if task.completionDate}<time datetime={task.completionDate}
												>Completed {dateTimeLabel(task.completionDate)}</time
											>{/if}
									</div>
									{#if data.record.source === 'project' && !task.completed}
										{@const listing = data.volunteerTasks.find(
											(entry) => entry.task_id === task.id
										)}
										{#if data.canEdit}
											{#if listing}<a href={resolve('/volunteer')}>View opportunities</a>{/if}
											<details class="volunteer-settings">
												<summary
													>{listing ? 'Volunteer task · Published' : 'Make volunteer task'}</summary
												>
												<form
													method="POST"
													action="?/volunteerTask"
													use:enhance={() =>
														async ({ update }) => {
															await update({ reset: false });
														}}
												>
													<input type="hidden" name="taskId" value={task.id} />
													<label
														>What will volunteers do?
														<textarea
															name="description"
															rows="3"
															maxlength="3000"
															required
															value={listing?.description ?? ''}></textarea>
													</label>
													<label>Time commitment (optional)
														<input name="commitment" maxlength="150" placeholder="Saturday, 10–11 am" value={listing?.commitment ?? ''} />
													</label>
													<label>Helpful skills or supplies (optional)
														<textarea name="skills" maxlength="300" rows="2" value={listing?.skills ?? ''}></textarea>
													</label>
													<p>These details are public.
														Anyone can see the task title, description, due date, project name,
														dates and location. Signed-in members can open the full project,
														including files and comments.
													</p>
													<button type="submit"
														>{listing ? 'Update listing' : 'Publish volunteer task'}</button
													>
													{#if listing}<button name="action" value="remove" formnovalidate
															>Stop listing</button
														>{/if}
												</form>
											</details>
										{:else if listing}<strong>Volunteer task</strong>
											<p>{listing.description}</p>{/if}
										{#if listing}
											<p class="task-roster"><strong>Volunteers ({listing.volunteers.length})</strong>
												{listing.volunteers.join(', ') || 'No sign-ups yet'}
											</p>
										{/if}
									{/if}
									{#if task.attachments.length}
										<div class="task-files">
											{#each task.attachments as attachment (`${task.id}-${attachment.url}`)}
												<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
												<a href={safeUrl(attachment.url)} target="_blank" rel="noreferrer"
													>{attachment.name} ↗</a
												>
											{/each}
										</div>
									{/if}
									<div class="task-comments">
										{#if data.canEdit && !task.completed}
											<button
												class="task-complete-action"
												type="button"
												disabled={Boolean(completingTask)}
												onclick={() => completeTask(task)}
											>
												{completingTask === task.id ? 'Completing in Monday…' : 'Mark complete'}
											</button>
										{/if}
										{#if task.comments?.length}
											<ul>
												{#each task.comments.slice(-4) as comment (comment.id)}
													<li>
														<div>
															<strong>{comment.author}</strong><time datetime={comment.createdAt}
																>{dateTimeLabel(comment.createdAt)}</time
															>
														</div>
														<CollapsibleCommentText text={comment.body} />
													</li>
												{/each}
											</ul>
										{/if}
										{#if data.canEdit}
											<form
												onsubmit={(event) => {
													event.preventDefault();
													void postTaskComment(task);
												}}
											>
												<label>
													<span>Comment on this task</span>
													<textarea
														bind:value={taskCommentBodies[task.id]}
														rows="2"
														maxlength="5000"></textarea>
												</label>
												<button
													type="submit"
													disabled={postingTaskComment === task.id ||
														!taskCommentBodies[task.id]?.trim()}
												>
													{postingTaskComment === task.id ? 'Posting to Monday…' : 'Post comment'}
												</button>
											</form>
										{/if}
									</div>
								</div>
							</article>
						{/each}
					</div>
				{/if}
				{#if field('calendarUrl')}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						class="workspace-action"
						href={safeUrl(field('calendarUrl'))}
						target="_blank"
						rel="noreferrer">Open shared calendar ↗</a
					>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</section>

			{#if data.isAdmin && typeof recordFields.campaignId === 'string' && recordFields.campaignId}
				<section class="signup-roster">
					<div class="card-heading">
						<div>
							<p class="eyebrow">Givebutter campaign {recordFields.campaignId}</p>
							<h2>Signups</h2>
						</div>
						<span class="status-pill">{data.signups.length} registered</span>
					</div>
					{#if data.signups.length}
						<div class="signup-table-wrap">
							<table>
								<thead>
									<tr>
										<th scope="col">Donor</th>
										<th scope="col">Email</th>
										<th scope="col">Event</th>
										<th scope="col">Ticket type</th>
										<th scope="col">Transaction date</th>
									</tr>
								</thead>
								<tbody>
									{#each data.signups as signup (signup.id)}
										<tr>
											<td>{signup.donorName || 'Name not provided'}</td>
											<td><a href={`mailto:${signup.donorEmail}`}>{signup.donorEmail}</a></td>
											<td>{signup.eventTitle || recordTitle}</td>
											<td>{signup.ticketType || 'Not specified'}</td>
											<td>
												<time datetime={signup.transactionDate}>
													{dateTimeLabel(signup.transactionDate)}
												</time>
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						<p>No Givebutter signups have synchronized for this campaign yet.</p>
					{/if}
				</section>
			{/if}

			<div
				class:people-editor-grid={data.record.source === 'project'}
				class="workspace-panel"
				id="workspace-people"
			>
				<section class="host-editor">
					<div class="people-editor-heading">
						<div>
							<p class="eyebrow">Host</p>
							<h2>{host?.hostLabel || data.record.owner || 'Not assigned'}</h2>
						</div>
						{#if hostContact}
							<div class="host-contact-actions">
								{#if hostContact.email}<a href={`mailto:${hostContact.email}`}>Email</a>{/if}
								{#if hostContact.phone}<a href={`tel:${hostContact.phone}`}>Call</a>{/if}
							</div>
						{/if}
					</div>
					{#if data.canEdit}<div>
							<MemberPredictivePicker
								id="event-host-member"
								placeholder="Type @ to change host"
								includeSelf={true}
								bind:selection={hostSelection}
								disabled={savingHost}
							/>
							<button type="button" onclick={saveHost} disabled={savingHost}>
								{savingHost ? 'Saving…' : 'Assign'}
							</button>
						</div>{/if}
					{#if hostMessage}<p role="status">{hostMessage}</p>{/if}
				</section>

				{#if data.record.source === 'project' || data.record.source === 'community'}
					<section class="attendee-editor">
						<div class="people-editor-heading">
							<div>
								<p class="eyebrow">Attendees and volunteers</p>
								<h2>{attendees.length} assigned</h2>
							</div>
							{#if attendees.length}
								<div class="attendee-list" aria-label="Current attendees">
									{#each attendees as attendee (attendee.email)}
										<span title={attendee.email}>
											{attendee.name}
											{#if attendee.role === 'volunteer'}<small>Volunteer</small>{/if}
										</span>
									{/each}
								</div>
							{/if}
						</div>
						{#if !data.readOnly && !hasJoined}
							<div class="project-self-join">
								<div>
									<strong
										>Want this {data.record.source === 'project' ? 'project' : 'event'} on your schedule?</strong
									>
									<p>Add yourself to the people list and calendar.</p>
								</div>
								<button type="button" onclick={joinProject} disabled={joiningProject}>
									{joiningProject
										? 'Adding…'
										: `Join this ${data.record.source === 'project' ? 'project' : 'event'}`}
								</button>
							</div>
						{:else if hasJoined}
							<p class="project-joined-status">
								✓ You’re part of this {data.record.source === 'project' ? 'project' : 'event'}
							</p>
						{/if}
						{#if data.isAdmin}<div class="admin-person-editor">
								{#key attendeePickerKey}
									<MemberPredictivePicker
										id="event-attendee-member"
										placeholder="Type @ to add someone"
										includeSelf={true}
										bind:selection={attendeeSelection}
										disabled={savingAttendee}
									/>
								{/key}
								<label>
									<span>Role</span>
									<select bind:value={attendeeRole} disabled={savingAttendee}>
										<option value="attendee">Attendee</option>
										<option value="volunteer">Volunteer</option>
									</select>
								</label>
								<button type="button" onclick={addAttendee} disabled={savingAttendee}>
									{savingAttendee ? 'Adding…' : 'Add person'}
								</button>
							</div>{/if}
							{#if data.isAdmin && data.record.source === 'project' && data.submissionGroups.length}
							<small>Only CoLab members assigned as volunteers can view submissions. Add an existing volunteer again to confirm their assignment.</small>
						{/if}
						{#if attendeeMessage}<p role="status">{attendeeMessage}</p>{/if}
					</section>
				{/if}
			</div>

			<section class="workspace-panel">
				{#key data.record.source + data.record.id}
				<ItemComments
					onLoaded={(comments) => recentComments = comments.slice(-5).reverse()}
					source={data.record.source}
					eventId={data.record.id}
					readOnly={data.readOnly}
					anchorId="workspace-comments"
				/>
				{/key}
			</section>
		</div>

		<aside class="project-detail-rail project-detail-updates">
			<section
				class="workspace-panel workspace-card project-activity-summary"
				id="workspace-activity"
			>
				<div class="project-activity-summary-heading">
					<div>
						<p class="eyebrow">Project pulse</p>
						<h2>Recent updates</h2>
					</div>
					<DataFreshness syncedAt={data.record.syncedAt} />
				</div>
				<dl class="project-activity-snapshot">
					<div>
						<dt>Open tasks</dt>
						<dd>{tasks.filter((task) => !task.completed).length}</dd>
					</div>
					<div>
						<dt>Comments</dt>
						<dd>{recentComments.length}</dd>
					</div>
					<div>
						<dt>Drive files</dt>
						<dd>{projectDriveFiles.length}</dd>
					</div>
				</dl>
				<ol class="project-activity">
					{#each activity as item (item.id)}
						<li>
							<div>
								<strong>{item.label}</strong>
								<CollapsibleCommentText text={item.detail} />
							</div>
							<time datetime={item.at}>{dateTimeLabel(item.at)}</time>
						</li>
					{/each}
				</ol>
				<a class="workspace-action" href="#workspace-comments">Open project comments</a>
			</section>
		</aside>
	</div>
</main>

<style>
	.volunteer-settings {
		margin: 0.65rem 0;
	}
	.volunteer-settings summary {
		color: #194639;
		cursor: pointer;
		font-weight: 700;
	}
	.volunteer-settings form {
		padding: 0.8rem;
		background: #edf3ec;
		border-radius: 0.6rem;
	}
	.task-roster { background:#edf3ec; padding:.6rem; border-radius:.5rem; }
	.task-roster strong { margin-right:.5rem; }
	.volunteer-settings input, .volunteer-settings textarea {
		display: block;
		width: 100%;
		font: inherit;
	}
	.volunteer-settings button {
		padding: 0.55rem;
		margin: 0.2rem;
		border-radius: 0.4rem;
		cursor: pointer;
	}
</style>
