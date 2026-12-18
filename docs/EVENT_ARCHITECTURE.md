# Durable events • ENG-03, OFF-02

Use the [envelope and authority taxonomy](EVENT_SCHEMA.md). Version schemas in event-contracts. Route by tenant, branch, stream, epoch and sequence. Use aggregate version for entity consistency, a distinct event UUID for deduplication and a command correlation ID for one-to-many effects. No secrets, model images or full customer records in events.

| Contract v1 | Required payload beyond envelope | Producer → effect |
| --- | --- | --- |
| `sale.finalized`, `sale.voided` | sale, bill, currency, net minor, original version and reversal reference when applicable | Finance → receipt availability, revenue projection |
| `payment.allocated`, `payment.refunded` | payment, allocation ID, bill, amount, tender class, effective time | Settlement → balance and collection reports. No second charge |
| `stock.moved` | stock item, movement, sequence, delta, unit, resulting quantity and reason code | Inventory → on-hand and low-stock projection |
| `order.submitted`, `kitchen.item_ready`, `service.item_delivered` | session if applicable, order, ticket line, stage quantity, effective time | Owner of each stage → KDS, staff tasks and timers |
| `booking.confirmed`, `session.relocated` | booking or session, placement/allocation, policy and layout revision | Allocation or journey → scoped twin, notification intent |
| `vision.occupancy_observed`, `forecast.availability_updated` | table, interval, version, quality, expiry and estimate | Restricted producers → evidence or forecast pane only |

Allocate contiguous sequence numbers on a locked stream head in the same transaction as state, audit, receipt and outbox. Partition hot streams if measured. Rollback creates no published event. Lease batches with bounded retries. Deliver at least once. Mark transport acceptance separately from downstream checkpoint. Crash after send repeats the same ID. Consumer transaction inserts inbox digest, applies authorized effects, advances contiguous checkpoint and commits before acknowledgment. Repeated ID with changed digest or invalid producer epoch goes to redacted investigation. Retain gap and retry metadata, never advance silently past a missing fact.

Persist notification attempts uniquely by event, recipient, channel and escalation step. Check current grant, consent and task status on send. Provider calls need their own dedupe key and status lookup. Back off with jitter, deadline and dead-letter review. Rebuilding projections must suppress provider, stock, billing and print effects. For breaking changes deploy compatible readers before new emitters and compare replayed totals. Track oldest pending age, gaps, duplicates, invalid schemas and time to recovery by scope.

## P2 operational stream

The PostgreSQL v3 deferred triggers capture `product.created`, `product.updated`, `product.activated`, `product.deactivated`, `settings.updated`, `user.created`, `user.updated`, `customer.repayment_recorded`, `sale.finalized`, `sale.voided`, `payment.allocated` and `stock.moved`. The [v1 schema](../pos-app/packages/events/outbox.ts) carries UUID, local cursor, aggregate, actor where known, correlation, source, timestamp and a bounded typed payload. The stream cursor is a commit order, independent of product edit versions. Currency amounts in events are PKR minor-unit strings.

A publisher leases the oldest unresolved sequence for 15 seconds, validates and dispatches after commit. A conditional acknowledgment checks lease ownership. Errors delay retries exponentially up to 60 seconds plus jitter. A failed delivery at attempt eight or later quarantines the head. Inspect admin `GET /status` for pending count, age and failures. Preserve the row, diagnose the contract or handler, rehearse repair and authorize any manual requeue. No blind skip or deletion. Keep the outbox and consumer ledger together until an approved archive and replay window exists. Plan storage monitoring before deployment. Inbox effects and fingerprints commit in one transaction for each consumer and event ID. Delivery can repeat.

Use `GET /v1/branches/local/events?topics=products,inventory,settings,sales,dashboard` as a WebSocket upgrade with a Bearer header. Request only allowed topics. Clients cannot publish. Entitlements are rechecked on dispatch and periodically. Invalidations carry no personal or financial payload. Cashier sales are owner-filtered. Delivery to a socket is best effort. The desktop coalesces notifications, ignores old cursors and obtains a new authorized repeatable-read `GET /sync` on connection. Inventory, settings and authorized dashboard state come from PostgreSQL. Use at most one server until cross-process fan-out is designed.

## Phase 3 • branch streams

Use the [runtime schema](../pos-app/packages/events/outbox.ts). The v1 local envelope now requires tenantId and branchId alongside UUID id, version, type, entity and entityId, actor where known, source, sequence, correlation, occurredAt and a type-specific allowlisted payload. Historical rows receive their verified ownership in migration 004. The application and worker must upgrade together. Device registration, device revocation and access changes extend the existing retail events. Organization metadata changes are audited. Do not assume every audit row is a domain event.

Each fact and head change commits with the owning transaction. The control worker enumerates outlets, sets the exact pair, leases only the first unresolved sequence and publishes outside the lock. It retries expired leases and quarantines after eight failed attempts. An inbox rejects mismatched scope or changed content and commits deduplication with the consumer effect. No global ordering is implied.

`/v1/branches/local/events` accepts only subscribed topics. Revalidate account, assignment and grants at handshake, periodically and on delivery. Match both scope IDs before sending. Restrict cashier sales to their own records. Send an ID, topic and cursor as invalidation metadata. Never broadcast the event body. A fresh authorized snapshot supplies state. Old socket generations, wrong scopes and stale sequence numbers are ignored. On reconnect, take a second snapshot after 1.5 seconds to cover a commit during publisher recovery. Writes after that still need eventual publisher delivery or another refresh.

The network suite forces reconnect with the publisher paused, expired leases, duplicate consumption, retry, rollback and quarantine. Tenant tests check three simultaneous subscribers and revocation. Boundary tests exercise delayed, duplicate and out-of-order cursor decisions locally. No distributed edge tests ran.

## Phase 5 restaurant implementation (17 December 2026)

See [RESTAURANT_DOMAIN.md](RESTAURANT_DOMAIN.md), which is generated from code: 22 `rest_*` relations, 38 operations and 41 event kinds.

## Phase 6–7 restaurant events (17 Dec 2026)
- **Phase 6** added 9 kinds (layout, zone, floor, combination, adjacency and table-service changes).
- **Phase 7** added 16 kinds:
  - booking and blocks: `booking_configured`, `table_blocked`;
  - reservations: `reservation_held`, `reservation_confirmed`, `reservation_modified`, `reservation_cancelled`, `reservation_expired`, `reservation_arrived`, `reservation_seated`, `reservation_completed`, `reservation_noshow`;
  - waiting list: `waitlist_joined`, `waitlist_offered`, `waitlist_accepted`, `waitlist_declined`, `waitlist_ended`.
  - All carry the `restaurant.` prefix.
- **Total**: 66 restaurant kinds.
- **Provenance**: the outbox `provenance` field is now `staff` | `guest`. Guest-channel writes are tagged `guest`.
- **Payloads** carry no guest name, phone or email (verified by scenario 49).
- **WebSocket**: delivery remains an `invalidate` notice scoped to the tenant and branch.
- **Expiry**: hold expiry is swept lazily inside writes, which emit `reservation_expired`. Reads derive the expired state without writing.
