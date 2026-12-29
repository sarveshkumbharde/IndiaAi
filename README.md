# Tomato Live

One React app, an Express API and a BullMQ worker. PostgreSQL owns order state and capacity. Redis handles proximity search, latest positions, queue transport, throttling and stream notifications.

[GitHub Actions](https://github.com/sarveshkumbharde/IndiaAi/actions/workflows/ci.yml) · [API contract](#contract) · [Dispatch guarantees](#dispatch-guarantees) · [Verification](#verification)

## Tested locally

The evaluation simulator ran against an isolated PostgreSQL 18 and Redis 7.4 stack with both bonus flags enabled. Each run had 100 moving riders, capacity two, and a 120-second window.

| Requested | Delivered | Duplicate assignments | Over capacity | Backlog | p95 READY to acceptance |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 300 | 0 | 0 | 0 | 6.867 s |
| 200 | 200 | 0 | 0 | 0 | 3.488 s |

In the 300-order run, p95 from the READY event to the first reservation was 0.924 s, measured with PostgreSQL timestamps. Acceptance time includes rider polling and HTTP calls. The separate saturation test delivered 50 orders through a single rider with two slots, recording 50 unique assignments and a peak of two reservations. Hosted timings depend on network latency and available resources.

## Repository layout

The backend and frontend are independent npm projects. Each has its own package.json, lockfile, node_modules and TypeScript configuration. Frontend and backend communicate over HTTP and SSE.

| Location | Contents |
| --- | --- |
| `backend/src/server.ts`, `app.ts` | Process lifecycle and Express route registration |
| `backend/src/modules/` | Auth, orders, payments, riders, tracking and support |
| `backend/src/worker/` | Worker entry point, dispatch decisions and queue scheduling |
| `backend/src/config/`, `infrastructure/`, `middleware/`, `shared/`, `docs/` | Configuration, database and Redis access, HTTP middleware, common helpers and OpenAPI |
| `backend/prisma/`, `backend/scripts/`, `backend/tests/integration/` | Schema and migrations, simulator and API tests |
| `frontend/src/app/`, `frontend/src/api/` | Dashboard, Redux store and HTTP queries |
| `frontend/src/features/` | Login, customer checkout and tracking, kitchen, rider, admin and order list |
| `frontend/src/components/`, `styles/`, `types/`, `utils/` | Reusable UI, styling, client types and formatting |
| `frontend/tests/` | Browser walkthrough |

## Local development

Use Node 22, npm and Docker Desktop with Linux containers and Compose v2. Run npm from the relevant project directory. Only PostgreSQL 18 and Redis 7.4 run in Docker. Both publish on loopback and have health checks and named volumes. Redis uses AOF persistence and noeviction for BullMQ.

Keep an existing `backend/.env`. For a fresh checkout, copy `.env.example` to `.env` in backend. Replace the three LOCAL placeholders everywhere they appear, including the URLs. Generate independent hexadecimal secrets with `node -p "require('crypto').randomBytes(32).toString('hex')"`. Fill JWT_SECRET, WEBHOOK_SECRET and DEMO_PASSWORD. Set ENABLE_DEMO=true for the walkthrough and ENABLE_EVAL=true for tests on isolated data. Keep .env private. PostgreSQL initializes passwords only on first volume creation.

**First startup in PowerShell**

Stop any existing API, worker and simulator before importing. Use a new terminal with no database or Redis environment overrides. From the repository root run these commands one at a time and stop on error.

```powershell
cd backend
npm ci
npm run infra:up
docker compose ps
```

Expect healthy postgres on 127.0.0.1 port 5433 and redis on port 6380. To copy Supabase, complete the next section **before** running migrations or starting the API. For an empty database skip the import.

### One-time copy from Supabase

Use a trusted source and a fresh local volume. Preserve the hosted settings in the ignored file `backend/.env.deployment`. Its DIRECT_URL must use the Supabase session pooler or direct host on port 5432 with the encoded password and schema=tomato. Pause other writers to the source until counts have been checked. The PostgreSQL container needs network access to Supabase. No local PostgreSQL tools are required.

```powershell
npm run db:import
```

The script uses the container's pg_dump to read only the tomato schema. It saves a private binary archive under backend/tmp, restores via pg_restore in a single transaction as the local tomato role, and checks Actor, Order, Event, Offer, Payment and _prisma_migrations counts. It copies sequences, indexes, constraints, functions and triggers. Ownership and grants are local. It excludes other schemas, Supabase Auth, Storage, Upstash jobs and live GPS. The local worker can expire old offers and pick up due READY orders once running. Riders must send fresh pings. There is no ongoing sync or write back to Supabase.

Wait for **Counts match**. To recheck an existing restore before starting either application, run `npm run db:verify` in backend. It only reads current counts by table name, so subsequent changes on either side can affect the result. Keep the archive private and outside Git. A failed dump may leave a .partial file. A failed transactional restore rolls back. After correcting the cause, retry only if the local schema is absent. If the schema exists, the importer refuses to replace it. A count mismatch occurs after commit. Investigate the source and local rows before continuing. Never reset a volume to bypass the guard.

### Start the application

**Backend terminal** inside backend after import or for an empty database

```powershell
npm run migrate
npx prisma migrate status
npm run build
npm run dev
```

**Frontend terminal** from the repository root

```powershell
cd frontend
npm ci
npm run dev
```

On later starts use `npm run infra:up` then `npm run dev` in backend and `npm run dev` in frontend. The backend generates Prisma Client before starting the API and worker. Repeat npm ci after dependency changes and npm run migrate after new migrations. Stop npm with Ctrl+C, then run `npm run infra:down` in backend. Named volumes survive shutdown. **Never add -v to compose down if you want to keep the data.**

### Render backend and Vercel frontend

[Public API health](https://tomato-live-indiaai-sk.onrender.com/health) · [Swagger UI](https://tomato-live-indiaai-sk.onrender.com/docs/) · [OpenAPI JSON](https://tomato-live-indiaai-sk.onrender.com/openapi.json)

The [Vercel dashboard](https://tomato-live-indiaai-sk.vercel.app) builds from the frontend directory on main. Render runs the web API and dispatch worker together in the backend directory. Both use the same PostgreSQL schema and Redis instance. The free Render service can sleep during inactivity, which pauses the worker as well. Open /health on the backend and confirm the worker is healthy before starting an evaluation.

1. Use render.yaml for the service type, build command, start command and environment variables. Store the database, Redis, authentication, payment and AI credentials only in Render. Set FRONTEND_ORIGIN to the exact production Vercel origin without a trailing slash.
2. The Vercel build uses the public HTTPS Render origin in frontend/vercel.json as VITE_API_ORIGIN. Update it if the service URL changes. The dashboard sends bearer-authenticated requests and SSE directly to Render. Leave it unset for the local Vite proxy.
3. Verify /docs, /openapi.json and /health on Render. Use the Render origin as API_URL for evaluator scripts. Set WEB_URL to the frontend origin for the browser test.

### Alternative single-container deployment

Build from the repository root with `docker build -t tomato-live .`. The image serves the dashboard and API on port 4000 and starts the BullMQ worker in a separate process. The container exits if either process exits. The Docker build context excludes environment files. Run migrations with the same database URLs before startup.

From PowerShell, after choosing your Fly organization and reviewing its billing, create the app once and stage the required secrets from the private file. The following commands expect the project root as the starting directory and a signed-in Fly CLI. Use the app name in fly.toml or change it in both places if taken.

```powershell
node backend/scripts/fly-secrets.cjs --check
if ($LASTEXITCODE) { throw "Check the deployment variables" }
flyctl apps create tomato-live-sk-indiaai --org personal
if ($LASTEXITCODE) { throw "App creation failed" }
node backend/scripts/fly-secrets.cjs --stage
if ($LASTEXITCODE) { throw "Secret staging failed" }
flyctl deploy --ha=false
```

The included fly.toml configures a single always-on evaluation instance in Mumbai. Use a unique app name, set the secrets listed below via the hosting platform, then run `fly deploy --ha=false`. The release command runs migrations. The dashboard is at /, Swagger at /docs, the schema at /openapi.json and the database and worker health check at /health. Confirm the worker field is true before testing.

- Provide DATABASE_URL, DIRECT_URL, REDIS_URL, JWT_SECRET, DEMO_PASSWORD and WEBHOOK_SECRET. Use the organizer's exact signing secret on the isolated evaluation instance. Set GEMINI_API_KEY for AI tool selection.
- ENABLE_EVAL, ENABLE_DEMO, ENABLE_BATCH and ENABLE_SURGE are enabled in fly.toml. Keep the shared demo password private and use synthetic data. Disable evaluation and demo access outside the competition.

### Hosted deployment

Use [Supabase](https://supabase.com/dashboard) and [Upstash](https://console.upstash.com/) in the deployment environment. Set the host's environment variables from the private `backend/.env.deployment` using `.env.deployment.example` as a reference. The runtime reads injected variables and defaults to .env locally. The import and Fly staging scripts read .env.deployment explicitly. Never upload .env to the frontend or commit either secret file.

Use the Supabase session pooler with TLS on 5432 and schema=tomato for both URLs. Use the writable rediss TCP URL for Upstash. Choose regions near the backend. Run npm ci, npm run build and npm run migrate with hosted variables, then run npm run api and npm run worker as separate long-lived processes. Use the evaluation and shared demo flags only on an isolated hackathon deployment. Disable them for real customer data.

| Pool per Node process | Local | Hosted starting point |
| --- | ---: | ---: |
| API | 16 | 3 |
| Worker | 14 | 3 |
| Each script or test process using Prisma | 6 | 1 |

For Supabase session pooler hosts on port 5432 the runtime caps each process at the hosted limits above, including deployments with older, higher environment overrides. Two overlapping revisions can use up to 12 of the 15 sessions, leaving three for migrations and other clients. Demo setup uses a single transaction and retries temporary pool exhaustion.

The DB_*_CONNECTIONS variables override connection_limit in the runtime URL. DIRECT_URL remains separate for the CLI. Allow for replicas, migrations, other clients and provider limits before increasing budgets. Pool wait and transaction acquisition are set to 15 seconds. Interactive transactions have 10 seconds locally and 15 seconds hosted. Pool exhaustion (P2024) returns HTTP 503 DATABASE_BUSY. The API keeps order validation under a row lock and writes the status and event in one statement. The worker expires and requeues offers in batches of up to 100 while skipping locked orders.

Open [the app](http://localhost:5173), [Swagger](http://localhost:4000/docs), [OpenAPI JSON](http://localhost:4000/openapi.json) or [health](http://localhost:4000/health). A healthy worker refreshes its heartbeat at least every 15 seconds. Vite proxies /api to http://127.0.0.1:4000. For a different backend, copy `frontend/.env.example` to `frontend/.env` and set API_PROXY_TARGET. Keep secrets in the backend only.

Build either project with `npm run build` inside its directory. To preview compiled assets, run `npm run preview -- --port 5173` in `frontend` with the Vite development server stopped.

### Multi-account walkthrough

Set ENABLE_DEMO=true and DEMO_PASSWORD in backend/.env. Use a shared demo password only in an isolated environment. Restart the API to seed missing accounts. The original first IDs remain valid. Sign out of old sessions, then open independent tabs. Demo sign-in reads GET /api/demo/accounts and posts role, account_id and password to /api/login. Each JWT is scoped to its selected actor. Omit account_id to use the original first account.

| Role | Accounts | What to try |
| --- | ---: | --- |
| Customer | 10 | Ananya and Vikram can order separately, select a kitchen and tap a delivery pin. |
| Restaurant | 5 | The Spice Kitchen, Deccan Dosa House, Basil & Brick, Camp Biryani and Bund Garden Bowls have distinct menus. The backend prices each item. |
| Rider | 20 | Start Rahul and Amit near The Spice Kitchen. Each has two slots. Other riders stay offline until a ping. |
| Admin | 1 | Pune operations shows online riders, open offers, reservations, assignments and capacity. Select Audit on any listed order to inspect its offer and event history. |

Demo locations and menus are synthetic samples. Names and starting coordinates are seeded into PostgreSQL. Menus live in backend/src/modules/demo/catalog.ts. Delivery coordinates belong to each order. Live positions expire in Redis after 60 seconds. Demo and evaluation orders draw from separate rider pools. An admin can see both.

1. Sign in to both rider accounts in separate tabs and select **Demo ride** without changing their default positions. The admin should see two riders. For predictable results, wait 60 seconds after any other simulated rider stops sending pings.
2. As Ananya, order from The Spice Kitchen and click Pay. In the matching restaurant tab click ACCEPTED then READY. Check the admin audit. Only the nearest eligible rider should receive an active offer.
3. Ignore Rahul's offer. After its 30-second deadline the worker should offer the order to Amit. Accept it. The audit should show one expired attempt and one accepted attempt. Earlier offers cannot claim the order.
4. Use PICKED UP and DELIVERED manually, or enable automatic pickup and delivery in Demo ride. Follow live updates in the customer's tab. Support uses Gemini when configured and falls back to local tool selection. Choose the active destination from the rider's navigation selector when assigned two stops.
5. For the capacity demo, leave only one rider online, disable automatic progression, and place three paid orders at the same restaurant. Accept the first two offers without delivering. The third stays unassigned until a slot is released. Try cancelling a READY order from the admin tab to free a slot.

**Route simulation.** Tap the rider map while offline to choose a starting position. Demo ride follows a direct line by default. Follow roads explicitly sends simulated start and destination coordinates to the OSRM server shown on screen and follows its driving geometry. Use synthetic coordinates only. Set VITE_OSRM_URL in frontend/.env for your own OSRM endpoint and restart Vite. Use the public demo endpoint only for occasional manual checks. GPS mode bypasses OSRM. If road routing fails, movement pauses until you switch modes. Speed controls compress travel time for the demo. The customer ETA remains an estimate at normal travel speed. The load simulator makes no road service calls.

### Watching a delivery

Start both apps, then open independent customer, restaurant and rider tabs. On the rider tab choose **Demo ride** and enable **Follow roads** before accepting an offer. Place and pay for a customer order, then confirm it and mark it READY in the kitchen. Accept the offer and select **Track** on the matching customer order. Use **PICKED UP** at the kitchen and **DELIVERED** at the destination, or enable automatic arrival actions.

The green route shows roads ahead and gray shows traveled distance. The map animates between received positions over 4.8 seconds, so the marker can trail the latest fix by about one update. It stops at the last reported point and respects reduced motion. The assigned demo rider posts the two planned legs to POST /api/orders/:id/route. Redis keeps the version for two hours. The order stream sends geometry when the version changes or the customer reconnects. Subsequent snapshots include remaining metres and ETA. With two assigned orders, only the selected navigation target has active road progress.

Without a shared plan, customers can opt into **Preview the road route** for a dashed kitchen-to-door estimate. It sends only those two pins to the configured OSRM server. Keep demo pins synthetic. The rider's browser never sends device GPS to OSRM. Real GPS and direct simulations use the distance-based ETA. Map tiles and public road directions require internet access.

Run `npm run test:unit` inside frontend for distance and turn tests. The four-role browser smoke test uses a synthetic routing response so its map checks do not require a live OSRM server.

### Gemini support

Create an API key for a free-tier project in [Google AI Studio](https://aistudio.google.com/apikey). Set GEMINI_API_KEY in backend/.env and restart the backend. GEMINI_MODEL defaults to gemini-3.5-flash-lite. Check the project's tier and [limits](https://ai.google.dev/gemini-api/docs/rate-limits) before testing. A key from a paid project can incur charges.

Only the question text and tool definitions go to Google. Use synthetic questions without personal information. The server ignores model-supplied arguments and retrieves the order itself. Inspect the POST /api/support/ask JSON response. The response includes routing=gemini when the provider selects the tool. With a missing key, provider failure or timeout, routing=fallback selects the tracking or delay tool from the question. Both paths read the current authorized order and use the same server-generated answer.

### Contract

Send Authorization: Bearer <token> for authenticated calls. POST /api/eval/actors accepts the exact fixture body in /docs. Tokens last 12 hours. Each invocation creates new actors. Evaluation riders are initially online at near. The fixtures and role-selectable demo login must only be enabled in an isolated environment with disposable data.

- POST /api/orders requires Idempotency-Key. Example evaluation body `{"restaurant_id":"...","total":24900,"delivery_location":{"lat":18.53,"lng":73.87}}`. Use positive integer paise. Omitted coordinates default to the customer location. The storefront uses `items:[{id:0,quantity:1}]` and server pricing. Identical retries return the same order with its current status. Changed input returns 409.
- POST /api/payments/webhook requires X-Signature with t=<seconds>,v1=<hex HMAC-SHA256 of t + "." + raw JSON bytes>. Set WEBHOOK_SECRET to the organizer-provided test value only on the evaluation instance. Five-minute tolerance, exact amount match, unique event and order. Replays return 409. backend/scripts/client.ts demonstrates signing.
- POST /api/orders/:id/status uses `{"status":"ACCEPTED"}`. Restaurant advances PLACED → ACCEPTED after payment, then READY. Assigned rider advances READY → PICKED_UP → DELIVERED. Admin can enact legal transitions. Customers cancel PLACED, restaurants through ACCEPTED, admins through READY. Paid cancellations set refundRequired for manual review.
- POST /api/riders/:id/location accepts lat and lng. GET /api/riders/:id/offers includes expiry. POST /api/riders/:id/offers/:offerId/accept converts an unexpired reservation to an assignment. Status stays READY until pickup.
- GET /api/orders/:id/track sends SSE data snapshots on changes and every ten seconds. Use authenticated fetch, reconnect for a fresh snapshot. ETA uses remaining route metres for a shared demo trip or straight-line distance multiplied by 1.3 otherwise, at 24 km/h with phase allowances. It is an estimate. GET /api/orders/:id includes event history.
- POST /api/support/ask accepts order_id and question. Errors use error.code, error.message, error.request_id and optional validation details.

### Dispatch guarantees

The READY transaction sets dispatchAt on the order. The worker leases rows using FOR UPDATE SKIP LOCKED and sends BullMQ jobs keyed by order ID. A failed enqueue becomes eligible again in three seconds. Redis GEO results are distance ordered within RADIUS_KM. SQL prefilters occupied slots. Inside the reservation transaction the worker locks order then rider, checks fresh GPS and finds an unused slot within capacity. Partial unique indexes enforce one pending or assigned offer per order and per rider slot. Cancellation and delivery close reservations in the order transaction.

The delivery_invariants migration also enforces the following rules in PostgreSQL. Insertions lock the order and the rider, slot numbers are bounded by the rider capacity, and active slots must be unique. The database refuses capacity reductions that would strand reservations. Only one offer can ever carry an acceptance timestamp for an order. Once set, its rider cannot change. Deferred triggers verify the final order and assignment agree at commit. Expiry, cancellation and delivery keep timestamps for auditing. Apply migrations with npm run migrate before starting either backend process. Use migrations instead of db push because Prisma models do not describe these triggers or partial indexes.

Acceptance locks in the same order, checks database wall time and rejects expired offers even if the sweep is delayed. Expiry requeues the order, skipping recent candidates for 60 seconds from offer creation. A silent rider is excluded from new work. An already picked-up order is never automatically transferred. Locations overwrite a single Redis value with a TTL and update spatial and last-seen indexes. Stream notifications use Pub/Sub and periodic snapshots repair missed messages.

ENABLE_BATCH=true restricts additional reservations to pickups within 1 km and drop-offs within 2 km. GET /api/riders/:id/itinerary returns the shortest straight-line sequence among the pickup and drop permutations for each pair, with pickups first. The rider view follows the recommended next stop and permits manual selection. Road geometry is calculated separately per leg.

ENABLE_SURGE=true compares unreserved READY orders at the restaurant with free local rider slots. When demand exceeds supply or the order has waited 60 seconds, the worker searches up to twice the configured radius, preserving nearest-first order and all reservation checks. The default radius is 5 km.

The login and fixture endpoints share a 30 requests/minute IP limit. Authenticated calls use Redis counters per actor with a separate 30/minute support allowance and 3,000/minute allowance for other requests. Limits return HTTP 429.

### Verification

For local testing, set `API_HOST=127.0.0.1` and `ENABLE_EVAL=true` in `backend/.env`, then restart `npm run dev`. The API reads this switch on startup. Setting it in the test terminal alone does not enable the fixture endpoint. Disable it again after testing.

Run the following commands from `backend` against a fresh isolated stack with ENABLE_EVAL=true, API and worker running. Tests create persistent actors and orders. The race tests and saturation test also access the database and Redis directly. Keep API_URL, DATABASE_URL and REDIS_URL pointed at the same isolated deployment. Enable the demo as well to exercise the admin cancellation race. Stop both backend processes before running npm run build on Windows, since the build regenerates Prisma Client. Avoid multiple simulators in the same zone. Allow previous riders to go offline before repeating a run.

```sh
npm test
npm run test:saturation
npm run simulate -- 300 120
```

For a mobile browser smoke test, enable the demo, provide DEMO_PASSWORD in the test terminal environment and run `npm run test:browser` from `frontend` with all three processes running. The test defaults to http://localhost:5173. Set WEB_URL to override the frontend address. It uses installed Microsoft Edge in headless mode. Set BROWSER_CHANNEL=chrome to use Chrome. Use an idle demo kitchen and leave other riders offline. The script opens seven accounts and follows its own order through delivery.

The saturation test submits 50 orders to a single two-slot rider and checks slot intervals and accepted order IDs. The main simulator defaults to 200 orders, 100 riders, 5 restaurants and 10 customers. It spreads creation over 70% of the specified duration, updates GPS every five seconds, polls offers, accepts, picks up and delivers. It fails on duplicate observed assignment, capacity overflow, API errors or backlog at cutoff. Reported p95 includes client polling and acceptance.

A historical benchmark before the multi-account changes on Node 22 with local PostgreSQL and Redis, using an isolated database and no competing build, completed 300/300 deliveries within 120 seconds. The database recorded 300 offers for 300 distinct orders with maximum slot 2. The p95 from READY to offer was 1.62 seconds and p95 through acceptance was 5.31 seconds. Earlier runs encountered transaction timeouts and backlog under contention. Treat these measurements as local results, not a deployment SLA. Rerun on the target host.

### Automatic simulation audit

Run `npm run simulate -- 300 120` in backend with the API and worker running and ENABLE_EVAL=true. The simulator needs read access through DATABASE_URL to the same PostgreSQL database as API_URL. It creates 100 new riders with two slots each. After the rider window it reads one repeatable-read snapshot and checks customer API responses. Allow extra time for these checks.

Fresh customer IDs isolate the run, including committed orders whose placement response was lost. The audit checks each order for exactly one accepted offer and one ASSIGNED event, then compares the rider with the order record and the observed acceptance. Expired, unaccepted offers are legal. Unrelated historical orders are ignored. Any outside order offered to a fresh rider or outside rider offered a run order is reported as interference and fails the run.

Every rider appears in the terminal table, including idle riders. `peakReserved` counts simultaneous pending and accepted reservations from creation until release. `peakAccepted` counts the accepted subset. A slot released and reused at the same recorded millisecond counts once. Capacity is read from the rider row, so leave fixture capacities unchanged during the run. The check also rejects out-of-range slots and overlapping use of one slot.

A successful run prints **Simulation PASS** and exits with code 0. Missing deliveries, API errors, inconsistent histories, scope issues and capacity violations fail the run. The simulator writes `backend/tmp/simulations/<run-id>.json` with the summary, rider table, order checks, reservation timestamps and error details. The folder is ignored by Git. Fixture creation or database errors can prevent report generation and cause a nonzero exit.

### Continuous integration

GitHub Actions installs PostgreSQL and Redis directly on the disposable Ubuntu runner. It builds both projects, applies migrations and runs integration tests without accessing your cloud databases.
