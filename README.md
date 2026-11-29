# Queerlective CoLab Dashboard

SvelteKit member portal and admin dashboard for Queerlective's CoLab community studio. The application targets Cloudflare Workers and will use D1, Cloudflare Email Service, and Monday.com's GraphQL API.

## Requirements

- Node.js 22 or newer
- npm
- A Cloudflare account for deployed bindings

## Local development

```sh
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

The Phase 0 landing page is available at `/`. Binding status is available at `/api/health`; the endpoint reports only whether each binding is configured and never exposes values.

## Validation

```sh
npm run check
npm run lint
npm test
npm run build
npm run deploy:dry-run
```

Run the complete local release gate with:

```sh
npm run validate
```

## Cloudflare setup

`wrangler.jsonc` contains the Worker runtime, assets, environment variables, compatibility settings, observability configuration, and production bindings.

Required production bindings:

- `DB`: D1 database
- `SOCIAL_MEDIA_ASSETS`: R2 bucket for the private social-content media library
- `MONDAY_API_TOKEN`: Secrets Store binding (the application will also support a classic string secret)
- `EMAIL`: Email Service binding
- `LOGIN_FROM_EMAIL`: non-secret environment variable
- `LOGIN_FROM_NAME`: non-secret environment variable

### Shopify event publishing

The project-details page can publish or update an event post in the Shopify
`upcoming-events` blog. Create and install a Shopify custom app for the
Queerlective store with the `write_content` and `read_products` Admin API scopes. Save its Client ID
and Client Secret as the Worker secrets `SHOPIFY_CLIENT_ID` and
`SHOPIFY_CLIENT_SECRET`; the dashboard uses Shopify's client-credentials flow
to request an access token when it publishes. The dashboard defaults to
`queerlective.myshopify.com`, `upcoming-events`, and
`https://queerlective.com`; override those with the optional
`SHOPIFY_STORE_DOMAIN`, `SHOPIFY_EVENTS_BLOG_HANDLE`, and
`SHOPIFY_STOREFRONT_URL` variables if needed.

Published event articles use the `event-w-registration` template when the
project has a valid registration URL, and `events-no-registration` otherwise.
For registered events, Shopify must have an Article metafield definition named
`Registration link` with the URL content type; the dashboard resolves its
namespace and key automatically and writes the project registration URL to it.

The CoLab retail page uses `read_products` to import products created in Shopify
into vendor-grouped retail intake checklists. In the Shopify Dev Dashboard, add
that scope to the app version, release it, and approve the new permission for
the store before using **Sync new Shopify products**. Repeated syncs are safe:
already-imported Shopify products are skipped, while matching Faire email line
items are linked rather than duplicated.

After changing the binding configuration, regenerate types:

```sh
npm run cf-types
```

Do not commit `.dev.vars`, `.env`, API tokens, or other credentials.

## Deployment

```sh
npm run deploy
```

Deployment requires authenticated Wrangler access and provisioned Cloudflare resources.
See the [production operations runbook](./docs/operations.md) for the release
checklist, binding verification, monitoring, backups, secret rotation, and
rollback procedures.

For pilot selection, Monday reconciliation, rollout stages, and general-release
criteria, use the [Phase 11 launch plan](./docs/launch-plan.md). Run the
read-only production smoke gate with:

```sh
npm run smoke:production
```

## Database migrations

Apply migrations to the local D1 simulator before applying them remotely:

```sh
npm run db:migrate:local
npm run db:migrations:list
npm run db:migrate:remote
```

Migration files are committed in `migrations/`. See
[`docs/data-ownership.md`](./docs/data-ownership.md) for source-of-truth and
retention decisions.

## Project documents

- [Project brief](./Here%E2%80%99s%20a%20practical%20project%20brief%20you%20can.md)
- [Phased implementation plan](./PHASED_IMPLEMENTATION_PLAN.md)
- [Production operations runbook](./docs/operations.md)
