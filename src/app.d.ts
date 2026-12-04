/* eslint-disable @typescript-eslint/triple-slash-reference */
/// <reference path="../worker-configuration.d.ts" />
/// <reference path="../cron-worker-configuration.d.ts" />
/// <reference path="../drive-worker-configuration.d.ts" />
/// <reference path="../receipt-worker-configuration.d.ts" />
/// <reference path="../project-email-ingest-worker-configuration.d.ts" />
/// <reference path="../shopify-market-sales-ingest-worker-configuration.d.ts" />

import type { AuthenticatedSession } from '$lib/server/auth/types';

declare global {
	interface Env {
		INVENTORY_KIOSK_CODE?: string;
		DISCORD_BOT_TOKEN?: string;
		DISCORD_GUILD_ID?: string;
		COLAB_DISCORD_PUBLIC_KEY: string;
		COLAB_DISCORD_CHANNEL_ID: string;
		CALENDAR_CAMPAIGN_ASSETS?: R2Bucket;
		QUICKBOOKS_RECEIPT_EMAIL?: string;
		QBO_CLIENT_ID?: string;
		QBO_CLIENT_SECRET?: string;
		QBO_TOKEN_ENCRYPTION_KEY?: string;
		META_APP_ID?: string;
		META_APP_SECRET?: string;
		META_UNIFIED_LOGIN_CONFIG_ID?: string;
		SOCIAL_TOKEN_ENCRYPTION_KEY?: string;
		SHOPIFY_CALENDAR_URL?: string;
		SHOPIFY_CLIENT_ID?: string;
		SHOPIFY_CLIENT_SECRET?: string;
		SHOPIFY_STORE_DOMAIN?: string;
		SHOPIFY_EVENTS_BLOG_HANDLE?: string;
		SHOPIFY_STOREFRONT_URL?: string;
		SHOPIFY_EVENT_POST_AUTHOR?: string;
		MONDAY_PROJECT_WEBHOOK_SECRET?: string;
	}

	namespace App {
		interface Error {
			message: string;
			requestId?: string;
		}

		interface Locals {
			session: AuthenticatedSession | null;
			requestId: string;
		}

		interface Platform {
			env: Env;
			ctx: ExecutionContext;
		}
	}
}

export {};
