# BRIVS AI — Operations Runbook & Hardening Guide

Plain-language guide for running BRIVS AI solo with minimal upkeep, moving to a custom domain, and preparing for future mobile apps.

---

## Phase 0: Codebase Inventory & Baseline

**No Git History Note:** This container does not include a `.git` folder, so changes could not be diffed automatically against earlier commits. No existing features, routes, or payment methods were removed during this hardening pass.

### Pages & Workspaces (`src/App.tsx`)
| View ID | Label | Notes |
| --- | --- | --- |
| `home` | Home Launchpad | Primary entry screen (eager loaded) |
| `trading` | Market Workspace | Live chart, fullscreen, AI analyst (`?start=spy` supported) |
| `chat` | Ask Anything | Streaming chat & attachments |
| `make` | Make Something | Project generator |
| `tools` | Money & Tools | Calculators & utilities |
| `hub` | Notes, Email & Ops | Workspace ops & email drafting |
| `images` | Image Studio | SVG / raster generation |
| `workflows` | Get Things Done | Multi-step workflow builder |
| `research` | Research Anything | Structured research briefs |
| `files` | Work With Files | File analysis |
| `copilot` | Screen Copilot | Browser screen share vision assistant |
| `plans` | Plans & Usage | Venmo checkout, access codes, optional Stripe card checkout |
| `admin` | Admin & Revenue | Creator-only metrics, Venmo queue, runtime/Stripe/track record |
| `legal` | Privacy & Terms | Also reachable via `/privacy` and `/terms` |
| `?hud=1` | Trading HUD | Lightweight standalone HUD mode |

### API Endpoints (`server.ts` — also aliased under `/api/v1/*`)
- **Health:** `GET /api/health`, `GET /api/health/live`, `GET /api/health/ready`
- **Billing & Stripe:** `GET /api/billing/me`, `POST /api/billing/notify-venmo`, `GET /api/billing/stripe/status`, `POST /api/billing/stripe/checkout`, `POST /api/billing/stripe/portal`, `POST /api/webhooks/stripe` (raw body + HMAC signature check)
- **Email (Resend):** `GET/POST /api/email/preferences`, `POST /api/email/welcome`, `POST /api/email/send-brief`, `GET/POST /api/email/unsubscribe`
- **Admin (verified email only):** `GET /api/admin/analytics`, `GET /api/admin/reconcile`
- **Market Data:** `GET /api/market/search`, `GET /api/market/chart` (fresh cache + 24h stale fallback), `GET /api/market/scanner`, `GET /api/market/track-record`
- **AI Routes:** `/api/ai/chat`, `/api/ai/make`, `/api/ai/workflow-generate`, `/api/ai/workflow-step`, `/api/ai/analyze-market`, `/api/ai/trade-playbook`, `/api/ai/chart-assistant`, `/api/ai/review-trades`, `/api/ai/research`, `/api/ai/analyze-file`, `/api/ai/enhance-prompt`, `/api/ai/generate-image`, `/api/ai/analyze-chart-image`, `/api/ai/backtest-review`, `/api/ai/watchlist-plan`, `/api/ai/analyze-screen`, `/api/ai/workspace-assist`, `/api/ai/draft-email`, `/api/ai/daily-brief`, `/api/ai/screen-followup`

### Baseline Measurements (Before Hardening)
- `dist/assets/index-*.js`: **1,844.81 kB** (`473.40 kB` gzip) — single eager bundle
- `dist/assets/index-*.css`: **72.05 kB** (`11.78 kB` gzip)
- Unit tests: **49/49 passing**
- `bun audit`: **0 high/critical**, **0 runtime deps flagged** (3 moderate in dev/build-only transitive deps: `glob`, `minimatch` via `eslint` and `vite-plugin-pwa`)

---

## Remaining Risks & Honest Caveats (Cannot Be Fully Solved in Code Alone)

1. **In-memory server state:** Rate-limit buckets, AI cache, daily spend counter, email retry queue, Stripe subscription/webhook ledger, and the AI analysis track record live in Node memory. They reset on server restart and do not share across multiple instances. Before scaling beyond one Render instance or relying on Stripe as your sole source of truth, back the Stripe ledger and webhook idempotency table with Firestore (via server-side Admin SDK on a paid project) or managed Postgres.
2. **24-hour provisional Venmo pass (`firestore.rules` lines 244–259):** Authenticated users can currently submit a pending Venmo request and receive a 24-hour provisional pass before payment is manually confirmed. This was left unchanged because altering existing access rules requires your explicit approval.
3. **Yahoo Finance public endpoints:** Market charts and symbol search use Yahoo Finance's unauthenticated public endpoints. **Before commercial launch on a custom domain or mobile app**, verify redistribution/licensing terms or switch to a licensed market data provider (e.g., Polygon, Alpaca, Twelve Data, or IEX/FMP commercial tier).
4. **Mobile app store billing:** When you build an iOS or Android app later, Apple App Store and Google Play rules restrict using web Stripe Checkout directly for digital subscriptions unlocked inside the native app. Plan to offer native in-app purchases (RevenueCat / StoreKit / Play Billing) or clear reader/web rules when submitting to stores.
5. **Render Free tier cold starts:** Render's Free web service spins down after inactivity and causes slow first loads. Upgrade to **Starter ($7/mo)** minimum for always-on uptime.

---

## One-Page Manual Dashboard Checklist

