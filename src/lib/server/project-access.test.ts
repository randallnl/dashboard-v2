import { describe, expect, it, vi } from 'vitest';
import { memberCapabilities } from '$lib/auth/capabilities';
import { assignedProjects, canViewProject } from './project-access';

const volunteer = { id: 'v1', membershipType: 'Volunteer' };
const restricted = {
	id: 'p1',
	source: 'project',
	adminOnly: true,
	openToVolunteers: false
} as const;
const capabilities = memberCapabilities(volunteer);
function database() {
	const first = vi.fn().mockResolvedValue(null);
	const all = vi.fn().mockResolvedValue({ results: [] });
	const bind = vi.fn(() => ({ first, all }));
	const prepare = vi.fn((sql: string) => ({ bind, sql }));
	return { db: { prepare } as unknown as D1Database, prepare, bind, first, all };
}
describe('assigned project access', () => {
	it('checks current assignments for the selected member and exact project on each request', async () => {
		const { db, bind, first } = database();
		first.mockResolvedValueOnce({ 1: 1 });
		expect(await canViewProject(db, restricted, volunteer, capabilities)).toBe(true);
		expect(bind).toHaveBeenCalledWith('v1', 'p1');
		expect(await canViewProject(db, restricted, volunteer, capabilities)).toBe(false);
		expect(capabilities.canManageProjects).toBe(false);
	});
	it('keeps projects without open tasks private to unassigned volunteers even when adminOnly is false', async () => {
		const { db } = database();
		expect(
			await canViewProject(db, { ...restricted, adminOnly: false }, volunteer, capabilities)
		).toBe(false);
	});
	it('does not use project assignments to open a private community event', async () => {
		const { db, prepare } = database();
		expect(
			await canViewProject(db, { ...restricted, source: 'community' }, volunteer, capabilities)
		).toBe(false);
		expect(prepare).not.toHaveBeenCalled();
	});
	it('preserves access for open volunteer tasks and project managers', async () => {
		const { db, prepare } = database();
		expect(
			await canViewProject(db, { ...restricted, openToVolunteers: true }, volunteer, capabilities)
		).toBe(true);
		const manager = { id: 'manager', membershipType: 'CoLab Member' };
		expect(await canViewProject(db, restricted, manager, memberCapabilities(manager))).toBe(true);
		expect(prepare).not.toHaveBeenCalled();
	});
	it('lists member-specific host and volunteer projects without including attendee roles', async () => {
		const { db, all, prepare, bind } = database();
		const results = [
			{ id: 'p1', hosting: 1 },
			{ id: 'p2', hosting: 0 }
		];
		all.mockResolvedValueOnce({ results });
		expect(await assignedProjects(db, 'v1')).toEqual(results);
		expect(bind).toHaveBeenCalledWith('v1');
		const sql = prepare.mock.calls[0][0];
		expect(sql).toContain('project_event_hosts');
		expect(sql).toContain("status='Signed up'");
		expect(sql).not.toContain('Attendee');
	});
});
