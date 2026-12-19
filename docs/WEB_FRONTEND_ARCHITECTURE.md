# Phase 7.5 web frontend architecture

## Decision WEB-01

The previously separate Next.js checkout sample contains display-only demo data and relaxes TypeScript build checks. The maintained renderer in pos-app/src already implements the scoped API-driven Phase 1–7 workflows and the Embra design system. The primary operational browser application is now pos-app/web, a Next.js Pages Router application sharing the React 18 screens, Tailwind styles, font assets, money display helpers and renderer interface with Electron. The sample in pos-checkout-screen remains intact. Next.js 16.5.1 is pinned, and the build emits a React 18 deprecation notice. A coordinated React 19 migration should be an independent, tested compatibility change.

The application loads the existing screen tree client-side after establishing the browser transport. This avoids dependence on server rendering for private operational state and preserves the desktop controls. The browser calls only same-origin API routes. The server validates and translates the existing typed operations to the loopback NestJS core API. No database adapter, allocation logic, pricing, inventory mutation or payment state machine runs in Next.js.

```mermaid
flowchart LR
  W[Browser operational screens] -->|Same-origin cookie and request binding| N[Next.js gateway]
  E[Electron renderer] --> I[Sandboxed preload / desktop API client]
  N -->|REST bearer| B[NestJS core API]
  I -->|REST bearer| B
  B --> P[(PostgreSQL with RLS)]
  B -->|Scoped invalidations over WebSocket| N
  N -->|Server-sent events| W
```

The browser and Electron share the channel-to-input translation and operation key extraction. The desktop still has the native filesystem and recovery boundary. Browser PDF/Excel downloads use the existing backend artifact endpoints, and report that the download was requested. Browser print uses the existing print-only receipt view. The installation operator provisions the first user or tenant through the existing controlled backend procedure. Customer booking currently requires a dedicated, authenticated booking-channel principal.

## Running locally

From pos-app, install dependencies using the tracked npm locks, including services/core-api. Start the core API only with its existing prepared, authorized target. For a developer-managed local API at 127.0.0.1:3210, set POS_WEB_API_URL=http://127.0.0.1:3210 and POS_WEB_ORIGIN=http://127.0.0.1:4317, then run npm run web:dev -- --port 4317. The origin must exactly match the browser URL. npm run web:build followed by npm run web:start -- --port 4317 serves the production build. The server listens on loopback. Do not use a live database for testing.

npm run test:web builds both applications and runs a guarded disposable database, dynamic API and Next ports, and isolated Playwright context. Chromium sandboxing remains enabled. Screenshots and automated axe findings are written to pos-app/artifacts/web-review. For an external HTTPS origin, arrange an authorized TLS reverse proxy in front of loopback Next, configure the exact HTTPS origin and use a trusted TLS backend. POS_WEB_ALLOW_LOCAL_HTTP=yes is an explicit local plaintext-hop exception behind a TLS proxy, requiring installation review. No TLS deployment has been performed.

## Transport and resilience

Backend route input/output schemas are checked at the gateway. Backend session tokens remain in HttpOnly SameSite=Strict cookies, with Secure and __Host- prefix when HTTPS is configured. An independent per-session random binding sent in an explicit request header prevents old tabs from issuing operations under a cookie rotated by another tab. Every request still goes through backend authorization. Reload explicitly restores the current authorized session and rebuilds the screen state. The gateway refuses bootstrap operations and desktop-local recovery operations.

Browser command execution uses the existing financial and restaurant mutation keys. Ambiguous outcomes keep a key and SHA-256 input digest per user/tenant/branch/operation in tab session storage, without recording the request body. The next matching operation reconciles through the existing backend endpoint before reusing a committed key; a different intent after a previous commit requires review. A closed tab loses this local journal; cross-device reconciliation and stronger persistent command recovery remain open. No offline financial or reservation command queue is introduced.

The real-time server receives scoped, authorized WebSocket invalidations from the core API. The browser receives only corresponding identifiers and cursors using same-origin SSE. On reconnect the backend ready event prompts an authorized snapshot refresh. Restaurant screens use their existing resource invalidation hooks; retail snapshots use SYNC. SSE responses disable intermediary transformation/buffering. Native reconnect handles interrupted streams, and bounded exponential backoff reopens streams that permanently close after a temporary HTTP failure. The socket is bounded and re-established periodically. Backend loss and stream reconnection are surfaced separately. Existing durable outbox and transaction authority are retained.

The app and fonts are local to the branch server and do not require a public internet connection. WAN and cloud/license/AI status require the corresponding future services. A disconnected browser cannot confirm mutations, and service-worker caching of private operational state is deferred.

Branch-local date and time rendering uses the active scope timezone. When an availability response supplies an instant, the selected wall time is sent with its matching UTC offset, preserving repeated DST occurrences. The backend remains responsible for validation and allocation. The floor editor fits the initially visible canvas, allows explicit fit and zoom, and keeps physical identifiers stable. Configuration forms call the existing floor, zone, table, approved combination and adjacency operations.
