export const statementAccept = '.pdf,.csv,application/pdf,text/csv';

export function statementMimeType(file: Pick<File, 'name' | 'type'>): string {
	if (/\.csv$/iu.test(file.name)) return 'text/csv';
	if (/\.pdf$/iu.test(file.name)) return 'application/pdf';
	const mimeType = file.type.split(';')[0].trim().toLowerCase();
	if (mimeType === 'text/csv' || mimeType === 'application/csv') return 'text/csv';
	return mimeType === 'application/pdf' ? mimeType : '';
}
