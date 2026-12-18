# Feature registry

This registry is the authoritative delivery tracker for the [master specification](PROJECT_SPECIFICATION.md). Each row names a requirement, its module and source section, phase, dependencies, acceptance criteria, test suite, status and limit. Related behaviors are grouped under stable IDs. A planned row may have design documentation but still needs implementation and verification. An optional capability stays in scope and is gated by branch configuration or a later product decision.

**Priority** · P0 integrity, privacy or core product foundation. P1 committed operation. P2 later, optional or exploratory.  
**Test suites** · [T1–T8 and targets](TESTING_STRATEGY.md).  
**Status** · Planned, Documented, In progress, Implemented, Verified, or Deferred by recorded decision. Documented applies only to Phase 0 documentation deliverables.  
**P1 evidence** · Implemented means the local change exists. Installation and release gates remain open. See [task-level outcomes and limits](PHASE1_TASKS.json) and [execution evidence](PHASE1_EXECUTION.md). The later P2 instruction authorized POS-08. See [P2 scope and checks](PHASE2_EXECUTION.md).

**Dependencies** · Requirement IDs indicate upstream preconditions. Phase sequencing is defined in the [roadmap](DEVELOPMENT_ROADMAP.md). A dash means no specific blocker or limitation has yet been identified beyond the phase gate.

Phase means the revised delivery gate. Original numbers survive in the [roadmap crosswalk](DEVELOPMENT_ROADMAP.md). Priority codes are independent. The [ownership map](ARCHITECTURE_GAP_ANALYSIS.md) assigns each family to components. Test columns reference [suite and case definitions](TESTING_STRATEGY.md). Existing retail source alone cannot satisfy a planned hospitality requirement.

## Source crosswalk

| Master specification sections | Requirement families and design references |
| --- | --- |
| 1–3 · role, vision and engines | ENG-01, ENG-05, TEN, all operational families, [vision](PROJECT_VISION.md), [architecture](SYSTEM_ARCHITECTURE.md) |
| 4–6 · vision, twin, table state | CV, TWIN, STATE |
| 7–9 · booking, allocation, journey | RES, ALLOC, JRN |
| 10–13 · service, orders, prediction, queue | SRV, ORD, PRED, QUEUE |
| 14–18 · manager, customer, waiter, analytics and assistant | MGR, CUST, WAIT, ANA, AIA |
| 19–22 · tenancy, roles, cameras and datasets | TEN, RBAC, CAM, DATA |
| 23–25 · technology, offline, security | ENG-01, OFF, SEC, [technology evaluation](TECHNOLOGY_EVALUATION.md) |
| 26–29 · edge cases, UX, engineering, tests | QA, UX, ENG, [edge-case register](EDGE_CASES.md), [verification targets](TESTING_STRATEGY.md) |
| 30–34 · phases, persistence, rules, immediate scope and report | ENG-05 through ENG-08, [roadmap](DEVELOPMENT_ROADMAP.md), [persistent instructions](workspace/AGENTS.md), [status and completion report](PROJECT_STATUS.md) |

