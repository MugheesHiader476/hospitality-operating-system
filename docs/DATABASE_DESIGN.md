# Database design

Logical PostgreSQL design for Phase 3 onward. Physical migrations and performance claims require verification in the implementation phases.

| Boundary | Proposed relations | Constraints and access paths |
| --- | --- | --- |
| Identity and configuration | tenants, branches, principals, memberships, role_grants, entitlements, branch_policy_versions, retention_policies | Unique per-scope grants and version numbers. Resolve tenant/branch before reading scoped data. |
| Layout | layout_versions, floors, areas, dining_tables, table_layouts, seats, approved_arrangements, arrangement_members, camera_regions | Composite tenant/branch foreign keys, stable table ID. Publish atomically and reference versions. Branch/layout indexes for snapshots. |
| Booking and queue | customer_contacts, bookings, inventory_claims, queue_entries, queue_offers, authority_epochs, command_receipts | Unique scoped idempotency key, claim range exclusion and one active placement for standard-mode table use. Index bookings by branch/start and queue by eligibility, priority and join time. |
| Session and service | dining_sessions, session_placements, placement_tables, journey_events, shifts, assignments, tasks, escalation_policies | Validate placements inside command transactions with sorted table locks. Unique active placement per table for non-sharing mode. Index session/timestamp, branch/task/due and worker claim columns. |
| Orders and payments | menu_versions, menu_items, modifiers, orders, order_items, kitchen_stations, item_stage_events, deliveries, bills, payment_records, provider_receipts | Use quantity/amount checks and currency. Unique provider deduplication by tenant, assigned integration and event ID. PSP reference only, no card secrets. |
| Evidence | edge_devices, cameras, calibration_versions, observations, health_snapshots, reviews, corrections | Unique stable observation ID and producer sequence within device epoch where supplied. Index by table and captured time, and expiry for retention. Keep heavy evidence under bounded retention outside hot operations tables. |
| Messaging and read | outbox_events, inbox_receipts, consumer_checkpoints, audit_entries, table_view, metric_rollups, forecasts, dataset_asset_catalog, model_releases | Replay and audit indexes by scope/time; idempotence by event ID and consumer; projection watermarks. Dataset/ML metadata separated from operational writes. |

Use opaque IDs and scope keys in references and uniqueness constraints. Trusted middleware derives role and scope from identity, starts a scoped transaction and sets local session context before queries. RLS policies enforce branch membership and tenant containment for reads and writes. Runtime roles are non-owner, without BYPASSRLS, and protected tables use forced RLS where appropriate. Keep privileged migrations and audited operator workflows separate. Test pools, background jobs and owner cross-branch queries with overlapping logical identifiers. [PostgreSQL row security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)

## Booking integrity

