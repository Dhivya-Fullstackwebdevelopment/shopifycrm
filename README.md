# Ledgerline – AI-powered Shopify Order Management CRM

React + Vite + TypeScript + Tailwind frontend, Node/Express/TypeScript + Prisma backend, PostgreSQL (database name **`crm`**), OpenAI for the assistant.
It integrates with the Shopify Admin API (orders, products, webhooks), supports CSV/XLSX bulk import, bulk delete with a recycle bin, role-based access, and a demo mode that works with no Shopify store.

> **Demo mode** – Without a connected store the app runs entirely on PostgreSQL. Orders are labelled source `CRM`, nothing is sent to Shopify, and the top bar shows “Demo mode · Shopify not connected”. It never pretends to be connected.

## 1. Quick start (local)

Prerequisites: Node 20+, Docker (or any PostgreSQL 14+).

```bash
docker compose up -d                       # PostgreSQL, database "crm" on :5432

cd backend
cp .env.example .env                       # edit secrets
npm install                                # also runs prisma generate
npx prisma migrate deploy                  # applies prisma/migrations
npm run seed                               # users + demo data
npm run dev                                # http://localhost:5000  (GET /health)

cd ../frontend
cp .env.example .env                       # VITE_API_BASE_URL=http://localhost:5000/api
npm install
npm run dev                                # http://localhost:5173
```

Seed accounts: `admin@crm.local / Admin@12345`, `manager@crm.local / Manager@12345`, `staff@crm.local / Staff@12345`. Change them (or set `SEED_ADMIN_*`) before any real deployment. Set `SEED_DEMO_DATA=false` to skip the 90 demo orders.

## 2. Architecture

```
React SPA (Vercel) ──Axios (single instance, JWT, refresh)──▶ Express API (Render/Railway) ──Prisma──▶ PostgreSQL
                                                         │
                                  Shopify Admin REST ◀───┤──▶ OpenAI (tool calling, server side only)
                                  Shopify webhooks ──────┘ (raw body + HMAC)
```

Backend layout (`backend/src`): `config/` (zod-validated env) · `lib/` (prisma, logger, AES-GCM crypto) · `middleware/` (auth/RBAC, validation, error handler) · `modules/<name>/` each with `*.routes.ts` (thin controllers), `*.service.ts` (business logic + persistence, Prisma is the repository layer), `*.schemas.ts` (Zod) · `modules/shopify/` is the integration layer (`client.ts` HTTP + retry, `mapper.ts` pure mapping, `orderUpsert.ts` idempotent persistence).

Key decisions worth explaining in an interview:

| Decision | Why |
|---|---|
| One idempotent `upsertShopifyOrder` used by sync, webhooks, create-order and single-order sync | One code path = one set of invariants (transaction, ID matching, stale protection). |
| Webhook: verify HMAC on raw bytes → insert `WebhookEvent` (unique `eventId`) → process → 200 | Unique constraint gives idempotency even under concurrent duplicate deliveries. Events are durably stored before processing, so failures are retryable. |
| Stale-update guard (`shopifyUpdatedAt`) | Shopify does not guarantee ordering; an old `orders/updated` must not overwrite newer data. |
| Create order: Shopify first, local persist second | If Shopify rejects, **nothing is stored locally**. Persist uses Shopify's response, so the CRM never diverges from Shopify. `idempotencyKey` (unique) stops double submits. |
| Soft delete (`deletedAt/By/Reason`) + separate “Cancel in Shopify” | CRM delete never touches Shopify. Shopify-affecting buttons are labelled “Affects Shopify”. |
| Import = upload → parse to job → mapping → server validation → confirm → background batches | Re-validated on confirm (never trust preview), 100 orders per transaction using `createMany`, falls back to row-by-row inside a failing batch to isolate bad rows. Progress is polled. |
| AI uses fixed read-only tools, Zod-validated args | Model never writes SQL. Tool results exclude email/phone/address. AI search → validated filter object → the normal paginated query. |
| Tokens: Shopify token AES-256-GCM encrypted at rest, never returned by any endpoint | Frontend only sees `connected`, domain, scopes. |

## 3. Database

Schema: `backend/prisma/schema.prisma`; SQL: `backend/prisma/migrations/` (init + trigram search indexes). Tables: `User` (role enum ADMIN/MANAGER/STAFF), `Customer`, `Address`, `Order`, `OrderItem`, `Product`, `ProductVariant`, `ShopifyStore`, `ShopifySyncLog`, `WebhookEvent`, `ImportJob`, `ImportRowError`, `ActivityLog`, `OrderNote`, `AIConversation`, `AIMessage`.

Shopify identifiers: `ShopifyStore.shopifyStoreId`, `Customer.shopifyCustomerId`, `Order.shopifyOrderId`, `OrderItem.shopifyLineItemId/ProductId/VariantId`, `Product.shopifyProductId`, `ProductVariant.shopifyVariantId` – stored as **strings** (Shopify IDs exceed JS safe integers).

