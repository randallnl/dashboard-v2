import type { ShopifyRetailProduct } from '$lib/server/db/retail-repository';

const SHOPIFY_API_VERSION = '2026-10';
const DEFAULT_STORE_DOMAIN = 'queerlective.myshopify.com';
const REQUEST_TIMEOUT_MS = 15_000;
const PAGE_SIZE = 100;
const MAX_PAGES_PER_SYNC = 8;

type SecretBinding = string | { get(): Promise<string> } | undefined;

export type ShopifyProductIntakeEnv = {
	SHOPIFY_CLIENT_ID?: SecretBinding;
	SHOPIFY_CLIENT_SECRET?: SecretBinding;
	SHOPIFY_STORE_DOMAIN?: string;
};

type ShopifyAccessTokenResponse = {
	access_token?: unknown;
	scope?: unknown;
	error?: unknown;
	error_description?: unknown;
};

type ShopifyGraphQLError = { message?: string };
type ShopifyGraphQLResponse<T> = { data?: T; errors?: ShopifyGraphQLError[] };
type ProductNode = {
	id: string;
	title: string;
	vendor: string;
	createdAt: string;
	featuredMedia?: { preview?: { image?: { url?: string } | null } | null } | null;
	priceRangeV2?: {
		minVariantPrice?: { amount?: string; currencyCode?: string } | null;
	} | null;
};
type ProductsPage = {
	products: {
		edges: Array<{ cursor: string; node: ProductNode }>;
		pageInfo: { hasNextPage: boolean; endCursor: string | null };
	};
};

export class ShopifyProductIntakeError extends Error {}

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function normalizedStoreDomain(value: string): string {
	const candidate = text(value)
		.toLocaleLowerCase('en-US')
		.replace(/^https?:\/\//u, '')
		.replace(/\/$/u, '');
	if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/u.test(candidate)) {
		throw new ShopifyProductIntakeError(
			'SHOPIFY_STORE_DOMAIN must be a valid .myshopify.com domain.'
		);
	}
	return candidate;
}

async function secretValue(binding: SecretBinding): Promise<string> {
	if (typeof binding === 'string') return binding.trim();
	if (binding && typeof binding.get === 'function') return (await binding.get()).trim();
	return '';
}

async function accessToken(input: {
	storeDomain: string;
	clientId: string;
	clientSecret: string;
}): Promise<{ token: string; scopes: string[] }> {
	const response = await fetch(`https://${input.storeDomain}/admin/oauth/access_token`, {
		method: 'POST',
		headers: {
			accept: 'application/json',
			'content-type': 'application/x-www-form-urlencoded'
		},
		body: new URLSearchParams({
			grant_type: 'client_credentials',
			client_id: input.clientId,
			client_secret: input.clientSecret
		}).toString(),
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
	});
	const payload = (await response.json().catch(() => null)) as ShopifyAccessTokenResponse | null;
	const token = text(payload?.access_token);
	if (!response.ok || !token) {
		throw new ShopifyProductIntakeError(
			text(payload?.error_description) ||
				text(payload?.error) ||
				`Shopify token request returned HTTP ${response.status}.`
		);
	}
	return {
		token,
		scopes: text(payload?.scope)
			.split(',')
			.map((scope) => scope.trim())
			.filter(Boolean)
	};
}