## Computer vision · §4

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CV-01 | Detect people, furniture and service objects | P1 | 8B | DATA-04 | Find people, tables, chairs, booths and benches with visibility; evaluate menus, trays, food and beverages for service work. | T4 T5 | Planned | Initial labels and cameras vary. |
| CV-02 | Anonymous temporal tracking and posture | P0 | 8B | CV-01 | Track temporary trajectories, standing/sitting and occlusion across frames with bounded IDs. | T4 T6 | Planned | Abstain when visibility is weak. |
| CV-03 | Associate and count guests | P0 | 8B | CV-01 CV-02 | In a calibrated evaluation layout, map people to table geometry and measure counts/occupancy with freshness and confidence. Use published layouts after integration. | T4 | Planned | Requires calibration and viewpoint coverage. |
| CV-04 | Arrival, departure and temporary absence evidence | P0 | 9 | CV-03 STATE-02 | Use temporal and available operational evidence for arrival/departure hypotheses; preserve active seating while guests step away. | T1 T4 T8 | Planned | Verified session joins mature in P10. Departure and readiness need authorized confirmation. |
| CV-05 | Staff role and waiter interaction estimates | P1 | 9 | CV-02 CAM-01 | Use coarse role estimates and dwell/sequence to distinguish attendance from walk-bys. | T4 T8 | Planned | Staff workflow integration is P10. Keep estimates out of sole-source evaluation. |
| CV-06 | Menu, order-taking and food delivery evidence | P1 | 9 | CV-01 CV-05 | Emit probable menu delivery, order-taking, trays and food/beverage delivery evidence with time span and provenance. | T4 T8 | Planned | Confirmed order and quantity integration is P10. |
| CV-07 | Cleanliness, preparation and clearing | P1 | 9 | CV-01 STATE-02 | Estimate dirty tables, plate clearing, cleaning and setup; allow staff review. | T4 T8 | Planned | Vision cannot certify readiness. |
| CV-08 | Possible assistance and furniture drift | P1 | 9 | CV-02 TWIN-04 | Detect possible assistance and repeated moved furniture or drift; raise actionable review. | T4 T8 | Planned | Intent and safe geometry require verification. |
| CV-09 | Multi-camera consistency and observation authority | P0 | 9 | CAM-03 CAM-04 | Synchronize captured intervals, dedupe overlap when feasible, retain uncertainty and handle failure, obstruction and stale evidence. | T4 T6 T7 | Planned | No permanent identifiers or automatic changes to confirmed records. |
## Digital restaurant twin · §5

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TWIN-01 | Interactive versioned floor plan | P1 | 6 | TEN-01 RBAC-02 | Create floors and sections, indoor/outdoor/private areas, entrances/exits/reception, kitchens/service stations and waiter zones. | T1 T3 | Implemented | Phase 6: floors/zones, SVG editor, immutable versions and rollback verified via API tests; Electron runtime blocked (sandbox). |
| TWIN-02 | Persistent furniture, capacity and geometry | P0 | 6 | TWIN-01 SEC-02 | Add, remove and move tables with persistent IDs, shape/dimensions, chairs, booths/benches and approved capacity. | T1 T2 T3 | Implemented | Persistent rest_tables IDs, geometry, overlap/bounds validation verified; UI runtime unverified. |
| TWIN-03 | Permitted arrangements and spatial rules | P0 | 6 | TWIN-02 | Define adjacent approved combinations, accessibility, restricted areas and safe paths; validate on publish. | T1 T3 T8 | Implemented | Approved combinations, adjacency, accessible flag; enforced by Phase 7 allocation. |
| TWIN-04 | Camera positions and monitored regions | P1 | 6 | TWIN-01 RBAC-02 | Register and position authorized camera records, map monitoring zones and compare physical furniture with published plan after evidence integration. | T3 T4 | Planned | Phase 9: camera records not started (contract documented in DIGITAL_TWIN_ARCHITECTURE.md). |
| TWIN-05 | Live table details and authorized feed | P1 | 6 | STATE-01 STATE-03 | Selecting a table shows occupancy/count, capacity, waiter, reservation, orders, timers, stage, camera health/confidence and history as modules come online; permit scoped feed/overlay where available. | T3 T4 T6 | Partially implemented | Staff-recorded live state, next booking; no camera feed (Phase 9). |
## Multidimensional table state · §6

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| STATE-01 | Independent table dimensions | P0 | 6 | TWIN-02 | Represent occupancy/count, capacity, commitments, cleanliness/readiness, session, service/orders, payment, assigned staff, camera, confidence and freshness independently. | T1 T3 | Implemented | Independent dimensions exposed by REST_TWIN; verified. |
| STATE-02 | Legal state transitions and derived operational stages | P0 | 6 | STATE-01 SEC-02 | Derive available, reserved, occupied, awaiting service, order placed, preparing food, food served, dining, pending payment, temporarily vacant, cleaning, unavailable and unknown from scoped facts; disallow contradictory transitions. | T1 T2 T3 | Partially implemented | Server-enforced transitions; reserved/blocked indicators; no camera-derived stages. |
| STATE-03 | Audit, freshness and manual correction | P0 | 6 | STATE-01 SEC-02 | Record actor/source and reason for manual or automated changes; expose as-of time, confidence and stale/unknown in UI. | T2 T3 T6 | Partially implemented | Audit+outbox per change, asOf/source on twin; no automated corrections yet. |
## Reservations · §7

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RES-01 | Create guest or staff reservation | P0 | 7 | TEN-01 ALLOC-01 ALLOC-02 | Collect date, arrival, party size, contact, seat/accessibility needs, special requests, occasion and duration. Allow guest booking subject to branch policy. | T1 T2 T3 T6 | Implemented | Staff and booking-channel reservations verified; email/SMS not sent. |
| RES-02 | Advance, immediate, walk-in, group and repeating bookings | P1 | 7 | RES-01 | Offer supported modes and enforce the same capacity and time constraints per occurrence. | T1 T2 T3 | Partially implemented | Advance, same-day, walk-in, group; recurring not implemented (no policy). |
| RES-03 | Change, cancel, late, no-show and check-in | P1 | 7 | RES-01 ALLOC-02 | Modify atomically, cancel/release, check in and handle grace/no-show races; link eligible cases to waitlist. | T1 T2 T3 | Implemented | Modify/cancel/check-in/late/no-show verified incl. failed-reschedule rollback. |
| RES-04 | Confirmations, reminders and holds | P1 | 7 | RES-01 OFF-02 | Send confirmations only after commit. Schedule policy reminders and expiry, dedupe sends and handle bounced and delayed channels. | T2 T3 T7 | Partially implemented | Holds with expiry verified; no confirmations or reminders sent (no provider). |
| RES-05 | Optional deposits and payment integration | P2 | 13 | RES-01 ORD-06 | Support configured future deposits and integrated payments with provider verification, terms and reconciliation. | T2 T3 T6 | Planned | Provider, refund and financial rules open. |
| RES-06 | Duplicate safeguards | P0 | 7 | ALLOC-02 SEC-02 | Deduplicate retries, flag or gate likely repeated requests, prevent time conflicts and preserve legitimate same-contact bookings. | T2 T7 | Implemented | Idempotency keys, same-key different-payload conflict, exclusion constraint verified. |
| RES-07 | Guest-data retention and erasure (infrastructure) | P1 | 7 | RES-01 | Owner-approved, disabled-by-default policy; dry-run; audited anonymisation preserving booking and financial facts. Status: Verified (API); UI not built; retention periods owner-decided |
| RES-08 | Durable booking-channel abuse protection | P1 | 7 | RES-01 | PostgreSQL-backed limits shared across instances; valid references never locked out. Status: Verified |
## Table allocation · §8

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ALLOC-01 | Deterministic hard constraints and best fit | P0 | 7 | TWIN-03 STATE-02 | Evaluate approved capacity, occupancy, commitments, duration, prep/cleaning, hours, adjacency, areas and accessibility before ranking. | T1 T2 | Implemented | Phase 7 hard constraints + best fit verified (50 scenarios). |
| ALLOC-02 | Transactional inventory claims | P0 | 7 | ALLOC-01 OFF-02 | Commit or roll back all table claims; prevent simultaneous overlaps and stop currently occupied tables being allocated on optimistic predictions. | T2 T7 | Implemented | rest_claims exclusion constraint + branch lock; concurrency and 23P01 proof verified. |
| ALLOC-03 | Preference, future demand and workload ranking | P1 | 7 | ALLOC-01 QUEUE-02 | Rank equivalent options deterministically using preferences, seat waste, staff workload and fairness; account for known future inventory demand. | T1 T5 T7 | Partially implemented | Configurable weights for waste/tables/setup/zone/kind/accessible scarcity; no future-demand or workload data yet. |
| ALLOC-04 | Explanations, alternatives and split consent | P1 | 7 | ALLOC-01 RES-01 | Explain allowed options and declining reasons, offer alternate slots or waiting, and require explicit consent for split seating. | T1 T3 T8 | Partially implemented | Reasons and alternatives returned; split seating not offered (no consent policy). |
| ALLOC-05 | Solver and rolling horizon evaluation | P2 | 7 | ALLOC-01 ALLOC-03 | Compare best-fit, graph enumeration, constraint programming, integer optimization and rolling-horizon results for waste, waiting, fairness, booking conflicts and performance. | T1 T7 | Partially implemented | Bounded candidate search chosen and timed (BOOKING_METRICS); no solver comparison run. |
| ALLOC-06 | Configurable shared seating | P2 | 13 | ALLOC-02 JRN-01 | Where permitted, enforce approved seat/partition capacity, occupancy and simultaneous whole-table conflict rules while preserving separate sessions. | T1 T2 T3 T8 | Planned | Disabled until the branch policy, safe partitions and concurrency checks are approved. |
## Customer journey · §9

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| JRN-01 | Stable dining session and placement history | P0 | 7 | STATE-01 RES-03 | Link arrival, check-in, queue and allocation to unique session, even after moving tables. Handle party changes and preserve audited placement history. | T1 T2 T3 | Planned | Sharing and high-chair policies vary. |
| JRN-02 | Front of house and service timeline | P1 | 10 | JRN-01 SRV-02 | Record arrival, check-in, queue, allocation, seating, first attendance, menu delivery, order taking/confirmation and assistance events. | T1 T2 T3 T8 | Planned | Human confirmation where evidence is ambiguous. |
| JRN-03 | Kitchen, delivery and bill milestones | P1 | 10 | JRN-01 ORD-03 ORD-06 | Record acceptance, preparation start/end, collection, first/complete delivery, bill request/presentation and payment; support courses, partial deliveries, order cancellations and reopenings. | T1 T2 T3 | Planned | Provider data may arrive late. |
| JRN-04 | Departure and reset milestones | P1 | 7 | JRN-01 STATE-02 | Record departure, cleaning start/end and readiness; payment and absence alone cannot release a table. | T1 T2 T3 | Planned | Manual readiness in first release. |
| JRN-05 | Event quality and provenance | P0 | 7 | OFF-02 SEC-02 | Track timestamps, source, confidence when applicable, verification, duplicates, corrections and delayed/out-of-order events. | T2 T4 T7 | Planned | Unknown and incomplete histories remain visible. |
## Waiter and service intelligence · §10

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SRV-01 | Staff registration, shifts and assignment | P1 | 6 | RBAC-01 TWIN-01 | Manage waiter identity, shifts, sections, tables, tasks and workload. Suggest assignments from availability, guests and tasks. | T1 T3 T8 | Planned | Suggestions need supervisor review. |
| SRV-02 | Service measurements and attribution | P1 | 10 | JRN-01 | Measure seating→attendance, seating→order confirmation, order taking, kitchen prep, ready→delivery, order→first and complete food, assistance response, bill and cleaning durations. | T1 T2 T8 | Planned | Kitchen-linked measures need ORD-03. Missing verified timestamps reduce coverage. |
| SRV-03 | Configurable task alerts and escalation | P1 | 10 | SRV-01 OFF-02 | Configure notify/escalate thresholds, including unattended parties, uncollected ready items and cleaning. Record acknowledgement, resolution and expiry. | T1 T2 T3 T7 | Planned | Example thresholds need product approval. |
| SRV-04 | Human correction and fair performance | P0 | 10 | SEC-06 JRN-05 | Separate waiter and kitchen delays, enable review and correction, and exclude unverified AI from disciplinary or individual performance conclusions. | T3 T6 T8 | Planned | Coverage constraints appear in reporting. |
## Orders, kitchen and payments · §11

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ORD-01 | Digital menu, modifiers and availability | P1 | 5 | TEN-01 INV-01 | Create categories, items, prices, modifiers, availability and special instructions; snapshot order pricing. | T1 T2 T3 | Implemented | Backend verified in test:restaurant; Electron screens built, runtime run blocked by host sandbox. Allergen/dietary text is staff-entered, not verified. See PHASE5_EXECUTION.md. |
| ORD-02 | Waiter order entry and kitchen display | P1 | 10 | JRN-01 ORD-01 | Submit table orders and additional orders to a station-based KDS; accept and progress kitchen items under role grants. | T1 T2 T3 | Planned | Menus and staff assignments needed. |
| ORD-03 | Item lifecycle, fulfillment and courses | P0 | 10 | ORD-02 | Handle preparation, ready quantities, collection, delivery, cancellation and reopening across orders and stations. Confirm partial/complete deliveries explicitly. | T1 T2 T3 T8 | Planned | Cameras alone do not commit kitchen or delivery records. |
| ORD-04 | Operational source authority | P0 | 10 | ORD-03 JRN-05 | Use accepted POS submissions, KDS prep, waiter delivery and payment evidence for the corresponding facts; keep camera evidence distinct. | T2 T4 T6 | Planned | Provider support depends on adapter quality. |
| ORD-05 | External POS adapter | P1 | 10 | ORD-02 SEC-04 OFF-02 | Provide versioned integration interface, verify scoped callbacks and persist reconciled references and replay-safe state. | T2 T6 T7 | Planned | Vendor and sandbox access undecided. |
| ORD-06 | Bills, separate payments and reconciliation | P0 | 10 | ORD-03 SEC-04 ORD-08 | Record bills, adjustments and partial/separate payment transactions and settlement without releasing a dining session. | T1 T2 T3 T6 | Planned | Online payments gated on provider. |
## Prediction · §12

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PRED-01 | Availability, wait and service baselines | P1 | 12 | JRN-05 ORD-03 | Forecast likely table release, guest waits, dining duration and food prep time with versioned intervals and coverage. | T5 T8 | Planned | Estimates cannot hold or book tables. |
| PRED-02 | Demand, workload and turnover forecast | P1 | 12 | PRED-01 ANA-01 | Estimate demand/peaks, conflicts/no-shows, workload, congestion, staffing and turnover across suitable horizons. | T5 T8 | Planned | Low coverage or branch drift can trigger abstention. |
| PRED-03 | Forecast validation and monitoring | P0 | 12 | PRED-01 DATA-07 | Use transparent rules/statistics first, compare candidates on verified records, report errors and calibration, and keep synthetic data separate. | T5 T8 | Planned | Targets are unverified until authorized field data arrives. |
## Virtual queue · §13

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| QUEUE-01 | Online and walk-in registration | P1 | 7 | RES-01 | Capture party size/status, confirm arrival, support cancellation and scoped customer notifications. | T1 T2 T3 | Implemented | Walk-in and channel waiting list verified. |
| QUEUE-02 | Transparent eligibility and priority | P0 | 7 | QUEUE-01 ALLOC-01 | Respect protected reservations, suitability, priority and large-party fairness. Explain bypass and approved alternate seating. | T1 T2 T8 | Implemented | Join-order with audited override (QUEUE_ORDER) verified. |
| QUEUE-03 | Wait estimates and offers | P1 | 7 | QUEUE-02 ALLOC-02 | Update wait range/status when conditions change; handle offers, acceptance, expiry and alternatives safely. | T1 T2 T3 T7 | Partially implemented | Policy-based wait range and offers/expiry verified; ranges are configured estimates, not predictions. |
## Manager dashboard · §14

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MGR-01 | Operational counts and occupancy view | P1 | 11 | STATE-01 TWIN-05 QUEUE-01 | Show total, available, occupied, reserved and dirty tables, seats, guest count, occupancy, sessions, upcoming reservations and queue. Drill down with scope filters. | T2 T3 T8 | Planned | Independent dimensions can overlap. |
| MGR-02 | Service, kitchen, alerts and predictions | P1 | 11 | SRV-02 SRV-03 ORD-03 | Show average wait/first response/prep/delivery, workload, overdue orders, critical alerts, camera health and table predictions when available. | T3 T7 T8 | Planned | Forecasts arrive in P12, sparse metrics show coverage. |
| MGR-03 | Floor-driven manual operation and evidence | P1 | 11 | TWIN-05 STATE-03 CAM-06 | Operate via interactive plan/timeline, authorized feeds and overlays, context-aware confirmation, override and correction. Distinguish verified, estimated, stale and unavailable data. | T3 T4 T6 T8 | Planned | Video requires a separate grant and connectivity. |
| MGR-04 | Historical analytics views | P1 | 12 | MGR-01 ANA-03 | Filter and drill down historical dashboards with snapshot timestamps and roles. | T3 T6 T8 | Planned | Cross-branch coverage varies. |
## Customer application · §15

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CUST-01 | Discovery and authoritative availability | P1 | 11 | TEN-01 RES-01 | Show enabled public branches and real bookable slots on mobile, derived from authoritative availability queries. | T2 T3 T6 | Planned | Discovery is opt-in by branch. |
| CUST-02 | Booking, history and QR check-in | P1 | 11 | RES-03 RES-04 | Create, modify, cancel, review authorized booking history/notifications and check in with a scoped QR. | T2 T3 T6 | Planned | Guest history tied to verified ownership. |
| CUST-03 | Menu, virtual queue and wait estimate | P1 | 11 | ORD-01 QUEUE-03 | Browse menus and join, observe or cancel an own queue entry with stale and pending displays. | T3 T6 | Planned | Ranges depend on venue data. |
| CUST-04 | Requests, bill and feedback | P1 | 11 | JRN-01 SRV-03 | Create own-session assistance/bill requests and submit feedback and ratings. | T2 T3 T6 | Planned | No video, employee information or sensitive operational records. |
| CUST-05 | Optional preorders and online payment | P2 | 13 | ORD-02 ORD-06 | Support authorized advance ordering and hosted or provider-backed payment when configured. | T2 T3 T6 | Planned | Policy, vendor and rollout open. |
## Waiter application · §16

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| WAIT-01 | Mobile staff session and assigned work | P1 | 11 | RBAC-01 SRV-01 | Secure login, assigned floor status/tables, service timers, new-customer alerts and shift information with minimal interactions. | T3 T6 T8 | Planned | Device and offline auth selection pending. |
| WAIT-02 | Orders, updates and task handling | P1 | 11 | SRV-03 ORD-03 | Enter orders, track kitchen/collection alerts, confirm delivery, respond to assistance/bill requests and acknowledge/complete tasks with cleaning coordination. | T2 T3 T8 | Planned | Staff permissions gate each action. |
| WAIT-03 | Feasible offline use | P1 | 13 | WAIT-01 OFF-01 OFF-02 | Keep LAN operations available if WAN fails. Show cached views/drafts and explicit commit state on client disconnect and recover safely. | T3 T6 T7 | Planned | Cannot confirm when no local authority is reachable. |
## Reporting and business analytics · §17

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ANA-01 | Demand, utilization and reservation reports | P1 | 12 | JRN-05 RES-03 | Report customer volume, occupancy, table/seat utilization, turnover, dining duration, wait distribution, conversion, cancellations/no-shows, lost demand and peak periods. | T2 T5 T8 | Planned | Define denominators and incomplete observations. |
| ANA-02 | Service, kitchen, revenue and satisfaction reports | P1 | 12 | SRV-02 ORD-06 CUST-04 | Report standards, workload, kitchen/food prep, cleaning, revenue and revenue per available seat-hour, satisfaction and bottlenecks. | T2 T5 T8 | Planned | Use verified measures and honest missingness. |
| ANA-03 | Frequency, comparisons, filters and exports | P1 | 12 | ANA-01 TEN-02 RBAC-02 | Offer real-time, daily, weekly, monthly and annual reports; date ranges, branch comparisons, scoped exports and completeness labels. | T2 T3 T6 T7 | Planned | Compare groups with disclosed definitions, coverage and timezones. |
## AI manager assistant · §18

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AIA-01 | Permission-scoped operational answers | P1 | 12 | MGR-02 ANA-03 PRED-01 SEC-05 | Answer attention, waits, party capacity, workload, table release, bottlenecks, staffing, utilization and shift delays from actual scoped data with explanation. | T3 T6 T8 | Planned | Sparse or stale evidence requires explicit uncertainty. |
| AIA-02 | Advisory boundaries and approvals | P0 | 12 | AIA-01 RBAC-02 SEC-05 | Start read-only; future consequential actions require separate authorization, validation, appropriate approval and audit. | T2 T6 T8 | Planned | No fabricated records or autonomous operational mutation. |
## Tenancy and commercial architecture · §19

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TEN-01 | Businesses, branches and localized configuration | P0 | 3 | RBAC-01 | Separate businesses with multiple branches, dining areas, floors, cameras and staff. Set rules for hours, locale/settings, service standards and integrations per branch. | T2 T3 T6 | In progress | Business, property, outlet and settings exercised. Future dining and service rules pending. [P3](PHASE3_EXECUTION.md) |
| TEN-02 | Branch and owner dashboards | P1 | 11 | TEN-01 RBAC-02 MGR-01 | Provide branch-scoped and centralized permitted operational views with cross-branch scope checks. | T3 T6 T8 | Planned | Comparative reporting arrives in P12. |
| TEN-03 | Subscriptions, feature permissions and integrations | P1 | 13 | TEN-01 RBAC-02 | Version configurable subscription plans, entitlements, integration access and provisioned settings without tenant crossover. | T2 T3 T6 | Planned | Billing and plan catalog open. |
## Roles and access · §20

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RBAC-01 | Scoped identity and configurable roles | P0 | 3 | - | Support platform admin, owner, branch manager/supervisor, receptionist, waiter, kitchen management/staff, cashier, cleaner, technical admin and customer at least privilege. | T2 T3 T6 | In progress | Owner, assigned Admin, Cashier and custom roles tested. MFA, recovery and future hospitality roles pending. [P3](PHASE3_EXECUTION.md) |
| RBAC-02 | Data scope and sensitive audit | P0 | 3 | RBAC-01 | Enforce platform/tenant/branch/resource scopes across APIs and storage, and audit configuration, overrides, video and payments. | T2 T6 | In progress | API, database, audit and event boundaries tested on v4. Media and platform workflows pending. [P3](PHASE3_EXECUTION.md) |
## Camera and edge infrastructure · §21

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CAM-01 | Authorized camera input adapters | P1 | 9 | SEC-03 | Support compatible CCTV/IP, RTSP, ONVIF, USB and recorded inputs through authorized adapters and device enrollment. | T4 T6 T7 | Planned | Validate exact device profiles and codecs. |
| CAM-02 | Adaptive processing and hardware | P1 | 9 | CAM-01 CV-01 | Run several streams with configurable FPS, bounded buffers/storage, CPU-compatible fallback and hardware acceleration when measured. | T4 T7 | Planned | GPU and device access unverified in current workspace. |
| CAM-03 | Health, reconnect and degraded operation | P0 | 9 | CAM-01 | Detect disconnect, obstruction and freeze, report freshness, reconnect and keep manual workflows usable over camera/inference loss. | T3 T4 T7 | Planned | 15-second goal depends on tested device profile. |
| CAM-04 | Calibration, time sync and event deduplication | P0 | 9 | CAM-01 TWIN-04 OFF-02 | Version calibration and clock quality, dedupe overlap and retry events, record confidence calibration and safe multi-camera matching. | T4 T7 | Planned | Ambiguous match remains unknown. |
| CAM-05 | Model versioning, promotion and rollback | P1 | 9 | CV-01 DATA-07 | Tie signed versions to evidence, evaluate candidate and restore previous model without changing confirmed facts. | T4 T5 T7 | Planned | Approved checkpoint and engine parity needed. |
| CAM-06 | Hybrid edge/cloud viewing and storage | P0 | 9 | SEC-03 CAM-01 | Keep video local by default, send scoped evidence/health to cloud and allow audited authorized live views/overlays within retention limits. | T4 T6 T7 | Planned | Remote access depends on site authorization and connectivity. |
## Dataset and continuous learning · §22

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DATA-01 | Discovery and eligibility | P0 | 8A | ENG-06 | Discover candidate catalogs and capture provenance, license, rights, consent and version evidence before approval. Apply the documented privacy gate before acquiring private data. | T5 T6 | Verified (P8A: registry, licence evidence, gate; restricted sources blocked) | Restricted sources (Roboflow, recordings) need credentials or authorisation; ShareAlike and publicity-rights decisions pending. |
| DATA-02 | Bounded downloading and extraction | P1 | 8A | DATA-01 | Resume approved downloads and extract relevant frames/clips with checksums, limits and parent lineage. | T5 T7 | Verified (P8A: COCO 2,425 images, 0 failures, resumable) | Use authorized sources and current disk budget. |
| DATA-03 | Cleaning, deduplication and normalization | P1 | 8A | DATA-02 | Clean assets, deduplicate exact and near copies, normalize schema and preserve original/derived references. | T5 | Verified (P8A: exact/perceptual/semantic dedup, normalisation with quarantine) | Cross-source rights and clips may be incomplete. |
| DATA-04 | Specialized corpora and difficult cases | P1 | 8A | DATA-01 | Specify detection/segmentation, posture, table association, occupancy/cleanliness, service, temporal events, tracking, operational timing, ambiguous scenes and separately tagged synthetic environments. | T4 T5 | Partial (P8A: COCO detection/keypoints + synthetic; no restaurant/video corpora) | Real footage and operational timing may follow pilot authorization. |
| DATA-05 | Assisted labeling and verified review | P1 | 8A | DATA-03 DATA-04 | Support segmentation, tracks, action annotation, QA/review queues, corrections and verified/unverified/AI/synthetic status. | T5 T6 | Implemented (P8A: candidates + review tooling with two-reviewer consensus; 0 human reviews) | Reviewer capacity and labeling volume open. |
| DATA-06 | Coverage, augmentation and split safety | P0 | 8A | DATA-05 | Measure balance, augment training, dedupe across splits, and group by venue, camera, time window and shared lineage. | T5 | Verified (P8A: coverage, train-only augmentation, grouped leakage-free split) | Keep validation/test representative and held out. |
| DATA-07 | Versioned exports and release evidence | P0 | 8A | DATA-06 | Export versioned checksums, training formats, quality and provenance reports and reproduce release content. | T5 | Implemented (P8A: ssds-0.1.0 reproducible, audited; Provisional, quality gates not passed) | Approval and gate for first release pending. |
| DATA-08 | Continuous active learning | P1 | 15 | DATA-07 CAM-05 | Nominate difficult approved examples, review/label, then evaluate separate model release and rollback. | T4 T5 T8 | Planned | No operational evidence is silently relabeled. |
## Offline and resilience · §24

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| OFF-01 | Single writer and local authority | P0 | 13 | TEN-01 OFF-02 | Stable one-writer ownership, fenced transfer and public booking pause during partition. Keep existing reservations and local staff, manual table/session, timer, order/KDS and monitoring workflows where enabled. | T2 T3 T7 | Planned | Enforce one writer from the first transaction. P13 validates LAN failover controls. |
| OFF-02 | Durable events, idempotency and synchronization | P0 | 3 | TEN-01 | Persist confirmations durably, retry with checkpoints, detect gaps/conflicts, resolve through authority and deduplicate replay. | T2 T7 | Planned | P2 transport, P3 scoped durability, P13 LAN and WAN validation. |
| OFF-03 | Recovery and tested backups | P0 | 13 | OFF-02 | Restore encrypted backups, recover from restarts and power outages, reconnect cameras and verify reservation/order/payment integrity. | T4 T7 | Planned | Backup and recovery objectives await pilot. |
## Security and privacy · §25

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SEC-01 | Secure sign-in, sessions and abuse controls | P0 | 3 | RBAC-01 | Verify auth and recovery, least-privilege sessions, encryption, CSRF/origin protection where applicable, rate/size limits and revocation. | T2 T6 T7 | In progress | Local scoped sessions and revocation tested. Site TLS, enrollment and account recovery remain open. [P3](PHASE3_EXECUTION.md) |
| SEC-02 | Input validation, sanitization and audit foundation | P0 | 3 | RBAC-01 | Use safe queries, XSS-safe output, typed inputs, audited privileged changes, log redaction, secret management and dependency risk controls. | T2 T6 | In progress | Scoped DTOs, application audit and runtime dependency checks passed. Development audit and site secrets remain open. [P3](PHASE3_EXECUTION.md) |
| SEC-03 | Camera isolation, SSRF and private media | P0 | 9 | SEC-01 SEC-02 | Only allow enrolled network targets, vault credentials, isolate devices, constrain uploads and archive grants with camera access audit. | T4 T6 | Planned | Venue networking and privacy authorization needed. |
| SEC-04 | Reservation and payment integrity | P0 | 7 | OFF-02 SEC-02 | Reject unauthorized state, replay or conflicting allocations. Integrate canonically verified payment facts as provider contracts come online. | T2 T6 T7 | Planned | Payment adapter in P10/P13. |
| SEC-05 | Prompt-injection and safe AI tooling | P0 | 12 | RBAC-02 SEC-02 | Enforce caller-scoped read-only assistant tools, typed args, minimization and adversarial verification. | T2 T6 | Planned | Prompt instructions alone cannot enforce authority. |
| SEC-06 | Privacy, minimization and lawful use | P0 | 3 | - | Design retention/deletion, anonymous temporary tracking, no biometrics/emotion/covert audio/permanent tracking, privacy review and fair human verification before real-world use. | T5 T6 T8 | In progress | Export controls and retention design recorded. Live rights review, custody and deletion verification remain open. [P3](PHASE3_EXECUTION.md) |
## UX and accessibility · §27

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| UX-01 | Responsive, accessible design system | P1 | 11 | TWIN-01 | Use reusable responsive components, legible type/contrast, text and color cues, keyboard interaction and accessible navigation/floor plan. | T3 T8 | In progress | Desktop evidence in [accessibility review](ACCESSIBILITY_REPORT.md). Future device review remains. |
| UX-02 | Real-time and degraded states | P0 | 11 | STATE-03 OFF-02 | Show loading/empty/error/offline, camera health, AI uncertainty and freshness, quick interactions and configurable notifications. | T3 T7 T8 | In progress | Desktop session, loading and service states implemented. Evidence, camera and AI surfaces remain planned. |
| UX-03 | Locale, timezone and currency | P1 | 3 | TEN-01 | Keep locale-ready text/dates, branch timezone and exact currency semantics with localized display. | T1 T2 T3 | In progress | Branch clock and PKR formatting. Full localization remains open. |
## Engineering governance · §§1–3, 23, 28, 30–34

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ENG-01 | Technology and system boundaries | P0 | 0 | - | Document candidate stack, commercial/resource evaluation, 12 engines, interfaces and failure ownership. | Review | Documented | Version choices need implementation probes. |
| ENG-02 | Maintainable and reproducible application | P0 | 2 | ENG-01 | Use type safety, modular boundaries, migrations, pinned builds and dependencies, explicit config, secure defaults and consistent naming. | T1 T2 T6 T7 | Implemented | Shared core, migrations and locked builds verified on Linux. Packaging audit remains open. |
| ENG-03 | Contracts, diagnostics and quality gates | P0 | 2 | ENG-02 | Version API/event contracts, provide automated tests, structured logs, error handling, performance signals, ADRs and technical docs. | T1 T2 T7 | Implemented | v1 schemas, structured logs, local diagnostics and measured tests. Site monitoring remains open. |
| ENG-04 | Real-world deploy and improvement | P1 | 15 | QA-03 DATA-08 OFF-03 | Deploy with approved venues, validate outcomes with staff, collect difficult cases within rights and release through monitored promotion. | T5 T7 T8 | Planned | Pilot authorization and outcomes open. |
| ENG-05 | Persistent knowledge and accepted feature scope | P0 | 0 | - | Store specification, feature IDs, engineering rules and named designs; trace scope changes, priority, dependencies, phase, acceptance and verification. | Review | Documented | Future runs must update evidence and decisions. |
| ENG-06 | Phase plan, scope rules and handoff | P0 | 0 | ENG-05 | Map original phases 0–12 to revised phases 0–15, pending decisions, technical risks and readiness. Wait for separate authorization before dataset or implementation activity. | Review | Documented | Separate POS and dataset authorization pending. |
| ENG-07 | Verified progress and change controls | P0 | 0 | ENG-05 | Preserve valid work, check actual execution, record limitations, protect secrets and seek authorization for destructive/costly/external actions. | Review | Documented | Continuing engineering rule. |
| ENG-08 | Environment inspection and Phase 0 report | P0 | 0 | ENG-01 ENG-06 | Record repository and runtime facts, trace coverage, list artifacts and deliver a completion report with blockers and Phase 1 status. | Review | Documented | Nested POS checkout verified. Parent Git root unavailable. |
## Edge cases and verification · §§26, 29

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| QA-01 | Structured edge-case register | P0 | 0 | - | Enumerate all mandatory cases and expected behavior including occupancy, delay, furniture, concurrency, device, power and access failure. | Review | Documented | Future phases attach regression evidence. |
| QA-02 | Comprehensive test strategy | P0 | 0 | ENG-01 | Plan unit/integration/E2E, transactions/concurrency, optimizer/FSM, vision, data/forecast, UI/a11y, contracts, security, load, recovery and real-venue tests. | Review | Documented | All execution awaits applicable implementation. |
| QA-03 | Measurable performance and field validation | P0 | 14 | QA-02 DATA-07 | Measure 95% occupancy, 95% exact count, 90% waiter interaction F1, 3-second dashboard, 1-second allocation, zero tested double bookings, 15-second camera failure when feasible and longer-term wait MAE below 5 minutes under defined protocols. | T2 T4 T5 T7 T8 | Planned | All numbers are objectives; owning phases measure increments. |


