# Database data dictionary

The first section describes installed PostgreSQL objects from the guarded rehearsal. The second reconciles each proposed relation with the implementation. The numbered groups supply shared ownership, commit, retention and test rules for every row. A target signature is a design constraint, never an assertion that the deployed columns match it.

## Physical inventory

[Catalog with every type, nullability, default, index, FK, check, policy and trigger](DATABASE_SCHEMA.json) · [ER diagrams](DATABASE_ER.md) · [Runtime grants](../pos-app/services/core-api/grants.sql) · [Migration evidence](PHASE3_CHECKS.json).

| v4 object | Origin | Isolation and purpose | Primary key | FK parents | Indexes |
|---|---|---|---|---|---|
| `auditlogs` | 004 revised | Branch • Operational history • RLS | `(auditlogid)` | branch_members, branches, users | 6 |
| `backuplogs` | 004 revised | Branch • Export registry and old archive metadata • RLS | `(backupid)` | branch_members, branches, users | 3 |
| `branch_members` | 004 new | Control • outlet assignment, denial and preferences | `(tenant_id, branch_id, userid)` | branch_roles, branches, tenant_members | 2 |
| `branch_roles` | 004 new | Control • named grants per tenant | `(tenant_id, name)` | tenants | 1 |
| `branch_streams` | 004 new | Branch • Delivery order • RLS | `(tenant_id, branch_id)` | branches | 1 |
| `branches` | 004 new | Control • operating outlet | `(tenant_id, branch_id)` | properties | 3 |
| `catalogue` | 004 new | Tenant • shared SKU identity • RLS | `(tenant_id, catalogue_id)` | categories, tenants | 1 |
| `categories` | 004 revised | Tenant • product groups • RLS | `(categoryid)` | tenants | 3 |
| `command_receipts` | 004 revised | Branch • Retry result • RLS | `(tenant_id, branch_id, operation_id)` | branch_members, branches, users | 2 |
| `customers` | 004 revised | Branch • Retail credit accounts • RLS | `(customerid)` | branches | 8 |
| `devices` | 004 new | Branch • Enrollment and revocation • RLS | `(tenant_id, branch_id, id)` | branch_members | 1 |
| `identity_audit` | 004 new | Control • session and identity history | `(id)` | branches, users | 1 |
| `inventorytransactions` | 004 revised | Branch • Stock deltas • RLS | `(inventorytransactionid)` | branch_members, branches, products, sales, users | 5 |
| `invoice_counters` | 004 revised | Branch • Prefix allocation • RLS | `(tenant_id, branch_id, prefix)` | branches | 2 |
| `payments` | 004 revised | Branch • Collections • RLS | `(paymentid)` | branches, sales | 3 |
| `pos_authority` | retained | Operator • writer mode and old head | `(scope)` | — | 1 |
| `pos_inbox` | 004 revised | Branch • Consumer deduplication • RLS | `(consumer, event_id)` | branches, pos_outbox | 2 |
| `pos_outbox` | 004 revised | Branch • Committed facts and delivery • RLS | `(tenant_id, branch_id, seq)` | branch_members, branches | 6 |
| `pos_sessions` | 004 revised | Control • scoped authentication and expiry | `(id)` | branch_members, users | 3 |
| `productbackups` | 004 revised | Branch • Product revisions • RLS | `(productbackupid)` | branch_members, branches, products, users | 3 |
| `products` | 004 revised | Branch • Listing, price and quantity • RLS | `(productid)` | branches, catalogue, categories | 11 |
| `properties` | 004 new | Control • group outlets within a business | `(tenant_id, property_id)` | tenants | 1 |
| `roles` | retained | Global • compatibility roles | `(roleid)` | — | 2 |
| `saleitems` | 004 revised | Branch • Historic line pricing • RLS | `(saleitemid)` | branches, products, sales | 5 |
| `sales` | 004 revised | Branch • Retail invoice • RLS | `(saleid)` | branch_members, branches, customers, users | 12 |
| `schema_migrations` | retained | Operator • ledger and fingerprint | `(version)` | — | 1 |
| `settings` | 004 revised | Branch • POS rules • RLS | `(settingid)` | branches | 3 |
| `tenant_members` | 004 new | Control • business membership and ownership | `(tenant_id, userid)` | tenants, users | 1 |
| `tenants` | 004 new | Control • business boundary and profile | `(tenant_id)` | — | 2 |
| `users` | 004 revised | Global principal with scoped visibility • RLS | `(userid)` | roles | 3 |

