import { statementMimeType } from '$lib/finance-statement';
import { FinanceReconciliationRepository, isFinanceAccountKey } from '$lib/server/db';
import {
	loadMemberContext,
	requireAdmin,
	requireWritableMemberView
} from '$lib/server/auth/member-context';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/u;
const MAX_STATEMENT_BYTES = 20 * 1024 * 1024;


type DriveUploadResult = {
	file: { id: string; name: string; url: string };
};

function validMonth(value: FormDataEntryValue | null): string {
	const month = typeof value === 'string' ? value.trim() : '';
	if (!MONTH.test(month)) error(400, 'Choose a valid reconciliation month.');
	return month;
}

function validStatement(file: FormDataEntryValue | null): File {
	if (!(file instanceof File) || !file.size) error(400, 'Choose a statement file to upload.');
	if (file.size > MAX_STATEMENT_BYTES) error(413, 'Statements must be 20 MB or smaller.');
	if (!statementMimeType(file)) {
		error(400, 'Upload a PDF or CSV statement.');
	}
	return file;
}

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const env = platform?.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireWritableMemberView(context);
	requireAdmin(context);
	const form = await request.formData();
	const month = validMonth(form.get('month'));
	const accountKey =
		typeof form.get('accountKey') === 'string' ? String(form.get('accountKey')).trim() : '';
	if (!isFinanceAccountKey(accountKey)) error(400, 'Choose a valid account.');
	const file = validStatement(form.get('statement'));

	const driveForm = new FormData();
	driveForm.set('month', month);
	driveForm.set('accountKey', accountKey);
	driveForm.set('statement', file, file.name);
	const driveResponse = await env!.FINANCE_DRIVE.fetch(
		new Request('https://finance-drive.internal/finance-statements', {
			method: 'POST',
			body: driveForm
		})
	);
	const drivePayload = (await driveResponse.json().catch(() => null)) as DriveUploadResult & {
		message?: string;
	};
	if (!driveResponse.ok || !drivePayload?.file?.id || !drivePayload.file.name) {
		error(502, drivePayload?.message || 'The Finance folder could not accept that statement.');
	}

	const now = new Date().toISOString();
	const repository = new FinanceReconciliationRepository(env!.DB);
	await repository.ensureMonth(month);
	await repository.recordStatement(month, accountKey, {
		fileId: drivePayload.file.id,
		fileName: drivePayload.file.name,
		uploadedBy: context.viewer.id,
		now
	});
	return json({
		month,
		tasks: await repository.list(month),
		message: 'Statement saved to the Finance folder.'
	});
};