Duplicate prevention: `unique(storeId, shopifyOrderId)`, `unique(storeKey, orderNumber)` (`storeKey` = `local` for CRM/imports, the store id for Shopify orders – this is what makes the model multi-store ready while still allowing a unique constraint with NULL stores), `unique(idempotencyKey)`, `unique(WebhookEvent.eventId)`, `unique(Customer.email)`.
Indexes: orderDate, total, status/payment/fulfillment, customerName, shopifyOrderId, (deletedAt, archivedAt), plus `pg_trgm` GIN indexes for `ILIKE '%…%'` search.

Commands:
```bash
npx prisma migrate deploy      # apply (production)
npx prisma migrate dev         # dev; also verifies there is no drift from schema.prisma
npx prisma studio
```

## 4. Environment variables

See `backend/.env.example` and `frontend/.env.example`. Required: `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`. Optional: Shopify (`SHOPIFY_API_KEY/SECRET`, `SHOPIFY_WEBHOOK_SECRET`, `APP_URL`), `OPENAI_API_KEY`. `.env` files are git-ignored.

## 5. Shopify setup

**Scopes:** `read_orders`, `write_orders`, `read_customers`, `read_products`, and `read_all_orders` (only if you need orders older than 60 days). API version `2024-10` (`SHOPIFY_API_VERSION`).

**Option A – custom app token (simplest, recommended for the assignment)**
1. Shopify admin → Settings → Apps and sales channels → *Develop apps* → create an app.
2. Configure Admin API scopes above → Install → copy the **Admin API access token** (`shpat_…`) and the **API secret key**.
3. Backend env: `SHOPIFY_API_SECRET=<API secret key>` (used for webhook HMAC), `APP_URL=https://<your backend>` (must be https for webhooks).
4. CRM → *Shopify Integration* → enter `your-store.myshopify.com` + token → **Connect**. The backend validates the token (`GET /shop.json`), stores it encrypted, and registers the webhooks `orders/create`, `orders/updated`, `orders/cancelled` pointing to `APP_URL/api/webhooks/shopify/orders/{create|update|cancelled}`.
5. Click **Full import** for the initial sync (products first, then all orders), then **Sync latest** any time.

**Option B – OAuth (distributed app)**: set `SHOPIFY_API_KEY/SECRET`, add `APP_URL/api/shopify/auth/callback` as an allowed redirect URL, click *Connect with OAuth*. The callback verifies Shopify's HMAC and a signed `state` JWT before exchanging the code.

**Local webhooks:** expose the backend with `ngrok http 5000` / `cloudflared` and set `APP_URL` to that https URL *before* connecting.

**Webhook processing & recovery.** HMAC (SHA-256, base64, timing-safe) is checked on the raw body; invalid → `401`, nothing stored. Idempotency key = `X-Shopify-Event-Id` (falls back to webhook id, then payload hash). A duplicate delivery returns `200` and increments `duplicateCount`. Processing failures are stored as `FAILED` with the error; a background worker retries every minute with exponential back-off (max 5 attempts) and managers can click **Retry** on the *Shopify Integration → Webhook history* table. We still answer `200` after the event is durably stored so Shopify doesn't disable the subscription. A reconciliation **Sync latest** also heals missed events.

## 6. Creating orders – chosen Shopify flow & limitations

Flow: validate (Zod, frontend + backend) → server recomputes totals → `POST /admin/api/<ver>/orders.json` → on success upsert the returned order into PostgreSQL (source `CRM`, `shopifyOrderId` set) → UI navigates to it. The `orders/create` webhook that follows is a no-op duplicate (same `shopifyOrderId`).

Limitations: REST `orders.json` creates an order record but does **not** charge a payment method (`financial_status` is set explicitly to `pending`/`paid`); inventory is bypassed and no emails are sent; tax and discount are sent as a custom tax line / fixed-amount discount code; lines without a synced Shopify variant become custom line items; Shopify may flag API-created orders differently from checkout orders; REST orders endpoints are legacy, so a GraphQL `orderCreate` migration is the natural next step. If the request times out after Shopify accepted it, a retry with the same idempotency key is blocked locally but cannot see the Shopify-side order – run *Sync latest* to reconcile (the order carries the `crm_idempotency_key` note attribute).

## 7. Features map

Dashboard (range filters, KPIs, revenue/orders/status charts, top products, recent orders & activity) · Orders (server-side search/filter/sort/pagination, column visibility, export selected/filtered, select page / select all filtered, Active · Archived · Trash tabs) · Order details (items, addresses, AI summary, notes, timeline, webhook history, status updates, print, export, sync, cancel-in-Shopify) · Create/Edit order · Customers (CRUD, history, CSV import/export, archive/restore) · Bulk import wizard (drag-drop, mapping, preview, duplicates skip/update, progress, success/failed/error reports, sample template) · Bulk actions (archive, restore, delete, purge [admin], tags, status, export) · AI insights/assistant/search · Shopify page (connect, sync, sync log, webhook history/retry) · Reports (+CSV) · Settings (profile, password, users & roles).

