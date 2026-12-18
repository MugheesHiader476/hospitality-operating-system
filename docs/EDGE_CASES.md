# Edge-case register

The scenario IDs support implementation regression and pilot acceptance. Tests are proposed in [testing strategy](TESTING_STRATEGY.md).

| ID | Scenario | Expected behavior and verification |
| --- | --- | --- |
| EC-01 | Guests step away or leave personal belongings | Keep active session and committed inventory. Display temporarily vacant or uncertain. Verify that camera disappearance, a staff shift change or payment does not free the table. T1 T4 |
| EC-02 | Customers relocate, join late or exceed booked size | Preserve session and event links; atomically validate and move placement. Recheck capacity, approved combination or permitted seating, flag extras and request authority. T1 T2 T3 |
| EC-03 | Tables/chairs are moved or camera drifts | Flag repeated discrepancy; preserve last approved geometry and capacity. Recalibrate/publish only via permissions and layout validation. T3 T4 |
| EC-04 | Booth, bench, multiple parties sharing, children or high chairs | Model approved seating and physical safety rules. Private bookings are default. Enable sharing only with approved seat-granularity claims, mutual table/seat exclusion rules and tests. T1 T2 T3 |
| EC-05 | Large party or adjacent table combination | Verify explicit approved arrangement, effective capacity and accessibility. All claims commit together; split seating needs recorded consent. T1 T2 |
| EC-06 | Camera obstructed, dark, crowded, disconnected or overlapping | Mark and degrade observation quality, avoid duplicate counts and freeze camera-dependent actions. Keep staff workflow and expose recovery. T4 T7 |
| EC-07 | Incorrect AI, walk-by, waiter crosses zones or serves multiple tables | Estimate and review, do not confirm attendance or attribute delay without support. Resolve to a placement using synchronized time and ambiguity rules. T4 T8 |
| EC-08 | Partial delivery, multiple courses/orders, cancelled items and reopened orders | Compute quantities by course/order, keep unaffected items and payment reconciliation. Retry without adding duplicates. T1 T2 T3 |
| EC-09 | Split payments or guests stay seated after payment | Keep separate settlement and occupancy. Reconcile provider callbacks without losing bills, reopening settled records silently, or auto-clearing placements. T1 T2 |
| EC-10 | Dirty empty table, cleaning delay or reserved guest arrives during overstay | Staff verifies departure, manages cleaning and marks readiness. Protect later bookings, notify reception and offer alternate staffing or seating assistance. T1 T3 |
| EC-11 | Late check-in or no-show timer races arrival | Validate grace settings and authoritative state under lock. Ignore outdated timer versions. Log expiry or override with reason. T1 T2 |
| EC-12 | Concurrent overlapping bookings, group modifications or expired holds | Enforce exclusion for each member table and rollback if any claim conflicts. Recheck expired holds under transaction and keep previous claims on a failed edit. T2 T7 |
| EC-13 | Internet interruption, local client loss, service restart or power failure | Single recognized authority, durable commits and replay; public confirmations pause. Drafts remain visibly unconfirmed. Test disk/restore scope and provider reconciliation. T3 T7 |
| EC-14 | Delayed, duplicate or reordered events and invalid timestamps | Dedupe and use committed versions, preserve actual time and ingest time separately. Flag skew and unresolved mappings. Rebuild views using auditable corrections. T2 T7 |
| EC-15 | Unauthorized operations or account revoked while subscribed | Deny access, recheck grants, close subscribers as policy requires and log safe security metadata. T6 |
| EC-16 | Database or AI model failure, stale dashboard | Fail safe on authoritative writes, label stale data and revert to available manual operations when AI fails. Demand fresh snapshot after recovery. T3 T4 T7 |
| EC-17 | Daylight-saving discontinuity, wrong branch timezone or clock jump | Require an unambiguous local time and check branch hours. Use monotonic time for within-process timers and persisted UTC deadlines for recovery. T1 T2 T7 |
| EC-18 | POS or payment timeout, retries then reconciliation | Treat timeout as unknown, keep provider-scoped request identity and validate later record before retrying a consequential provider call. T2 T7 |
| EC-19 | Queue starvation, offer expiry or simultaneous offer acceptance | Monitor skip counts, audit override/priority, protect confirmed reservations and apply offer hold/expiry atomically. T1 T2 T3 |
| EC-20 | Data deletion, loss of training rights or version mismatch | Revoke access and follow lineage to affected raw assets, derivatives, exports and release manifests; quarantine model/asset risk pending review. T5 T6 |
