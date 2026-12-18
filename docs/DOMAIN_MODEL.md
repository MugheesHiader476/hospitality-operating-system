# Domain model

| Aggregate or entity | Identity, relationships and invariants |
| --- | --- |
| Tenant, Branch, PolicyVersion | One business has one or more branches, including hotel dining venues. Policies cover hours, locale, currency, duration, cleaning, sharing, priority and service thresholds. Effective versions are recorded on decisions. |
| Principal, Membership, Role, Entitlement | Platform, tenant and branch scopes. Assigned waiter, kitchen station, device and guest resource scopes further limit access. |
| LayoutVersion, Floor, Area, Table, Seat, ApprovedArrangement | Table has a stable ID across layout versions. Geometry, booth attributes, paths, accessible seats, chair positions, camera regions and combination memberships are versioned. Published capacity changes revalidate affected reservations. |
| Booking, InventoryClaim, QueueEntry | Booking groups one or more protected physical-table intervals. A queue entry records check-in, priority, party needs, offer and expiry. Booking can exist without a customer account. |
| DiningSession, SessionPlacement, JourneyEvent | Session identifies a group across relocations. Each placement records all occupied tables and its time interval. Events independently capture happened time, received time, source, verification, confidence when applicable and evidence references. |
| Shift, Assignment, Task, ServicePolicy | Assignment has branch scope and validity. Tasks have a responsible role and acknowledgement and resolution states. Timer start/end conditions are expressed as verified events. |
| MenuVersion, Item, Modifier, Order, OrderItem, Delivery, Bill, PaymentRecord | Prices are snapshotted at submission. Items can be coursed or sent to stations and fulfilled in quantities. Bills can be split and reconciled without marking guests departed. |
| Camera, EdgeDevice, CalibrationVersion, Observation | Authenticated edge emits evidence and health for mapped, authorized tables. Temporary tracks remain governed by a bounded lifetime. Observations link to a session only after unambiguous placement/time matching or review. |
| Correction, AuditEntry, Prediction, AnalyticProjection, Feedback | Corrections supersede or reverse facts with actor and reason. Predictions carry intervals and model/version. Reports carry data coverage, filter scope and snapshot watermark. |

## Independent table dimensions

| Dimension | Values and source | Decision rule |
| --- | --- | --- |
| Physical occupancy and guests | Occupied, observed empty, temporarily vacant or unknown. Confirmed guest count and estimated count are separate, each timestamped. | Empty or absent vision evidence cannot close a session. Guest count over capacity triggers staff review or relocation. |
| Capacity and reservations | Approved capacity, approved arrangement/seats and dated commitments from layout and booking. | Capacity effect is granted only through authorized configuration. Commitments coexist with seating and service. |
| Readiness and availability | Ready, dirty, cleaning, blocked or disabled; staff-confirmed workflow and configured constraints. | Seat only when operationally ready and inventory/rules allow. |
| Active session | None, seated, temporarily away, departed/closed. Multiple sessions per physical table only when an authorized sharing policy and inventory model support it. | Active placement is independent of financial or camera observations. |
| Service and orders | Awaiting service, order placed, preparing food, food served, dining and item/quantity progression. | Display next actionable stage and preserve independent simultaneous stages. |
| Payment and staff | Not requested, requested, presented, pending, settled, reversed or failed. Responsible staff and task assignments. | One settled bill need not settle remaining bills. Payment alone never closes a session. |
| Camera and evidence | Monitoring health, model confidence, layout version and freshness. | Show timestamp and degradation independent of manual availability and current workflow. |

Availability means no conflicting claim for the relevant time, no active blocking placement for immediate seating, readiness, approved arrangements and valid policy. UI derives operational chips including available, reserved, occupied, awaiting service, order placed, preparing food, food served, dining, payment pending, temporarily vacant, cleaning, unavailable and unknown. The occupancy forecast is a separate display dimension.

## Lifecycle and journey

- Reservation is confirmed, checked in and seated, or cancelled/no-show. An optional hold expires or converts. Changes replace inventory atomically under the booking version. Departure is a session event.
- Arrival, check-in, waitlist entry, allocation and seating are distinct. A journey can begin before seating. Within one session record first waiter attendance, menu delivery, order taking and confirmation, kitchen acceptance, preparation start/completion, food collection, first/complete food delivery, additional service requests, bill request/presentation and payment completion.
- Departure ends occupancy by authorized action. Cleaning start, completion and readiness may follow even once the guest-facing session closes. Each physical table in the placement can complete cleaning separately. Reservations for subsequent guests stay intact during this progression.
- Relocation preserves session ID and atomically closes/opens placement intervals. Joining guests requires rechecking approved layout/seats; staff can arrange authorized extra capacity or alternatives. Open sessions can have multiple orders, courses and payments.
- A kitchen item passes through submitted, accepted, preparing, ready, collected and delivered states, using quantities for partial actions. Cancellation, correction and reopen rules preserve prior history. Complete order delivery is based on verified fulfilled quantities against live non-cancelled quantities. Billing uses explicit money amounts in currency minor units. Provider-dependent reversal/refund uses a reconciliation record.
- Timeline entries may arrive late. Aggregate versions order authoritative state changes. Happened time orders the display with stable tie-breaking. Missing observations remain visible as gaps. A late observation can trigger review or a historical metric revision without rewinding live order or session state.

## Reporting definitions

For each projection store scope, interval, input watermark, definition version, eligible denominator, missing/estimated count and correction version. Report branch-local operational periods with explicit UTC boundaries and disclose filters. Compare branches only for comparable measures or display coverage differences.

| Metric | Initial definition |
| --- | --- |
| Occupancy and seat utilization | Occupied tables divided by configured usable tables at an instant. Seat utilization uses known seated guests over usable seats and reports unknown count separately. Over time use compatible table-minutes or seat-minutes. |
| Guest volume, dining time and turnover | Verified guests and sessions. Dining duration uses confirmed seating to departure. Turnover uses completed sessions per available table over the chosen period. |
| Wait, service and kitchen | Journey timestamp differences, with wait from confirmed arrival or queue join as defined for that report. Separate kitchen prep from ready-to-delivery and publish sample sizes and adherence to the policy active at each event. |
| Reservation conversion, cancellation and no-show | Use documented booking or inquiry cohort definitions. Show realized seating, cancellations/no-shows and captured unfulfilled demand, with proxy or unknown intent labeled. |
| Revenue and seat-hour yield | Sum verified settlement or applicable signed revenue events by accounting definition. Report refunds/adjustments consistently. Divide by approved available seat-hours for the period in the same branch scope and currency. |
| Staffing, satisfaction and bottlenecks | Use task/guest counts and verified durations alongside coverage and branch context. Keep ratings participation clear and provide source detail for bottleneck drill-down. |
