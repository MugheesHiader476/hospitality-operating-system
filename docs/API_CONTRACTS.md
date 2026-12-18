# API contracts

See [the executable P2 contract](#executable-retail-subset-for-pos-08) for current behavior. The proposed resources below span later phases.

## Target contracts

OpenAPI 3.1 is the Phase 2 REST contract target. These resource shapes describe behavior for implementation. Scoped branch routes below use prefix `/v1/branches/{branchId}`. Public branch lookup resolves branch ownership server-side.

| Principal | Method and path | Behavior |
| --- | --- | --- |
| Public or staff | GET `/availability`; POST `/reservations` | Query party, branch wall time plus zone/offset, accessibility, expected duration and preference. Return bookable options with as-of time and policy. Create executes allocation and returns committed receipt or reason/alternatives. |
| Scoped guest or staff | GET/PATCH `/reservations/{id}`; POST `/reservations/{id}/cancel` or `/check-in` | Scoped access via staff grants or guest token. Modify with resource version. Check-in uses purpose-scoped QR or staff confirmation. |
| Scoped guest or staff | POST `/queue`; GET `/queue/{id}`; POST `/queue/{id}/arrive`, `/cancel`, or `/accept` | Register needs, show own status and wait range, confirm arrival, cancel or accept a versioned offer. |
| Scoped guest or staff | GET `/menu`; POST `/sessions/{id}/requests` or `/feedback` | Publish menu availability. Session token bounds assistance, bill and feedback to a guest's session. Optional preorders and online payment are later integration contracts. |
| Manager | GET `/floor-plan`, `/tables/{id}`; PUT `/layouts/{id}`; POST `/layouts/{id}/publish` | View live dimensions and evidence separately. Edit drafts, validate capacity/paths/camera regions and publish under version. |
| Staff and manager | POST `/sessions`; POST `/sessions/{id}/actions`; POST `/tables/{id}/actions`; POST `/evidence/{id}/reviews` | Seat, move, adjust verified guest count, depart, clean, declare readiness or correct permitted events through validated commands. Require reasons for overrides. |
| Waiter / supervisor | GET `/assignments`, `/shifts`, `/tasks`; POST `/tasks/{id}/actions` | Scoped assignment, acknowledge, complete and escalate. Return timers and deadlines in UTC. |
| Staff, kitchen, cashier | POST `/sessions/{id}/orders`; GET `/kitchen/queue`; POST `/orders/{id}/item-actions`; POST `/bills/{id}/payments` | Submit priced items, accept or prepare at stations, confirm quantities, cancel or reopen, store payment records and reconcile scope. |
| Manager and owner | GET `/reports/{metric}`, `/forecasts`; POST `/exports`, `/assistant/queries` | Serve filterable scoped aggregates with freshness and completeness, estimate intervals and cited managerial evidence. Export grants checked at generation and retrieval. |
| Manager with video grant | POST `/cameras/{id}/stream-grants` | Issue a short-lived broker credential for one tenant/branch/camera and purpose. Audit grant and use. |
| Device | POST `/v1/edge/batches` | Authenticated idempotent evidence and health ingestion. Return durable per-item accept/reject and producer checkpoint. |
| Provider adapter | POST `/v1/integrations/{integrationId}/events` | Verify signed callbacks, enforce assigned branch and replay protection, deduplicate provider event and preserve reconciliation metadata. |

Mutations use `Idempotency-Key`, strict JSON schemas, scoped authorization and `If-Match` or explicit expected version for existing aggregates. `201` means committed creation. `202` is for explicitly asynchronous operations, such as exports, with status location. Use consistent problem details, including stable code, safe detail and correlation ID. Use `409` for inventory or idempotency conflicts, `412` for stale version, `422` for invalid time/constraints, `429` with retry guidance for limits and `503` when authority is unavailable. Resource responses for unauthorized guest or tenant scopes avoid revealing existence. Mutation retries are bounded and distinguish provisional results from committed receipts.

## Staff real-time access

Authenticate the upgrade, require explicit branch and topic membership, bound connections and payloads, verify browser origin, and recheck grants on reconnect and sensitive fan-out. Fetch a snapshot with sequence watermark, then apply scoped deltas in order. Resume from an authorized cursor where retained. On gaps or retention expiry fetch a fresh snapshot. Publish freshness, last update and degraded flags. Guest access stays restricted to narrowly scoped reservation, queue and session updates as needed.

## Desktop compatibility and extensions • POS-08, ORD, INV

P2 starts the v1 contract in one isolated scope. P3 gates deployment to more scopes. Keep channel names temporarily, translate old requests in Electron main, ignore actor arguments and validate returned DTOs. Version IPC payloads independently of UI releases. Preserve existing public result shapes until migration tests pass.

| IPC group or new command | Branch v1 route | Authorized effect |
| --- | --- | --- |
| Auth | POST `/v1/sessions`, DELETE `/v1/sessions/{id}`, POST `/v1/sessions/{id}/step-up` (global) | Enrolled user login, revoke or satisfy MFA. Bootstrap separate local provisioning only |
| Products, stock | GET `/products`, PATCH `/products/{id}`, POST `/stock/{id}/movements` | Cursor/search, price version, signed quantity and reason. Filter costs by capability |
| Complete, today, invoice | POST `/quotes`, POST `/sales`, GET `/sales/{id}`, GET `/sales?day=…` | Price accepted SKUs, quote/version, tender, optional authorized account → scoped committed receipt. Own-history filter for cashiers |
| Void, debts | POST `/sales/{id}/void`, POST `/accounts/{id}/repayments` | Authorized reason and disposition, memo and FIFO allocations returned |
| Users/settings | GET `/members`, PATCH `/members/{id}`, PUT `/policies/{id}` | Versioned changes and sanitized settings. Separate role grants and review |
| Reports/audit/backup | GET `/audit`, POST `/backup-jobs`, GET `/backup-jobs/{id}` | Filtered read or asynchronous protected archive. Maintenance restore outside public API |
| Hospitality | POST `/orders` for takeaway, POST `/menus/{id}/publish`, POST `/recipes`, POST `/stock/{id}/waste`, POST `/bills/{id}/split`, POST `/payments/{id}/refunds` | Versioned parent, quantities and approved policy. Require additional grants for waste or refund |
| Retry recovery | GET `/commands/{key}?operation=…` | Own outcome only after reauthorization. Unknown state prompts reconciliation with original key |

Request example by shape — `POST /sales` carries `quoteId, quoteVersion, lines[{productId,quantity}], tender{method,minor,currency}, accountId?`. Result includes `saleId, invoice, version, paymentStatus, amounts{net,applied,change,due}, receiptId, committedAt, eventCursor`. Monetary fields are integer strings. Timestamps carry UTC offset. Return `409 PRICE_CHANGED` with a fresh quote reference for explicit acceptance. A pending payment intent is never represented as a settled sale. Reject unknown fields, oversize batches and client-supplied authority. Document max lengths, enums, pagination and problem examples in generated OpenAPI and test compatible old clients before changing versions.

## Executable retail subset for POS-08

Use the generated [OpenAPI 3.1 description](../pos-app/services/core-api/openapi.json) and [46-channel mapping](../pos-app/services/core-api/ipc-registry.json) for current traffic. Earlier quote, MFA, API examples and hospitality resources describe the target. ADR-021 keeps the verified retail workflow during this transition. All branch operations use the literal `local`. Setup and sessions are global v1 routes. Public health, readiness, version and setup status have no sensitive response fields. Provisioning also requires the installation secret. Send JSON for POST, PATCH and PUT, including `{}` for an empty body. Login returns the credential only in `X-Session-Token`. Send it as a Bearer credential from trusted native code. Origin, browser cookies, unexpected hosts and preflight requests are refused.

The service validates cash amounts in major PKR units to two places and recomputes totals against server data. Send a UUID `Idempotency-Key` on the twelve keyed changes listed by the registry. A repeated identical command returns the previous result. Actor or payload mismatch returns 409. Use `GET /commands/{key}` for an authorized outcome. `POST /commands/{key}/reconcile` serializes against the writer, returns the committed state or closes an absent key permanently. A conflicting later use fails. The desktop records the operation key and payload digest per actor and financial operation before submission, without storing the customer or payment body. An ambiguous outcome survives a desktop restart in that profile. Review an earlier committed bill if the new request differs. Manual review remains necessary after profile loss.

`POST /exports/sales` with `Accept: application/pdf` returns a PDF. Default JSON carries the escaped desktop print document. `POST /exports/workbook` returns SpreadsheetML. File saves occur on the desktop. Backup jobs are synchronous. Restore, arbitrary file selection and raw snapshot reads have no HTTP handlers. Problems carry code, status, safe detail and request correlation. Documentation is generated locally and has no public interactive route.

## v1.1.0 • Phase 3

[Generated API](../pos-app/services/core-api/openapi.json) and [IPC mapping](../pos-app/services/core-api/ipc-registry.json) are the per-operation records for validation, security, permissions, ownership, response filtering, transactions, events and audit. The 51 REST operations and 46 IPC mappings from the checkpoint remain represented. The registry now counts 75 REST operations including service probes, and 47 IPC mappings including local-only methods. Regenerate with `npm run api:build && npm run api:spec` and check with `npm run test:boundaries`.

| Paths added | Verbs | Authority |
|---|---|---|
| `/v1/tenants` | POST | Controlled provisioning with owner, profile and locale |
| `/v1/sessions/current/scopes`, `/v1/sessions/current/scope` | GET, POST respectively | List own authorized choices or rotate to an active pair |
| `/organization` | GET, PATCH | Read current business, owner edits |
| `/properties`, `/outlets` | GET, POST, PATCH on /:id | Owner manages only the current tenant |
| `/memberships`, `/access-roles` | GET, PUT | Owner manages branch assignments and tenant role definitions |
| `/permissions` | GET | Owner reads assignable grants |
| `/configuration`, `/preferences` | GET, PUT respectively | Effective settings and own permitted overrides |
| `/devices`, `/devices/seen`, `/devices/revoke` | GET and POST on collection, POST on actions | Authorized device manager in current branch |
| `/catalogue`, `/categories` | GET, POST respectively | Business catalogue and category creation |

Relative paths above use `/v1/branches/local`. Local always means the authenticated selection. Both scope headers are forbidden. A switch proposes only tenantId and branchId and returns a new session header and user projection. The renderer never receives bearer material. Existing product creation accepts an optional catalogueId validated against name, category, tenant and grant. Reads and mutations, invoice lookup, retries, diagnostics, history, audit and artifacts resolve inside the selected scope. Denied access may return 403, scoped absence 404 or a domain conflict/validation failure. Responses never confirm the foreign owner.

Strict DTOs, issued credentials, server-side resource checks and branch keys apply independently. Only commands in `mutations` use UUID receipt replay. Reconcile ambiguous provisioning or administrative creates by reading authorized state before repeating. No automatic retry contract for other POSTs. Backup jobs create branch extracts, verification checks a registered checksum and both restore channels remain local legacy only.

## Phase 5 restaurant implementation (17 December 2026)

See [RESTAURANT_DOMAIN.md](RESTAURANT_DOMAIN.md), which is generated from code: 22 `rest_*` relations, 38 operations and 41 event kinds.

## Phase 7 reservation routes (17 Dec 2026, commit e98f1dc)
There are 26 routes under `/v1/branches/local/restaurant`, generated from `packages/contracts/restaurant.ts` (OpenAPI regenerated). Errors: 409 `TABLE_TAKEN` (exclusion constraint), `HOLD_EXPIRED`, `OFFER_EXPIRED`, `QUEUE_ORDER`, `RESTAURANT_CONFLICT`; 429 `RATE_LIMIT` on channel routes; 404 for unknown or foreign ids. Read-only operations: `REST_AVAILABILITY`, `REST_GUEST_AVAILABILITY` and `REST_GUEST_LOOKUP` (`restaurantQueries`). All other operations take the idempotency key, branch lock and outbox path. Phase 6 added 10 twin routes (`layout.edit`, `layout.publish`); see DIGITAL_TWIN_ARCHITECTURE.md.

| Method | Path | Permission |
|---|---|---|
| GET | `/booking` | reservation.view |
| PUT | `/booking/policy` | reservation.configure |
| PUT | `/booking/hours` | reservation.configure |
| PUT | `/booking/calendar` | reservation.configure |
| POST | `/tables/{id}/blocks` | reservation.configure |
| POST | `/availability` | reservation.view |
| GET | `/reservations` | reservation.view |
| POST | `/reservations` | reservation.manage |
| GET | `/reservations/{id}` | reservation.view |
| PUT | `/reservations/{id}` | reservation.manage |
| POST | `/reservations/{id}/confirm` | reservation.manage |
| POST | `/reservations/{id}/cancel` | reservation.manage |
| POST | `/reservations/{id}/arrive` | reservation.manage |
| POST | `/reservations/{id}/seat` | reservation.manage |
| POST | `/reservations/{id}/no-show` | reservation.manage |
| GET | `/waitlist` | reservation.view |
| POST | `/waitlist` | reservation.manage |
| POST | `/waitlist/{id}/offer` | reservation.manage |
| POST | `/waitlist/{id}/accept` | reservation.manage |
| POST | `/waitlist/{id}/end` | reservation.manage |
| POST | `/guest/availability` | booking.channel |
| POST | `/guest/holds` | booking.channel |
| POST | `/guest/confirm` | booking.channel |
| POST | `/guest/lookup` | booking.channel |
| POST | `/guest/cancel` | booking.channel |
| POST | `/guest/waitlist` | booking.channel |
| GET | `/guest-data/retention` | guest.retention (owner-only); policy and dry-run counts, no contact data |
| PUT | `/guest-data/retention` | guest.retention; revision-checked; enabling requires an approval reference and a period |
| POST | `/guest-data/retention/apply` | guest.retention; `{revision, limit≤500}`; anonymises eligible terminal records |
| POST | `/guest-data/erasures` | guest.retention; `{kind, id, reason}`; terminal records only |

### Error classes (18 Dec 2026, ADR-034)
Problem bodies are `{code,status,detail,correlation}`. 409 `CONFLICT`/`TABLE_TAKEN`; 422 `INVALID_REFERENCE`/`INVALID_INPUT`; 503 `CONCURRENT_UPDATE` (`Retry-After: 1`) and `UNAVAILABLE` (`Retry-After: 5`) are the only retryable classes; 500 `CONFIGURATION` (deployment/privilege defect) and `INTERNAL` are not. Expensive POSTs (backups, exports) are limited to 24/min per credential and 96/min in total.
