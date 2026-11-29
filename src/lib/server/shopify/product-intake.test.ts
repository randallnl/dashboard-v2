import { afterEach, describe, expect, it, vi } from 'vitest';
import { listNewShopifyRetailProducts } from './product-intake';

afterEach(() => vi.unstubAllGlobals());

describe('Shopify retail product intake', () => {
	it('returns only products that have not already been imported', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						access_token: 'shopify-token',
						scope: 'read_products,write_content',
						expires_in: 86399
					}),
					{ status: 200 }
				)
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						data: {
							products: {
								edges: [
									{
										cursor: 'product-2',
										node: {
											id: 'gid://shopify/Product/2',
											title: 'New art print',
											vendor: 'Camilla Watson Art',
											createdAt: '2026-11-20T15:00:00Z',
											featuredMedia: {
												preview: { image: { url: 'https://cdn.shopify.com/new.jpg' } }
											},
											priceRangeV2: { minVariantPrice: { amount: '12.00', currencyCode: 'USD' } }
										}
									},
									{
										cursor: 'product-1',
										node: {
											id: 'gid://shopify/Product/1',
											title: 'Already tracked pin',
											vendor: 'Camilla Watson Art',
											createdAt: '2026-11-19T15:00:00Z',
											featuredMedia: null,
											priceRangeV2: { minVariantPrice: { amount: '20', currencyCode: 'USD' } }
										}
									}
								],
								pageInfo: { hasNextPage: false, endCursor: null }
							}
						}
					}),
					{ status: 200 }
				)
			);
		vi.stubGlobal('fetch', fetchMock);

		await expect(
			listNewShopifyRetailProducts({
				env: { SHOPIFY_CLIENT_ID: 'client-id', SHOPIFY_CLIENT_SECRET: 'client-secret' },
				knownProductIds: new Set(['gid://shopify/Product/1'])
			})
		).resolves.toEqual({
			products: [
				{
					externalProductId: 'gid://shopify/Product/2',
					title: 'New art print',
					vendor: 'Camilla Watson Art',
					price: '$12.00',
					thumbnailUrl: 'https://cdn.shopify.com/new.jpg',
					createdAt: '2026-11-20T15:00:00Z'
				}
			],
			scanned: 2,
			hasMore: false
		});

		expect(fetchMock).toHaveBeenCalledTimes(2);
		const request = fetchMock.mock.calls[1][1] as RequestInit;
		expect(request.body).toContain('NewRetailProducts');
		expect(request.body).toContain('CREATED_AT');
	});

	it('explains how to enable the required product permission', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(
				new Response(JSON.stringify({ access_token: 'shopify-token', scope: 'write_content' }), {
					status: 200
				})
			)
		);

		await expect(
			listNewShopifyRetailProducts({
				env: { SHOPIFY_CLIENT_ID: 'client-id', SHOPIFY_CLIENT_SECRET: 'client-secret' },
				knownProductIds: new Set()
			})
		).rejects.toThrow('Shopify product sync needs the read_products Admin API scope');
	});
});
