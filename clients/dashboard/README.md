# Trislab — Dashboard

Tenant-facing dashboard for the Trislab framework. Shows realtime telemetry over Server-Sent Events, current-period usage vs. plan limits (Recharts), and billing history.

Built with React 19, Vite 8, TypeScript 6, TanStack Query, React Router, Tailwind 4 + shadcn/ui, and Recharts. Standalone — not part of a pnpm workspace — so it plugs into .NET Aspire as a plain `ExecutableResource`.

## Prerequisites

- Node.js 24, as the images and CI use
- The API running (locally or remote)

## Install & run

Two options — pick whichever matches how you want to develop.

### Option A — run everything through Aspire (recommended)

The AppHost launches Postgres, Valkey, rustfs storage, the API, the admin app, **and** this dashboard together, with `API_UPSTREAM` wired via service discovery.

```bash
npm install --prefix clients/dashboard   # one-time
dotnet run --project src/Host/App.AppHost
```

Aspire dashboard exposes `app-dashboard` on <http://localhost:20106>.

### Option B — run the frontend standalone

Useful when the API is already running elsewhere.

```bash
cd clients/dashboard
npm install
npm run dev          # http://localhost:20106
```

The dev server proxies `/api`, `/bff` and `/storage` to the app's web app (below). The ports are those of `ports.json` ([docs/local-ports.md](../../docs/local-ports.md)).

## Scripts

| Script            | Purpose                              |
|-------------------|--------------------------------------|
| `npm run dev`     | Vite dev server on port 20106        |
| `npm run build`   | `tsc -b` + `vite build` → `dist/`    |
| `npm run preview` | Preview the production build         |
| `npm run lint`    | ESLint (flat config)                 |

## Configuration

The dev server passes `/api`, `/bff`, `/storage` and `/config.json` to the dashboard's web app
(`src/Host/App.Web`, `WEB_UPSTREAM`, which the AppHost sets, or `http://localhost:20104`), as in the image.

At runtime the app reads `/config.json`, loaded by `src/env.ts` before React mounts. The web app answers it
with the `PLATFORM_*` and `PUBLIC_*` settings only, and `PUBLIC_SSO_PROVIDERS`; without `WEB_UPSTREAM`
(the Playwright tests), Vite serves `public/config.json`. Never give a secret a `PUBLIC_` name. The settings:

| Setting | Purpose |
|---|---|
| `PUBLIC_DEFAULT_TENANT` | Default tenant for unauthenticated calls (`root` when unset) |
| `PUBLIC_DEFAULT_LANGUAGE` | The UI language when the user has chosen none and the browser asks for none we have: `en-US` (when unset) or `sl-SI` |
| `PUBLIC_DEMO_MODE` | `true` shows the demo sign-in; set it where `SEED_DEMO` is true |
| `PUBLIC_INACTIVITY_IDLE_MS`, `PUBLIC_INACTIVITY_WARNING_MS` | Idle sign-out timing |
| `PUBLIC_SSO_PROVIDERS` | Written by the web app: the single sign-on providers its BFF offers, comma-separated |

To add one, set it on the app, add it to `public/config.json`, and read it in `src/env.ts`.

## Architecture

```text
src/
├── api/                  # Typed API clients (billing, usage, subscription)
├── auth/                 # Sign-in through the BFF; session-store.ts holds who is signed in, in memory
├── components/
│   ├── layout/           # Sidebar, Topbar, AppShell
│   ├── sse/              # SseStatusBadge, LiveFeed
│   └── ui/               # shadcn primitives
├── lib/                  # api-client, query-client, cn
├── pages/                # Overview, Activity, Invoices, Login, NotFound
├── sse/
│   ├── sse-api.ts        # POST /api/v1/sse/token
│   └── sse-context.tsx   # SSE connection manager (fetch-based streaming)
├── styles/globals.css    # Tailwind 4 CSS-first + shadcn variables
├── App.tsx, main.tsx, routes.tsx
```

### Server-Sent Events

EventSource can't send an `Authorization` header, so the flow is:

1. `POST /api/v1/sse/token` (authenticated) — returns a short-lived opaque token.
2. `GET /api/v1/sse/stream?token=<guid>` (anonymous, token-gated) — holds a long-lived `text/event-stream` response.

This app uses **fetch streaming** (not the native `EventSource` API) so it can:

- Mint a fresh single-use token on every (re)connect without relying on the browser's auto-reconnect, which would replay the already-consumed token and get 401'd.
- Use an explicit exponential backoff (1s → 30s).

The `SseProvider` in `src/sse/sse-context.tsx` is mounted inside `AppShell`, so the stream is active only when authenticated. A bounded ring buffer (200 events) is exposed via `useSse()` and consumed by `LiveFeed` and `SseStatusBadge`.

### What the overview shows

- **Usage this period** — current-month `UsageSnapshots` rendered as a bar chart of used vs. plan limit. Overage bars turn red.
- **Subscription** — plan key, status, and validity window from `GET /billing/subscriptions/me`.
- **Live activity** — rolling feed of SSE events as the backend publishes them.

## Authentication flow

No token in the browser (D-46). The web app's BFF keeps the tokens in its session and gives the browser an
httpOnly cookie; it refreshes the tokens, and revokes the session at sign-out (`POST /bff/logout`). The app
asks `GET /bff/session` at start, then `GET /identity/me` and `GET /identity/permissions`. `apiFetch` sends
the cookie and `X-CSRF` on every call; a `401` ends the session. A single sign-on starts at
`/bff/sso/{provider}/login` and comes back for the authenticator code or the tenant when the account needs one.

## Production build

The `Dockerfile` builds the image the platform deploys, from the repository root: `npm run build` emits
`dist/`, served by the web app (`src/Host/App.Web`, the chiseled ASP.NET runtime, non-root, port 8080) with
nginx's security headers. Its BFF passes `/api` to the API with the session's token, and it passes `/storage`
to the storage service on the page's own origin. See `docs/architecture.md` at the repository root.