## SecureStore transformation • owner instruction §§1–26

The [audit](EXISTING_REPOSITORY_AUDIT.md) and [reuse matrix](COMPONENT_REUSE_MATRIX.md) cover §§1–5. POS rows cover §§6–10, 12, 18, 20 and 23. INV and ORD extend §11. CV/CAM/TWIN/RES/ALLOC and DATA cover §§13–15 and 19. UX-04 covers §16. OFF covers §17. ENG and QA govern §§21–26. All additions start Planned.

| ID | Feature | Priority | Phase | Dependencies | Acceptance criteria | Tests | Status | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| POS-01 | Baseline and isolated harness | P0 | 1 | ENG-06 | Inventory source, approved installation evidence and recovery needs. Refuse any non-test DB before boot. | T2 T6 T7 S1 | Implemented | Owner access and deployed engine unknown. |
| POS-02 | Native PostgreSQL and upgrade runner | P0 | 1 | POS-01 | Typed projections, transactional version history, existing and pristine parity. | T2 S2 | Implemented | Schema drift needs separate review. |
| POS-03 | Desktop identity and permissions | P0 | 1 | POS-02 | Preserve bcrypt, single bootstrap, last active admin, revocation and field filtering. | T2 T6 S3 | Implemented | Full multi-user sessions in P3. |
| POS-04 | Exact retail settlement | P0 | 1 | POS-02 POS-03 | Verified price, tax and discount, durable command outcome, one invoice per intent. | T1 T2 S4 | Implemented | Confirm fiscal and rounding policy. |
| POS-05 | SKU movement ledger | P0 | 1 | POS-02 | Preserve prices and inactive products. Concurrent deltas and audit reconcile. | T1 T2 S5 | Implemented | Duplicate legacy codes may exist. |
| POS-06 | Credit and reversals | P0 | 1 | POS-04 POS-05 | Lock FIFO allocation and once-only reversal. Reconcile tender, balance and stock. | T2 T7 S6 | Implemented | Refund policy pending. |
| POS-07 | Recovery and historical fidelity | P0 | 1 | POS-01 | Isolated restore, manifest verification, receipt, export and history comparisons. | T2 T3 T7 S7 S8 | Implemented | Private installation rehearsal needs approval. |
| POS-08 | Transport-neutral POS | P0 | 2 | POS-06 POS-07 | IPC and HTTP parity, print adapter, versioned errors and crash-safe receipts. | T2 T3 T7 S9 | Implemented | Local REST, command recovery, authenticated events and both Electron paths verified. No public rollout. |
| POS-09 | Versioned business profiles | P1 | 3 | TEN-01 POS-08 | Separate retail and empty hospitality onboarding, no data reassignment. | T2 T6 | Implemented | v1 retail snapshot and fresh cafe onboarding exercised. Site mapping requires approval. [P3](PHASE3_EXECUTION.md) |
| INV-01 | Ingredient, SKU and recipe separation | P0 | 5 | POS-05 POS-09 | Validate units, conversions, yields, modifier deltas and version lineage. | T1 T2 | Implemented | Verified: units g/ml/each, standard kg/l factors, recipe versions with yield, modifier deltas. No weight↔volume conversion by design. See PHASE5_EXECUTION.md. |
| INV-02 | Consumption and waste | P0 | 5 | INV-01 | Reserve and consume once, release unused quantity and reconcile waste without double deduction. | T1 T2 T7 | Implemented | Verified incl. concurrent scarce-stock submission; prepared_waste never restocks; manual waste separate. See PHASE5_EXECUTION.md. |
| ORD-07 | Takeaway and concurrent dine-in | P1 | 5 | ORD-01 INV-02 | Manual session reference or takeaway, multiple orders, immutable prices, courses and instructions. | T1 T2 T3 | Implemented | Verified takeaway, multiple orders, price/recipe snapshots, multi-station tickets. See PHASE5_EXECUTION.md. |
| ORD-08 | Split billing and refunds | P0 | 5 | ORD-07 POS-06 | Allocate charge, discount, tax and service exactly. Multiple tenders, refunds and immutable sale receipt. | T1 T2 T7 | Partially implemented | Item splits, exact discount/tax allocation, multiple cash tenders verified. Service charge, amount/equal splits and refunds need owner policy. See PHASE5_EXECUTION.md. |
| UX-04 | Original Embra-inspired foundation | P1 | 4 | POS-08 | Share accessible tokens, print rules and controls, preserve till workflows without Framer or mock outcomes. | T3 T6 S9 | Implemented | [P4 report](PHASE4_EXECUTION.md), [tokens](DESIGN_TOKEN_REGISTRY.md), [gallery](../../evidence/phase4/index.html). Physical equipment checks remain. |

## Phase 3 evidence

TEN-01, RBAC-01/02, SEC-01/02/06 and POS-09 have scoped implementation evidence in the [task register](PHASE3_TASKS.json). POS-01–08 and OFF-02 have regression evidence in [checks](PHASE3_CHECKS.json). Status describes the entire requirement. The tested local foundation covers only part of the broader hospitality and site requirements. TEN-02 and TEN-03 stay planned.