Each active time commitment has one claim per physical table. Use a non-empty half-open UTC `tstzrange` containing expected use and cleanup, scoped on tenant, branch and table. An exclusion constraint over equality of scope and table and overlap of the time range prevents active claims from conflicting. Use a static lifecycle predicate such as `released_at IS NULL`, with transactional hold expiry and status changes. Keep actual occupancy/readiness as separate authoritative facts. Lock the same stable table rows for commands that can change eligibility, including check-in, immediate booking, relocation, blocking or capacity changes. Historical claims retain the context of the original approval. Special sharing requires a future approved seat/partition inventory model with whole-table conflict handling and separate load/concurrency validation. [PostgreSQL range types](https://www.postgresql.org/docs/18/rangetypes.html), [btree_gist](https://www.postgresql.org/docs/18/btree-gist.html)

Branch wall-clock inputs are converted with explicit zone and offset validation. Use UTC instants for intervals and store IANA timezone and policy versions for display, local hours and audit. Resolve ambiguous local times by requiring an offset or explicit selection. Reject nonexistent local times. Use exact minor units plus ISO currency for monetary values and recorded quantities for fulfillment rules.

## Durability and evolution

Within one transaction persist domain state, event, idempotency receipt and required audit entries. Receipt scope includes operation and principal with request hash, stored outcome and retention tied to retry and provider windows. Store normalized contacts separately so deletion and access policies minimize repeated PII. Keep valid corrections traceable through append-only audit and record references. Dead letters and audit exports carry IDs and redacted metadata. Encrypted backups plus WAL recovery require documented restore drills, integrity checks for claims, orders and payments, and measured recovery objectives. Migrations use expand/backfill/contract where necessary. Preserve rolled-forward schemas until writer and consumers confirm compatibility. Partition or move large observations and outbox history only when size and query evidence justify it.

## Target relational dictionary v1

Design notation, no executable DDL. Each named relation has `id uuid`, `created_at timestamptz` and `version bigint` starting at 1. G = global, T = adds `tenant_id uuid → tenants`, B = also adds `branch_id uuid → branches`. PK is scope plus id. Branches have T scope. FK to a narrower parent key always includes that parent's full scope, e.g. `(tenant_id,branch_id,sale_id)`. Parent IDs abbreviated `sale>sales` mean `sale_id uuid` FK. Restrict deletes. No silent cascades on history. Index each FK with scope. U and I denote additional scoped unique and B-tree indexes. Optional `?` means nullable. Other fields required.

Types — s text, i integer, n bigint, d date, t timestamptz, r nonempty finite half-open tstzrange, b boolean, j validated versioned jsonb, h SHA-256 digest bytea length 32, q numeric(20,6), p numeric(6,5) in [0,1], m bigint minor units. Amount-bearing documents include `currency char(3), exponent smallint` (0–4), inherited by children by composite key or same-parent validation. Business codes and statuses are checked against versioned allowlists. Positive counts/durations, nonnegative prices/balances unless explicitly signed. Validate identifiers, bounded strings and geometry at ingress and with DB checks. Polymorphic resource references are scoped, typed audit/evidence pointers, never substitutes for ownership FKs.

### Control, identity and policy • TEN, RBAC, SEC

```text
G tenants(slug:s, status:s) U(slug)
T branches(code:s, zone:s, locale:s, currency:char(3), exponent:smallint, status:s) U(code)
G principals(login_key:s, hash:s?, external_subject:s?, status:s, auth_version:n, failures:i, locked_until:t?) U(login_key) U(external_subject)
G permissions(code:s) U(code)
T roles(name:s) U(name)
T role_permissions(role>roles, permission>permissions) U(role,permission)
T memberships(actor>principals, status:s) U(actor)
T role_grants(member>memberships, branch>branches?, role>roles, expires:t?) U NULLS NOT DISTINCT(member,branch,role)
B edge_devices(kind:s, key_ref:s, epoch:n, revoked:t?) U(key_ref)
B auth_sessions(member>memberships, device>edge_devices?, token_hash:h, auth_version:n, idle_until:t, expires:t, revoked:t?) U(token_hash)
B branch_policy_versions(seq:n, profile:s, hours:j, exceptions:j, rates:j, booking:j, service:j, effective:t) U(seq) I(effective)
T retention_policies(class:s, days:i, hold:b) U(class)
G plans(code:s, revision:i, features:j) U(code,revision)
T subscriptions(plan>plans, period:r, status:s) I(status)
T entitlements(subscription>subscriptions, feature:s, limits:j) U(subscription,feature)
B integrations(kind:s, external_key:s, secret_ref:s, enabled:b) U(kind,external_key)
B legacy_links(source:s, relation:s, source_key:s, target_kind:s, target_id:uuid, digest:h) U(source,relation,source_key)
```

Tenant-wide grant requires explicit allowlist and null branch. Branch context session must refer to an active membership and grant. Never merge installation usernames into a global identity implicitly. Namespace legacy login keys. Isolate platform operators from branch principals. Only the control plane writes identity/catalog configuration, with signed versioned projections at branch and local revocation overrides.

### Layout, booking and service • TWIN, STATE, RES, ALLOC, QUEUE, JRN, SRV

All following relations are B unless marked. Versioned geometry is immutable after publication. Child FKs within a layout also include layout ID via unique parent keys. Stable physical table IDs survive republishes.

```text
layout_versions(revision:n, status:s, published_at:t?, author>memberships) U(revision) U(scope where status = published)
floors(layout>layout_versions, label:s, level:i, bounds:j) U(layout,level)
areas(floor>floors, kind:s, name:s, polygon:j, accessible:b) U(floor,name)
dining_tables(code:s, retired:t?) U(code)
table_layouts(layout>layout_versions, physical>dining_tables, area>areas, shape:s, footprint:j, capacity:i, accessible:b) U(layout,physical)
seats(position>table_layouts, code:s, kind:s, places:i, point:j) U(position,code)
approved_arrangements(layout>layout_versions, code:s, capacity:i, kind:s, approval>memberships, paths:j) U(layout,code)
arrangement_members(arrangement>approved_arrangements, position>table_layouts) U(arrangement,position)
table_status(physical>dining_tables, occupancy:s, verified_count:i?, readiness:s, blocked:b, actor>memberships, checked_at:t) U(physical)
customer_contacts(ciphertext:bytea, lookup:h?, retention_until:t?, active:b) I(lookup)
accounts(contact>customer_contacts, number:s?, loyalty:q, state:s) U(number)
guest_grants(contact>customer_contacts, object_kind:s, object_id:uuid, purpose:s, proof:h, expires:t, used_at:t?) U(proof)
booking_series(contact>customer_contacts, rule:j, zone:s)
bookings(contact>customer_contacts?, series>booking_series?, party:i, arrival:t, duration_min:i, policy>branch_policy_versions, needs:j, status:s, expires:t?, split_consent_at:t?) I(status,arrival) U(series,arrival)
booking_arrangements(booking>bookings, arrangement>approved_arrangements, party:i, released_at:t?) I(booking,released_at)
queue_entries(contact>customer_contacts?, party:i, needs:j, tier:i, joined_at:t, arrived_at:t?, status:s) I(status,tier,joined_at)
queue_offers(entry>queue_entries, hold>bookings?, expires:t, status:s) I(status,expires)
dining_sessions(booking>bookings?, queue>queue_entries?, party:i, state:s, seated_at:t?, departed_at:t?) U(booking) U(queue)
session_placements(session>dining_sessions, arrangement>approved_arrangements, started:t, ended:t?) I(session,started)
placement_tables(placement>session_placements, physical>dining_tables, released_at:t?) U(placement,physical) U(physical where released_at is null)
inventory_claims(physical>dining_tables, allocation>booking_arrangements?, placement>session_placements?, block_reason:s?, window:r, released_at:t?) I(released_at)
journey_events(session>dining_sessions, kind:s, occurred:t, origin:s, actor>memberships?, correction_of>journey_events?, evidence>observations?, status:s) I(session,occurred)
shifts(worker>memberships, period:r, role>roles) I(worker,period)
assignments(shift>shifts, area>areas?, session>dining_sessions?, period:r) I(session,period)
escalation_policies(policy>branch_policy_versions, kind:s, delays:j, recipients:j) U(policy,kind)
tasks(session>dining_sessions?, physical>dining_tables?, assignment>assignments?, rule>escalation_policies, due:t, status:s, ack_at:t?, completed_at:t?) I(status,due)
feedback(session>dining_sessions, rating:smallint, comment_cipher:bytea?) I(session)
```

One published layout per branch. Seats include booth/bench capacity. Validate positive arrangement capacity against approved usable seats, adjacency, access and path geometry, including singletons. Require every member to be present and all claims to cover identical times in one transaction. Exactly one claim owner (allocation, placement or block). Enforce GiST exclusion `(tenant_id WITH =, branch_id WITH =, physical_id WITH =, window WITH &&) WHERE (released_at IS NULL)`. At seating atomically release/replace overlapping own claims with placement protection, retain active placement lock until explicit departure, and retain readiness block through cleaning. No clock-only release. Open means released_at null. Queue hold uses booking status held. Multiple placements require approved split and matching party total. Bind guest grants to typed subject-specific relations before issuance. Validate assignment has at least one target and fits shift, feedback 1–5.

### Product, menu, order and settlement • POS, INV, ORD

```text
categories(name:s, active:b) U(name)
stock_items(sku:s, base_unit:s, kind:s, reorder:q, active:b) U(sku)
products(stock>stock_items, category>categories, name:s, brand:s?, barcode:s?, cost:m, price:m, active:b) U(stock) U(barcode)
ingredients(stock>stock_items, name:s, allergens:j) U(stock)
unit_conversions(stock>stock_items, unit:s, numerator:n, denominator:n) U(stock,unit)
stock_balances(stock>stock_items, on_hand:q, reserved:q) U(stock)
menu_versions(revision:n, policy>branch_policy_versions, status:s, effective:t) U(revision)
menu_items(menu>menu_versions, category>categories, code:s, name:s, price:m, available:b, station>kitchen_stations) U(menu,code)
modifiers(item>menu_items, code:s, group_code:s, min_choices:i, max_choices:i, price_delta:m) U(item,code)
recipes(item>menu_items, revision:i, yield_qty:q) U(item,revision)
recipe_parts(recipe>recipes, ingredient>ingredients, modifier>modifiers?, qty:q, unit:s) U NULLS NOT DISTINCT(recipe,ingredient,modifier)
orders(session>dining_sessions?, mode:s, policy>branch_policy_versions, opened_by>memberships, status:s, opened_at:t) I(session,status)
order_items(parent>orders, item>menu_items, recipe>recipes?, course:i, qty:i, unit_price:m, snapshot:j, instructions:s?, status:s) I(parent,course)
item_modifiers(line>order_items, modifier>modifiers, qty:i, unit_delta:m) U(line,modifier)
kitchen_stations(code:s, enabled:b) U(code)
kitchen_tickets(station>kitchen_stations, parent>orders, course:i, revision:i, status:s) U(station,parent,course,revision) I(station,status,created_at)
ticket_lines(ticket>kitchen_tickets, line>order_items, qty:i) U(ticket,line)
item_stage_events(ticket_line>ticket_lines, seq:n, stage:s, qty:i, occurred:t, actor>memberships, reason:s?) U(ticket_line,seq)
deliveries(ticket_line>ticket_lines, stage_event>item_stage_events, qty:i, actor>memberships, delivered_at:t) U(stage_event)
bills(session>dining_sessions?, policy>branch_policy_versions, status:s, subtotal:m, discount:m, tax:m, service:m, net:m, due:m) I(session,status)
bill_lines(bill>bills, line>order_items?, product>products?, qty:q, gross:m, discount:m, tax:m, service:m, net:m) I(bill)
invoice_series(series:s, business_day:d, last_number:n) U(series,business_day)
sales(bill>bills, invoice:s, cashier>memberships, account>accounts?, sold_at:t, status:s, subtotal:m, discount:m, tax:m, service:m, net:m, tender:m, change:m, receipt:j) U(invoice) U(bill) I(account,status,sold_at)
sale_lines(sale>sales, bill_line>bill_lines, name:s, qty:q, unit_price:m, unit_cost:m, discount:m, net:m) U(bill_line)
payment_records(method:s, kind:s, amount:m, state:s, received_at:t, actor>memberships?, integration>integrations?, external_ref:s?, command>command_receipts, original>payment_records?) U(integration,external_ref) I(received_at)
payment_allocations(payment>payment_records, bill>bills, amount:m) U(payment,bill)
booking_deposits(booking>bookings, payment>payment_records, amount:m, applied_to>bills?) U(payment)
provider_receipts(integration>integrations, external_id:s, digest:h, payment>payment_records?, state:s) U(integration,external_id)
adjustments(bill>bills, kind:s, reason:s, delta:m, actor>memberships, payment>payment_records?, approval>memberships?) I(bill)
stock_movements(stock>stock_items, seq:n, kind:s, delta:q, before_qty:q, after_qty:q, sale>sales?, stage>item_stage_events?, actor>memberships, reason:s, command>command_receipts) U(stock,seq) I(stock,created_at)
waste_records(movement>stock_movements, line>order_items?, qty:q, reason:s) U(movement)
product_snapshots(product>products?, action:s, payload:j, object_key:s?, digest:h) I(product,created_at)
```

Add partial unique active product index on normalized name and coalesced brand. Normalize blank barcodes to null. Conversion factors and yield positive. Require available stock ≥0, reserved ≤ on hand, nonzero signed movement and exact before + delta = after. Dine-in requires session, takeaway uses order linkage. Bill line selects one source. Enforce identical order, item, menu, station and recipe ancestry with composite FKs and deferred validation. Amounts positive on payments, refunds link original with matched currency. Unique external references mandatory for provider operations. Under parent locks validate sum of quantity transitions, allocation shares, deposit conversion once and refunds ≤ captured. Preserve source rounding exceptions in restricted legacy records. See [command rules](BACKEND_ARCHITECTURE.md).

### Operations, evidence and learning • OFF, CAM, CV, DATA, PRED, ANA

```text
authority_epochs(epoch:n, writer>edge_devices, started:t, fenced_at:t?) U(epoch) U(scope where fenced_at is null)
command_receipts(actor_key:s, operation:s, request_key:s, digest:h, epoch>authority_epochs, outcome:j, expires:t) U(actor_key,operation,request_key)
audit_entries(actor>memberships?, source:s, action:s, resource:s, resource_key:s, reason:s?, command>command_receipts?, occurred:t) I(resource,resource_key,occurred)
stream_heads(stream:s, epoch:n, last_seq:n) U(stream,epoch)
outbox_events(head>stream_heads, seq:n, event_type:s, schema_rev:i, aggregate_id:uuid, aggregate_version:n, body:j, available_at:t, sent_at:t?) U(head,seq) I(sent_at,available_at)
inbox_receipts(consumer:s, event_id:uuid, digest:h, applied_at:t) U(consumer,event_id)
consumer_checkpoints(consumer:s, stream:s, epoch:n, seq:n) U(consumer,stream,epoch)
notifications(task>tasks?, event>outbox_events, recipient_key:s, channel:s, state:s, next_try:t) U(event,recipient_key,channel) I(state,next_try)
backup_runs(manifest_ref:s, digest:h, bytes:n, state:s, tested_at:t?, protected_to:t) I(state,protected_to)
cameras(device>edge_devices, code:s, profile:s, secret_ref:s, enabled:b) U(code)
calibration_versions(camera>cameras, layout>layout_versions, revision:i, mapping:j, approved_by>memberships) U(camera,revision)
camera_regions(calibration>calibration_versions, position>table_layouts, polygon:j, mask:j) U(calibration,position)
stream_grants(camera>cameras, session>auth_sessions, purpose:s, expires:t, revoked:t?) I(session,expires)
health_snapshots(camera>cameras, sampled_at:t, state:s, skew_ms:i, frame_age_ms:i) I(camera,sampled_at)
observations(camera>cameras, device_epoch:n, seq:n, calibration>calibration_versions, physical>dining_tables?, model>model_releases, captured:r, received:t, kind:s, score:p, payload:j, status:s, expires:t) U(camera,device_epoch,seq) I(physical,received) I(expires)
reviews(observation>observations, reviewer>memberships, verdict:s, reason:s) I(observation,created_at)
corrections(review>reviews, replaces>corrections?, command>command_receipts, reason:s) I(review)
table_view(physical>dining_tables, dimensions:j, as_of:t, watermark:j) U(physical)
metric_rollups(metric:s, period:r, dimensions_hash:h, values:j, watermark:j) U(metric,period,dimensions_hash)
forecasts(model>model_releases, metric:s, physical>dining_tables?, horizon:r, as_of:t, quantiles:j, coverage:p) I(metric,as_of)
T dataset_asset_catalog(digest:h, parent>dataset_asset_catalog?, rights_ref:s, source_ref:s, split_group:s, status:s) U(digest)
T dataset_releases(manifest:h, ontology:s, rights_review:s, state:s) U(manifest)
T dataset_members(release>dataset_releases, asset>dataset_asset_catalog, split:s, label_digest:h) U(release,asset)
T model_releases(release>dataset_releases, artifact:h, signature:bytea, evaluation_ref:s, config:j, state:s) U(artifact)
model_deployments(device>edge_devices, model>model_releases, started:t, ended:t?) I(device,started)
```

Provider IDs additionally unique at tenant/integration assignment if shared across branches. Use composite camera/calibration/layout references. Outbox row ID is event ID. Retain referenced event and provenance headers when expiring payloads. Scope indexes by tenant and branch. The unfenced index is unique on scope alone. Foreign producer event IDs in inbox are external. Dataset catalogs are restricted to approved, separately copied research material, no implicit access to operational media.

### Access, lifecycle and commits

- Policy engine plus RLS USING and WITH CHECK on B/T rows. No scope yields no results. Never trust a client-set scope variable. Recheck active grants on each request and on long jobs. Privileged identity tables require isolated authentication roles, with safe projections. Only owning command services write facts. Read-only analysts receive approved projections. See [grants](PERMISSION_MATRIX.md).
- Commit groups are setup/grants, publish layout, claim/offer/accept, seat/move/reset, submit order/reserve stock, stage/consume/waste, settle/allocate/issue receipt, reverse, evidence ingestion and projection apply. Each includes its own atomic audit and delivery records as applicable. External I/O is outside locks.
- Finance, inventory, claims and audits retain immutable history through approved legal periods and holds. Keep contact detail separately erasable. Expire tokens at deadline, purge secrets, retain minimal audit. Receipt dedupe covers maximum offline, provider and retry windows, enduring business uniqueness survives expiry. Prune event payloads after all checkpoints and recovery windows. Rebuild derived views. Default raw recording off, purge temporary tracks with the observation window, expire evidence on policy deadline. Keep approved anonymized provenance, revoke research releases on lost rights. Verify purge and reapply deletion records after restore. Exact jurisdictional schedules require approval before ingestion.

## Phase 3 physical model and future dependencies

[Dictionary and 101-row crosswalk](DATABASE_DATA_DICTIONARY.md) · [Installed v3 and v4 relationships](DATABASE_ER.md) · [PostgreSQL catalogs](DATABASE_SCHEMA.json). The conceptual UUID notation above remains a design model. Migration 004 preserves integer legacy identities. Do not duplicate tenants as businesses, branches as outlets or branch inventory as a second balance. Properties group branches. The catalogue UUID identifies a shared definition. Product ID identifies a priced, independently activated listing with stock and reorder level. Category and initial catalogue name belong to the business. Listing changes preserve sale-line price and cost snapshots. Inventory history is an ordered set of deltas.

A booking claim belongs to one allocation, actual placement or block. In P7 use the exclusion design above and acquire every physical table lock in stable order. P5 sessions may exist without a placement. P6 layout publication precedes geometric assignment. Add optional booking links in P7 and optional evidence references after P9. Stage these additions to avoid circular DDL. A table region needs both matching calibration and published layout. No inferred occupancy may release a claim. Typed, scoped references are mandatory before exposing any guest capability. Exclude private training material from operational projections.

## Planned command boundaries

| Gate | Owner and input | Commit and output |
|---|---|---|
| 5 | Menu manager publishes versioned items, recipes, ingredients and units. Waiter submits a session order against a version. | Freeze line prices and modifiers. Post tickets and authorized stages, bill allocations and stock consumption exactly once. Preserve the existing retail posting path. |
| 6–7 | Manager publishes geometry, seats and approved combinations. Host requests hold, queue offer, check-in, move or release. | Lock and check every member. Commit claims, placements, service transitions and outbox together. Recheck turnover separately. |
| 6–10 | Manager issues shifts and assignments. Assigned staff acknowledge tasks or correct service events. | Preserve actor, assignment period, original event and reason. Reauthorize notification recipients at delivery. |
| 8A–9 | Approved research curator controls releases. Authorized installer registers calibration. Enrolled producer supplies signed model version and observation. | Retain provenance, calibration, confidence, freshness and review. Reject wrong scope and stale evidence. Human correction stays attributable. |
| 11–13 | Scoped readers consume dashboards and forecasts. Integration workers coordinate authority epochs, checkpoints and deduplication. Platform approves subscriptions. | Advisory outputs carry watermarks. Fence stale writers and enforce entitlement separately from user permissions. |

These interfaces are design contracts. No endpoints or tables for the future workflows were installed.
