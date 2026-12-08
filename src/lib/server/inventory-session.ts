const bytes = new TextEncoder();
export const lifetime = 30 * 60_000;

function key(code: string) {
	return crypto.subtle.importKey(
		'raw',
		bytes.encode(code),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign', 'verify']
	);
}

export async function issueSession(code: string) {
	const payload = 'inventory.' + (Date.now() + lifetime) + '.' + crypto.randomUUID();
	const signature = await crypto.subtle.sign('HMAC', await key(code), bytes.encode(payload));
	return payload + '.' + btoa(String.fromCharCode(...new Uint8Array(signature)));
}

export async function validSession(code: string, token: string) {
	const match = /^(inventory\.(\d{13})\.[a-f0-9-]{36})\.([A-Za-z0-9+/]{43}=)$/.exec(token);
	if (!match || Number(match[2]) <= Date.now()) return false;
	return crypto.subtle.verify(
		'HMAC',
		await key(code),
		Uint8Array.from(atob(match[3]), (c) => c.charCodeAt(0)),
		bytes.encode(match[1])
	);
}