## Target controls

Use the [design notation and type legend](DATABASE_DESIGN.md#target-relational-dictionary-v1). Each row inherits UUID id, creation instant and positive version. Primary key is id for G, tenant plus id for T, tenant plus branch plus id for B. Every > reference is a migration prerequisite and a scope-complete, indexed FK with restricted deletion. G is platform custody, T tenant-only, B one authorized branch. U and I add unique and lookup indexes. Retain physical integer keys for installed records. Apply versions and grant checks within each command. No automatic disposal while legal schedules are undecided.

| Rows | Domain and requirement | Access and atomic boundary | Retain | Acceptance case |
|---|---|---|---|---|
| 1–8 | Identity • RBAC-01 | Provisioner creates owner, owner changes grants and revokes sessions | Grant history, retire secrets | Last owner protected, no forged grant |
| 9–10 | Access • SEC-01 | Device manager registers, auth issues or rotates a scoped session | Registration audit, expire credentials | No rebind or stale token |
| 11–12 | Policy • TEN-01 SEC-06 | Owner publishes effective configuration | All referenced versions and holds | Branch overrides cannot weaken holds |
| 13–16 | Commercial • TEN-03 | Platform approves plan, owner binds integrations by reference | Contract and reconciliation window | Expired entitlement denied, no raw credentials |
| 17–17 | Migration • TEN-01 | Operator maps and reconciles once | Source and target proof | Reject ambiguous owner or duplicate source |
| 18–26 | Layout • TWIN-01 STATE-01 | Manager publishes version, floor staff update state separately | Referenced layouts and clearance evidence | Reject mixed layouts and blocked seating |
| 27–29 | Guest • SEC-06 | Guest with purpose-bound proof or authorized clerk modifies contact | Erase identifiers at approved expiry | Wrong subject or expired proof fails |
| 30–34 | Booking • RES-01 QUEUE-01 | Booking service checks guest grant and commits hold, claims and offer | Booking history, expire unused offers | Concurrent acceptance yields one placement |
| 35–38 | Placement • JRN-01 ALLOC-02 | Host locks tables in order, commits all claims or none | Claims and release history | Overlaps fail, cleaning continues to block |
| 39–44 | Service • SRV-01 JRN-02 | Manager assigns shift, assigned staff record transitions | Correction chain, minimize feedback | Out-of-shift mutation denied |
| 45–50 | Inventory • INV-01 | Catalog manager defines unit rules, stock clerk posts deltas | Referential versions and movements | No negative stock or cross-outlet change |
| 51–55 | Menu • ORD-01 | Manager publishes a priced recipe version | Versions referenced by orders | Order price survives republish |
| 56–63 | Order • ORD-02 | Assigned waiter submits lines, station commits each transition | Ticket and fulfillment history | Duplicate stage has one effect |
| 64–73 | Finance • POS-01 SEC-04 | Cashier settles and allocates once, supervisor authorizes corrections | Statutory financial record and holds | Conserve line and payment sums across retry |
| 74–76 | Stock • INV-02 | Stock service records one reasoned movement per cause | Movement and revision history | Void restores once |
| 77–83 | Delivery • OFF-02 | Writer commits effect, receipt and fact, consumer deduplicates | Retry horizon, audit holds, payload through replay window | Restart and reorder yield one effect |
| 84–84 | Notification • OFF-02 | Worker authorizes recipient at send and records attempt | Short delivery window and minimal receipt | Revoked recipient receives nothing |
| 85–85 | Recovery • SEC-06 | Operator verifies isolated restore, manager sees scoped export only | Encrypted rotation and legal hold | Compare scoped hashes after restore |
| 86–90 | Camera control • CAM-01 | Approved installer binds device and geometry, viewer needs expiring grant | Configuration provenance, expire live grants | Reject foreign layout or stale authorization |
| 91–93 | Evidence • CV-01 | Enrolled producer appends uncertain observation, reviewer corrects by reference | Expire evidence on policy, retain minimal review proof | No stale observation clears occupancy |
| 94–95 | Read models • ANA-01 | Worker advances projection and watermark, manager reads scoped output | Rebuildable, bounded by source rights | Replay matches source |
| 96–96 | Prediction • PRED-01 | Analyst publishes advisory interval against approved model | Evaluation and policy window | No forecast confirms a booking |
| 97–99 | Research • DATA-01 | Authorized curator approves rights and freezes manifest | Only while rights permit | Reject split overlap and missing consent |
| 100–101 | Model release • CV-01 | Approver signs release, enrolled operator switches device version | Signed lineage and rollback history | Refuse unapproved artifact or wrong tenant |

## Proposed relations by dependency

The name identifies the record under the purpose and transaction group above. The phase is the first applicable delivery gate for the intended model. A physical counterpart can cover a subset today. A dash indicates no counterpart. All future acceptance cases are design requirements. Later references such as optional booking and observation links on sessions require staged FK addition only after both parents exist. Create self-links after the base key, prohibit correction cycles, and never infer ownership through a polymorphic ID.

| # | Scope | Target signature and additional constraints | Phase | Physical counterpart or approximation |
|---|---|---|---|---|
| 1 | G | `tenants(slug:s, status:s) U(slug)` | 3 | tenants |
| 2 | T | `branches(code:s, zone:s, locale:s, currency:char(3), exponent:smallint, status:s) U(code)` | 3 | branches + properties |
| 3 | G | `principals(login_key:s, hash:s?, external_subject:s?, status:s, auth_version:n, failures:i, locked_until:t?) U(login_key) U(external_subject)` | 3 | users |
| 4 | G | `permissions(code:s) U(code)` | 3 | policy.ts allowlist |
| 5 | T | `roles(name:s) U(name)` | 3 | branch_roles + roles |
| 6 | T | `role_permissions(role>roles, permission>permissions) U(role,permission)` | 3 | branch_roles.grants |
| 7 | T | `memberships(actor>principals, status:s) U(actor)` | 3 | tenant_members |
| 8 | T | `role_grants(member>memberships, branch>branches?, role>roles, expires:t?) U NULLS NOT DISTINCT(member,branch,role)` | 3 | branch_members |
| 9 | B | `edge_devices(kind:s, key_ref:s, epoch:n, revoked:t?) U(key_ref)` | 3/9 | devices metadata |
| 10 | B | `auth_sessions(member>memberships, device>edge_devices?, token_hash:h, auth_version:n, idle_until:t, expires:t, revoked:t?) U(token_hash)` | 3/9 | pos_sessions |
| 11 | B | `branch_policy_versions(seq:n, profile:s, hours:j, exceptions:j, rates:j, booking:j, service:j, effective:t) U(seq) I(effective)` | 3/5/7 | settings + config only |
| 12 | T | `retention_policies(class:s, days:i, hold:b) U(class)` | 3/14 | retention settings only |
| 13 | G | `plans(code:s, revision:i, features:j) U(code,revision)` | 13 | — |
| 14 | T | `subscriptions(plan>plans, period:r, status:s) I(status)` | 13 | — |
| 15 | T | `entitlements(subscription>subscriptions, feature:s, limits:j) U(subscription,feature)` | 13 | — |
| 16 | B | `integrations(kind:s, external_key:s, secret_ref:s, enabled:b) U(kind,external_key)` | 13 | — |
| 17 | B | `legacy_links(source:s, relation:s, source_key:s, target_kind:s, target_id:uuid, digest:h) U(source,relation,source_key)` | 3/site | mapping input only |
| 18 | B | `layout_versions(revision:n, status:s, published_at:t?, author>memberships) U(revision) U(scope where status = published)` | 6 | — |
| 19 | B | `floors(layout>layout_versions, label:s, level:i, bounds:j) U(layout,level)` | 6 | — |
| 20 | B | `areas(floor>floors, kind:s, name:s, polygon:j, accessible:b) U(floor,name)` | 6 | — |
| 21 | B | `dining_tables(code:s, retired:t?) U(code)` | 6 | — |
| 22 | B | `table_layouts(layout>layout_versions, physical>dining_tables, area>areas, shape:s, footprint:j, capacity:i, accessible:b) U(layout,physical)` | 6 | — |
| 23 | B | `seats(position>table_layouts, code:s, kind:s, places:i, point:j) U(position,code)` | 6 | — |
| 24 | B | `approved_arrangements(layout>layout_versions, code:s, capacity:i, kind:s, approval>memberships, paths:j) U(layout,code)` | 6 | — |
| 25 | B | `arrangement_members(arrangement>approved_arrangements, position>table_layouts) U(arrangement,position)` | 6 | — |
| 26 | B | `table_status(physical>dining_tables, occupancy:s, verified_count:i?, readiness:s, blocked:b, actor>memberships, checked_at:t) U(physical)` | 6 | — |
| 27 | B | `customer_contacts(ciphertext:bytea, lookup:h?, retention_until:t?, active:b) I(lookup)` | 7 | customers (retail) |
| 28 | B | `accounts(contact>customer_contacts, number:s?, loyalty:q, state:s) U(number)` | 7 | customers (credit) |
| 29 | B | `guest_grants(contact>customer_contacts, object_kind:s, object_id:uuid, purpose:s, proof:h, expires:t, used_at:t?) U(proof)` | 7 | — |
| 30 | B | `booking_series(contact>customer_contacts, rule:j, zone:s)` | 7 | — |
| 31 | B | `bookings(contact>customer_contacts?, series>booking_series?, party:i, arrival:t, duration_min:i, policy>branch_policy_versions, needs:j, status:s, expires:t?, split_consent_at:t?) I(status,arrival) U(series,arrival)` | 7 | — |
| 32 | B | `booking_arrangements(booking>bookings, arrangement>approved_arrangements, party:i, released_at:t?) I(booking,released_at)` | 7 | — |
| 33 | B | `queue_entries(contact>customer_contacts?, party:i, needs:j, tier:i, joined_at:t, arrived_at:t?, status:s) I(status,tier,joined_at)` | 7 | — |
| 34 | B | `queue_offers(entry>queue_entries, hold>bookings?, expires:t, status:s) I(status,expires)` | 7 | — |
| 35 | B | `dining_sessions(booking>bookings?, queue>queue_entries?, party:i, state:s, seated_at:t?, departed_at:t?) U(booking) U(queue)` | 5 | — |
| 36 | B | `session_placements(session>dining_sessions, arrangement>approved_arrangements, started:t, ended:t?) I(session,started)` | 7 | — |
| 37 | B | `placement_tables(placement>session_placements, physical>dining_tables, released_at:t?) U(placement,physical) U(physical where released_at is null)` | 7 | — |
| 38 | B | `inventory_claims(physical>dining_tables, allocation>booking_arrangements?, placement>session_placements?, block_reason:s?, window:r, released_at:t?) I(released_at)` | 7 | — |
| 39 | B | `journey_events(session>dining_sessions, kind:s, occurred:t, origin:s, actor>memberships?, correction_of>journey_events?, evidence>observations?, status:s) I(session,occurred)` | 5 | — |
| 40 | B | `shifts(worker>memberships, period:r, role>roles) I(worker,period)` | 6 | — |
| 41 | B | `assignments(shift>shifts, area>areas?, session>dining_sessions?, period:r) I(session,period)` | 6 | — |
| 42 | B | `escalation_policies(policy>branch_policy_versions, kind:s, delays:j, recipients:j) U(policy,kind)` | 10 | — |
| 43 | B | `tasks(session>dining_sessions?, physical>dining_tables?, assignment>assignments?, rule>escalation_policies, due:t, status:s, ack_at:t?, completed_at:t?) I(status,due)` | 10 | — |
| 44 | B | `feedback(session>dining_sessions, rating:smallint, comment_cipher:bytea?) I(session)` | 10 | — |
| 45 | B | `categories(name:s, active:b) U(name)` | 3 | categories |
| 46 | B | `stock_items(sku:s, base_unit:s, kind:s, reorder:q, active:b) U(sku)` | 5 | catalogue (SKU only) |
| 47 | B | `products(stock>stock_items, category>categories, name:s, brand:s?, barcode:s?, cost:m, price:m, active:b) U(stock) U(barcode)` | 3 | catalogue + products |
| 48 | B | `ingredients(stock>stock_items, name:s, allergens:j) U(stock)` | 5 | — |
| 49 | B | `unit_conversions(stock>stock_items, unit:s, numerator:n, denominator:n) U(stock,unit)` | 5 | — |
| 50 | B | `stock_balances(stock>stock_items, on_hand:q, reserved:q) U(stock)` | 3 | products.stockquantity |
| 51 | B | `menu_versions(revision:n, policy>branch_policy_versions, status:s, effective:t) U(revision)` | 5 | — |
| 52 | B | `menu_items(menu>menu_versions, category>categories, code:s, name:s, price:m, available:b, station>kitchen_stations) U(menu,code)` | 5 | — |
| 53 | B | `modifiers(item>menu_items, code:s, group_code:s, min_choices:i, max_choices:i, price_delta:m) U(item,code)` | 5 | — |
| 54 | B | `recipes(item>menu_items, revision:i, yield_qty:q) U(item,revision)` | 5 | — |
| 55 | B | `recipe_parts(recipe>recipes, ingredient>ingredients, modifier>modifiers?, qty:q, unit:s) U NULLS NOT DISTINCT(recipe,ingredient,modifier)` | 5 | — |
| 56 | B | `orders(session>dining_sessions?, mode:s, policy>branch_policy_versions, opened_by>memberships, status:s, opened_at:t) I(session,status)` | 5 | — |
| 57 | B | `order_items(parent>orders, item>menu_items, recipe>recipes?, course:i, qty:i, unit_price:m, snapshot:j, instructions:s?, status:s) I(parent,course)` | 5 | — |
| 58 | B | `item_modifiers(line>order_items, modifier>modifiers, qty:i, unit_delta:m) U(line,modifier)` | 5 | — |
| 59 | B | `kitchen_stations(code:s, enabled:b) U(code)` | 5 | — |
| 60 | B | `kitchen_tickets(station>kitchen_stations, parent>orders, course:i, revision:i, status:s) U(station,parent,course,revision) I(station,status,created_at)` | 5 | — |
| 61 | B | `ticket_lines(ticket>kitchen_tickets, line>order_items, qty:i) U(ticket,line)` | 5 | — |
| 62 | B | `item_stage_events(ticket_line>ticket_lines, seq:n, stage:s, qty:i, occurred:t, actor>memberships, reason:s?) U(ticket_line,seq)` | 5 | — |
| 63 | B | `deliveries(ticket_line>ticket_lines, stage_event>item_stage_events, qty:i, actor>memberships, delivered_at:t) U(stage_event)` | 5 | — |
| 64 | B | `bills(session>dining_sessions?, policy>branch_policy_versions, status:s, subtotal:m, discount:m, tax:m, service:m, net:m, due:m) I(session,status)` | 5 | — |
| 65 | B | `bill_lines(bill>bills, line>order_items?, product>products?, qty:q, gross:m, discount:m, tax:m, service:m, net:m) I(bill)` | 5 | — |
| 66 | B | `invoice_series(series:s, business_day:d, last_number:n) U(series,business_day)` | 3 | invoice_counters |
| 67 | B | `sales(bill>bills, invoice:s, cashier>memberships, account>accounts?, sold_at:t, status:s, subtotal:m, discount:m, tax:m, service:m, net:m, tender:m, change:m, receipt:j) U(invoice) U(bill) I(account,status,sold_at)` | 3 | sales |
| 68 | B | `sale_lines(sale>sales, bill_line>bill_lines, name:s, qty:q, unit_price:m, unit_cost:m, discount:m, net:m) U(bill_line)` | 3 | saleitems |
| 69 | B | `payment_records(method:s, kind:s, amount:m, state:s, received_at:t, actor>memberships?, integration>integrations?, external_ref:s?, command>command_receipts, original>payment_records?) U(integration,external_ref) I(received_at)` | 3 | payments |
| 70 | B | `payment_allocations(payment>payment_records, bill>bills, amount:m) U(payment,bill)` | 5 | — |
| 71 | B | `booking_deposits(booking>bookings, payment>payment_records, amount:m, applied_to>bills?) U(payment)` | 5 | — |
| 72 | B | `provider_receipts(integration>integrations, external_id:s, digest:h, payment>payment_records?, state:s) U(integration,external_id)` | 5 | — |
| 73 | B | `adjustments(bill>bills, kind:s, reason:s, delta:m, actor>memberships, payment>payment_records?, approval>memberships?) I(bill)` | 5 | — |
| 74 | B | `stock_movements(stock>stock_items, seq:n, kind:s, delta:q, before_qty:q, after_qty:q, sale>sales?, stage>item_stage_events?, actor>memberships, reason:s, command>command_receipts) U(stock,seq) I(stock,created_at)` | 3 | inventorytransactions |
| 75 | B | `waste_records(movement>stock_movements, line>order_items?, qty:q, reason:s) U(movement)` | 5 | — |
| 76 | B | `product_snapshots(product>products?, action:s, payload:j, object_key:s?, digest:h) I(product,created_at)` | 3 | productbackups |
| 77 | B | `authority_epochs(epoch:n, writer>edge_devices, started:t, fenced_at:t?) U(epoch) U(scope where fenced_at is null)` | 13 | pos_authority (mode only) |
| 78 | B | `command_receipts(actor_key:s, operation:s, request_key:s, digest:h, epoch>authority_epochs, outcome:j, expires:t) U(actor_key,operation,request_key)` | 3 | command_receipts |
| 79 | B | `audit_entries(actor>memberships?, source:s, action:s, resource:s, resource_key:s, reason:s?, command>command_receipts?, occurred:t) I(resource,resource_key,occurred)` | 3 | auditlogs + identity_audit |
| 80 | B | `stream_heads(stream:s, epoch:n, last_seq:n) U(stream,epoch)` | 3 | branch_streams |
| 81 | B | `outbox_events(head>stream_heads, seq:n, event_type:s, schema_rev:i, aggregate_id:uuid, aggregate_version:n, body:j, available_at:t, sent_at:t?) U(head,seq) I(sent_at,available_at)` | 3 | pos_outbox |
| 82 | B | `inbox_receipts(consumer:s, event_id:uuid, digest:h, applied_at:t) U(consumer,event_id)` | 3 | pos_inbox |
| 83 | B | `consumer_checkpoints(consumer:s, stream:s, epoch:n, seq:n) U(consumer,stream,epoch)` | 13 | — |
| 84 | B | `notifications(task>tasks?, event>outbox_events, recipient_key:s, channel:s, state:s, next_try:t) U(event,recipient_key,channel) I(state,next_try)` | 10 | — |
| 85 | B | `backup_runs(manifest_ref:s, digest:h, bytes:n, state:s, tested_at:t?, protected_to:t) I(state,protected_to)` | 3/14 | backuplogs |
| 86 | B | `cameras(device>edge_devices, code:s, profile:s, secret_ref:s, enabled:b) U(code)` | 9 | — |
| 87 | B | `calibration_versions(camera>cameras, layout>layout_versions, revision:i, mapping:j, approved_by>memberships) U(camera,revision)` | 9 | — |
| 88 | B | `camera_regions(calibration>calibration_versions, position>table_layouts, polygon:j, mask:j) U(calibration,position)` | 9 | — |
| 89 | B | `stream_grants(camera>cameras, session>auth_sessions, purpose:s, expires:t, revoked:t?) I(session,expires)` | 9 | — |
| 90 | B | `health_snapshots(camera>cameras, sampled_at:t, state:s, skew_ms:i, frame_age_ms:i) I(camera,sampled_at)` | 9 | — |
| 91 | B | `observations(camera>cameras, device_epoch:n, seq:n, calibration>calibration_versions, physical>dining_tables?, model>model_releases, captured:r, received:t, kind:s, score:p, payload:j, status:s, expires:t) U(camera,device_epoch,seq) I(physical,received) I(expires)` | 9 | — |
| 92 | B | `reviews(observation>observations, reviewer>memberships, verdict:s, reason:s) I(observation,created_at)` | 9 | — |
| 93 | B | `corrections(review>reviews, replaces>corrections?, command>command_receipts, reason:s) I(review)` | 9 | — |
| 94 | B | `table_view(physical>dining_tables, dimensions:j, as_of:t, watermark:j) U(physical)` | 6 | — |
| 95 | B | `metric_rollups(metric:s, period:r, dimensions_hash:h, values:j, watermark:j) U(metric,period,dimensions_hash)` | 12 | — |
| 96 | B | `forecasts(model>model_releases, metric:s, physical>dining_tables?, horizon:r, as_of:t, quantiles:j, coverage:p) I(metric,as_of)` | 12 | — |
| 97 | T | `dataset_asset_catalog(digest:h, parent>dataset_asset_catalog?, rights_ref:s, source_ref:s, split_group:s, status:s) U(digest)` | 8A | — |
| 98 | T | `dataset_releases(manifest:h, ontology:s, rights_review:s, state:s) U(manifest)` | 8A | — |
| 99 | T | `dataset_members(release>dataset_releases, asset>dataset_asset_catalog, split:s, label_digest:h) U(release,asset)` | 8A | — |
| 100 | T | `model_releases(release>dataset_releases, artifact:h, signature:bytea, evaluation_ref:s, config:j, state:s) U(artifact)` | 8B | — |
| 101 | B | `model_deployments(device>edge_devices, model>model_releases, started:t, ended:t?) I(device,started)` | 9 | — |

## Phase 5 restaurant implementation (17 December 2026)

See [RESTAURANT_DOMAIN.md](RESTAURANT_DOMAIN.md), which is generated from code: 22 `rest_*` relations, 38 operations and 41 event kinds.

## Schema v7: reservations (17 Dec 2026, commit e98f1dc)
- **Common to every table**: tenant_id, branch_id and a composite PK/FK; RLS policy `scoped`. The migration requires the `btree_gist` extension, which is created by the migration owner and survives `pg_restore --no-owner` (verified).

| Table | Purpose | Notes |
|---|---|---|
| `rest_booking_policy` | One row per branch | revision; slot, default, large-party, buffer, hold, horizon, notice, late, no-show, protect and offer minutes; max/channel party; ranking `weights` jsonb |
| `rest_hours` | Weekly service intervals | Overnight allowed (close < open) |
| `rest_calendar` | Date exceptions | Closed or special hours |
| `rest_reservations` | Bookings | Columns:<br>• `code` (R-XXXXXXXX), `token_hash` bytea (unique, sha256 only), `version`<br>• `state` held/confirmed/arrived/seated/completed/cancelled/expired/no_show<br>• `starts_at`/`ends_at`, buffer, guest contact, accessible<br>• `tables int[]`, `session_id` (unique), `hold_expires_at`, `policy_revision`, lifecycle timestamps, reason |
| `rest_claims` | Table time claims | `during tstzrange` half-open including buffer; `active`. `EXCLUDE USING gist (tenant_id =, branch_id =, table_id =, during &&) WHERE (active)`. Maintenance blocks have a null reservation_id |
| `rest_reservation_history` | State transitions | Append-only (INSERT/SELECT only) |
| `rest_allocation_decisions` | Allocation explanation | mode, chosen, candidates, considered, elapsed_ms, truncated; append-only |
| `rest_waitlist` | Waiting parties | state waiting/offered/seated/cancelled/left; quote_min/max; reservation_id (unique); joined/seated/ended timestamps |
| `rest_waitlist_history` | Waitlist transitions | Append-only |

- **Runtime role grants**: column-level UPDATE only (see `restaurant-grants.sql`). Phase 6 (v6) tables are described in DIGITAL_TWIN_ARCHITECTURE.md and SPATIAL_DATA_MODEL.md.
- **Totals (v7)**: the isolated restore covered 69 relations; 58 tables had RLS enabled.

### Phase 5–7 hardening (schema v8, 18 Dec 2026)
| Table / column | Purpose | Notes |
|---|---|---|
| `rest_channel_guard` | Durable booking-channel counters | One row per (principal, client), where client is the sha256 of the session device. `window_start`, `writes`, `failures`. Counts only. Rows idle for more than 10 minutes are deleted. Grants: SELECT, INSERT, DELETE, UPDATE(window_start, writes, failures) |
| `rest_guest_retention` | Per-branch retention policy | Disabled by default. `reservation_days` and `waitlist_days` are 1–3650 or null. `approval` is required when enabled. Revisioned |
| `rest_guest_erasures` | Anonymisation log | kind, entity_id (unique per kind), basis retention/request, policy_revision, reason (free text; must not contain personal data, by convention), actor, at |
| `rest_reservations.anonymised_at`, `rest_waitlist.anonymised_at` | Anonymisation marker | Set together with the cleared contact fields; reservations also have `token_hash` nulled |
- **Totals (v8)**: 72 relations in the isolated restore; 61 tables with RLS.