async function shopifyRequest<T>(input: {
	storeDomain: string;
	accessToken: string;
	query: string;
	variables: Record<string, unknown>;
}): Promise<T> {
	const response = await fetch(
		`https://${input.storeDomain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
		{
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'X-Shopify-Access-Token': input.accessToken
			},
			body: JSON.stringify({ query: input.query, variables: input.variables }),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
		}
	);
	const payload = (await response.json().catch(() => null)) as ShopifyGraphQLResponse<T> | null;
	if (!response.ok) {
		throw new ShopifyProductIntakeError(
			payload?.errors?.[0]?.message || `Shopify returned HTTP ${response.status}.`
		);
	}
	if (payload?.errors?.[0]?.message) throw new ShopifyProductIntakeError(payload.errors[0].message);
	if (!payload?.data) throw new ShopifyProductIntakeError('Shopify returned no product data.');
	return payload.data;
}

function safeUrl(value: unknown): string {
	const candidate = text(value);
	try {
		const url = new URL(candidate);
		return url.protocol === 'https:' ? url.href : '';
	} catch {
		return '';
	}
}

function formattedPrice(value: ProductNode['priceRangeV2']): string {
	const money = value?.minVariantPrice;
	const amount = Number(money?.amount);
	if (!Number.isFinite(amount)) return '';
	if (money?.currencyCode === 'USD') {
		return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
	}
	return `${money?.currencyCode || ''} ${money?.amount || ''}`.trim();
}

function asRetailProduct(product: ProductNode): ShopifyRetailProduct {
	return {
		externalProductId: product.id,
		title: text(product.title).slice(0, 300),
		vendor: text(product.vendor).slice(0, 200),
		price: formattedPrice(product.priceRangeV2),
		thumbnailUrl: safeUrl(product.featuredMedia?.preview?.image?.url),
		createdAt: text(product.createdAt)
	};
}

const PRODUCTS_QUERY = `query NewRetailProducts($cursor: String) {
	products(first: ${PAGE_SIZE}, after: $cursor, sortKey: CREATED_AT, reverse: true) {
		edges {
			cursor
			node {
				id
				title
				vendor
				createdAt
				featuredMedia { preview { image { url } } }
				priceRangeV2 { minVariantPrice { amount currencyCode } }
			}
		}
		pageInfo { hasNextPage endCursor }
	}
}`;

export async function listNewShopifyRetailProducts(input: {
	env: ShopifyProductIntakeEnv;
	knownProductIds: ReadonlySet<string>;
}): Promise<{ products: ShopifyRetailProduct[]; scanned: number; hasMore: boolean }> {
	const storeDomain = normalizedStoreDomain(input.env.SHOPIFY_STORE_DOMAIN || DEFAULT_STORE_DOMAIN);
	const [clientId, clientSecret] = await Promise.all([
		secretValue(input.env.SHOPIFY_CLIENT_ID),
		secretValue(input.env.SHOPIFY_CLIENT_SECRET)
	]);
	if (!clientId || !clientSecret) {
		throw new ShopifyProductIntakeError(
			'Shopify product sync is not configured. Add SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET first.'
		);
	}
	const credentials = await accessToken({ storeDomain, clientId, clientSecret });
	if (
		!credentials.scopes.includes('read_products') &&
		!credentials.scopes.includes('write_products')
	) {
		throw new ShopifyProductIntakeError(
			'Shopify product sync needs the read_products Admin API scope. Add it in the Dev Dashboard, release the app version, and approve the new permission for the Queerlective store.'
		);
	}

	const products: ShopifyRetailProduct[] = [];
	let scanned = 0;
	let cursor: string | null = null;
	let hasMore = false;
	for (let page = 0; page < MAX_PAGES_PER_SYNC; page += 1) {
		const data: ProductsPage = await shopifyRequest<ProductsPage>({
			storeDomain,
			accessToken: credentials.token,
			query: PRODUCTS_QUERY,
			variables: { cursor }
		});
		const nodes: ProductNode[] = data.products.edges.map((edge) => edge.node);
		scanned += nodes.length;
		const newProducts = nodes.filter((product) => !input.knownProductIds.has(product.id));
		products.push(...newProducts.map(asRetailProduct).filter((product) => product.title));
		if (!data.products.pageInfo.hasNextPage) break;
		if (newProducts.length === 0) break;
		cursor = data.products.pageInfo.endCursor;
		hasMore = page === MAX_PAGES_PER_SYNC - 1;
	}
	return { products, scanned, hasMore };
}