Roles – **Admin**: everything incl. users, Shopify connect, permanent delete. **Manager**: orders, bulk actions, imports, Shopify sync, reports. **Staff**: view, create orders, update fulfillment/notes/tags. Enforced in backend middleware; UI hiding is only convenience.

## 8. API summary (all under `/api`, JSON `{data, meta?}`; errors `{error:{code,message,details?}}`)

Auth: `POST /auth/login|refresh|logout|change-password`, `GET|PUT /auth/me` · Users (admin): `GET|POST /users`, `PUT /users/:id` ·
Orders: `GET /orders`, `GET /orders/export`, `POST /orders`, `GET|PUT|DELETE /orders/:id`, `POST /orders/:id/{notes|sync|shopify-cancel}`, `POST /orders/bulk-{delete|archive|restore|purge|status|tags|export}` (body: `{ids}` or `{filter}`) ·
Customers: `GET|POST /customers`, `GET|PUT|DELETE /customers/:id`, `POST /customers/bulk-{import|delete|restore}`, `GET /customers/export` ·
Products: `GET /products?q=` · Dashboard: `GET /dashboard/{stats|revenue|orders-chart|status-distribution|top-products|recent}` ·
Imports: `GET /imports/template`, `POST /imports/{upload|preview|confirm}`, `GET /imports/:id/{status|errors|report?type=errors|failed|success}` ·
Shopify: `GET /shopify/status`, `POST /shopify/{connect|auth/url|disconnect|sync|sync/orders}`, `GET /shopify/sync/logs`, `GET /shopify/auth/callback` ·
Webhooks: `POST /webhooks/shopify/orders/{create|update|cancelled}`, `GET /webhooks/events`, `POST /webhooks/events/:id/retry` ·
AI: `GET /ai/status|insights`, `POST /ai/{chat|search|order-summary}` (20 req/min per user) · `GET /health`.

## 9. Testing

```bash
cd backend
npm run test:unit        # no database needed: HMAC, import validation, NLP, mapper, Shopify retry/pagination, crypto, CSV safety
createdb crm_test && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/crm_test npx prisma migrate deploy
TEST_DATABASE_URL=... npm test      # + integration tests (auth, RBAC, create/idempotency, Shopify-failure-no-local-order,
                                    #   search/filter/pagination, bulk delete/restore/purge, import flow, webhooks incl.
                                    #   invalid signature / duplicate delivery / update / stale update, AI failure fallback)
```
Integration tests TRUNCATE tables – point `TEST_DATABASE_URL` at a throw-away database only.

## 10. Deployment

1. **Database**: Render/Railway/Supabase PostgreSQL named `crm`. Enable `pg_trgm` if your provider needs it (the migration runs `CREATE EXTENSION IF NOT EXISTS`).
2. **Backend (Render)**: use `render.yaml` or create a web service with root `backend`, build `npm ci --include=dev && npm run build && npx prisma migrate deploy`, start `npm start`, health check `/health`. Set env vars from `.env.example` (`CORS_ORIGINS` = your Vercel URL, `APP_URL` = the Render URL). Run the seed once from the Render shell: `npm run seed` (needs `tsx`, installed as dev dependency).
3. **Frontend (Vercel)**: root `frontend`, framework Vite, env `VITE_API_BASE_URL=https://<api>/api`. `vercel.json` provides the SPA rewrite.
4. **Shopify**: connect from the UI on the deployed site so webhooks are registered against the deployed `APP_URL`; verify with a test order in Shopify and check *Webhook history*.

## 11. Security notes

Helmet, CORS allow-list, rate limits (global, login, AI), bcrypt (cost 12) password hashing, short-lived access JWT + refresh JWT, server-side RBAC, Zod validation on every input, Prisma parameterised queries (raw SQL uses tagged templates only), upload limits (10 MB, extension-filtered, in-memory, never executed), formula-injection-safe CSV export, encrypted Shopify tokens, no secrets in the frontend, PII minimisation toward OpenAI.

## 12. Known limitations (honest list)

- Forgot-password flow is not implemented (admins create accounts and users can change their password). JWT logout is client-side; there is no server revocation list.
- One active Shopify store at a time in the UI (schema is multi-store ready).
- Order **line items cannot be edited** after creation (Shopify is the source of truth); edits cover status, notes, tags, addresses. Fulfillment/payment status edits are CRM-only – the app does not create Shopify fulfillments.
- “Import as new only” duplicate mode is not offered (skip or update only). Orders imported from files have no Shopify link unless a Shopify order ID column is mapped.
- Dashboard day buckets use UTC. Revenue excludes cancelled orders.
- Sorting customers by lifetime spend is not supported (aggregates are computed per page).
- The migration SQL was generated from `schema.prisma` by a script and applied to PostgreSQL 16 successfully; run `npx prisma migrate dev` once to confirm Prisma reports no drift. The Prisma-backed integration tests were written but could not be executed in the authoring sandbox (Prisma engine downloads were blocked) – run them locally as shown above and treat the first run as a verification step.
- Shopify REST orders API is legacy; see §6.