### Render Dashboard
- [ ] Plan: **Starter ($7/mo)** or higher to avoid cold starts
- [ ] Health Check Path: `/api/health/ready`
- [ ] Build Command: `bun install --frozen-lockfile && npm run build`
- [ ] Start Command: `node --import tsx server.ts` (or `npm run start:tsx`)
- [ ] Auto-Deploy: Enabled on `main` (GitHub CI must pass first)
- [ ] Env Vars: Set `BASE_URL`, `ALLOWED_ORIGINS`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `EMAIL_UNSUBSCRIBE_SECRET`, and (when ready) `STRIPE_*`

### Stripe Dashboard (When Enabling Card Payments)
- [ ] Create 3 recurring monthly products: Standard ($5), Pro ($15), Ultimate ($35)
- [ ] Copy price IDs into `STRIPE_PRICE_STANDARD`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ULTIMATE`
- [ ] Add webhook endpoint: `https://<your-domain>/api/webhooks/stripe`
- [ ] Subscribe webhook to: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_succeeded`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`
- [ ] Copy signing secret to `STRIPE_WEBHOOK_SECRET`
- [ ] Test end-to-end with `sk_test_...` keys and Stripe test card `4242...` before switching to `sk_live_...`
- [ ] Enable Stripe Customer Portal (allow cancel & card updates)

### Resend & Domain DNS
- [ ] Verify your custom sending domain in Resend (SPF + DKIM DNS records)
- [ ] Set `RESEND_FROM_EMAIL=BRIVS AI <notifications@yourdomain.com>`
- [ ] Verify `EMAIL_UNSUBSCRIBE_SECRET` is a fixed random string so unsubscribe links remain valid after restarts

### Firebase Backups
- [ ] In Firebase / GCP Console, enable scheduled Firestore exports (PITR or daily export to Cloud Storage) so user data is recoverable if accidentally overwritten.

### Low-Cost Monitoring & Alerts
- [ ] **UptimeRobot or Better Stack (free tier):** Poll `https://<your-domain>/api/health/ready` every 5 minutes and email on 2 consecutive failures
- [ ] **Error tracking:** Optional free tier of Sentry (`@sentry/node` + `@sentry/react`) if you want automatic stack traces emailed to you
- [ ] **Stripe alerts:** Turn on email alerts for failed webhooks and disputes inside Stripe Settings

---

## Custom Domain Move & Rollback Plan

1. Add your custom domain in **Render → Settings → Custom Domains** and add the CNAME/ALIAS DNS records Render shows.
2. Wait until HTTPS certificate status reads **Verified**.
3. Update `BASE_URL=https://yourdomain.com` and `ALLOWED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com` in Render env vars.
4. Update the Stripe webhook URL to `https://yourdomain.com/api/webhooks/stripe`.
5. Update Firebase Authentication → **Authorized domains** to include `yourdomain.com`.
6. Update `RESEND_FROM_EMAIL` to use your verified domain.
7. Test sign-in, chart loading, AI analysis, and `/privacy` + `/terms`.
8. **Rollback:** Restore `BASE_URL` to the `onrender.com` URL and point Stripe webhook back to `onrender.com` — DNS records can remain while debugging.

---

## Incident Playbooks

- **Bad deploy:** Render Dashboard → **Deploys** → click the previous green deploy → **Rollback to this deploy**.
- **Site down:** Check `/api/health/live` first. If unreachable, check Render Logs and recent deploy; trigger Manual Restart if event loop hung or memory spiked.
- **AI provider down:** Check `/api/health/ready` and **Admin → Operations Health**. The server automatically falls back across Gemini → Groq → OpenRouter → deterministic quant readout.
- **Leaked or rotated key:** Generate a new key at the provider (Gemini/Stripe/Resend), paste into Render Environment, save (auto-restarts), then revoke the old key.
- **Failed customer payment / mismatch:** Check **Admin → Stripe Card Billing → Reconcile** and confirm the event inside Stripe Dashboard → Webhooks. Re-send failed webhook events directly from Stripe if needed.

---

## Proposed Cuts & Simplifications List (NOT Applied — Awaiting Your Approval)

Nothing below has been removed. Approve any item you want trimmed later to reduce upkeep:
1. **Unify `MakeWorkspace`, `WorkflowsWorkspace`, and `OpsWorkspace`** into one streamlined workspace (many overlapping prompt templates).
2. **Consolidate `TradingWorkspace` secondary tabs** so Market Workspace terminal is the single obvious front door.
3. **Retire manual Venmo 24h provisional pass** once Stripe live billing is turned on (removes the main unpaid-access risk and manual approval queue).
4. **Compress large public icon assets:** `public/pwa-maskable-512x512.png` (536 KB) and `public/brivs-icon.jpg` (354 KB) can be compressed under 60 KB each for faster mobile installs.
5. **Drop unused `eslint` from runtime `dependencies`** (move to `devDependencies` alongside `@firebase/eslint-plugin-security-rules`) after verifying Render's build command installs devDependencies.

---

## Verification & Rollback Steps (Per Phase)

- **Automated check:** Run `npm run lint && npm run test && npm run eval:chart && npm run build`.
- **Health check:** `curl -i http://localhost:3000/api/health/live` and `curl -i http://localhost:3000/api/health/ready`.
- **API v1 alias check:** `curl -s http://localhost:3000/api/v1/health | head -c 200`.
- **Headers check:** Confirm `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` are present on API responses.
- **Rollback any phase:** Revert the corresponding commit in GitHub and redeploy in Render; because Stripe routes and `BASE_URL` are strictly env-gated, leaving `STRIPE_*` unset keeps the existing Venmo flow 100% intact.
