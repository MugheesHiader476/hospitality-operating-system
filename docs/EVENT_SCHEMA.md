# Event contract

Three classes carry distinct authority. Evidence observations describe what a camera or sensor estimated. Domain events record validated commands or provider facts after durable commit. Derived events carry projections, predictions and alerts with input watermarks. Review can associate evidence with a domain fact through a separately authorized command.

| Field group | Proposed contract |
| --- | --- |
| Identity and scope | Stable event ID, event type, schema version, tenant ID, branch ID, aggregate type and ID where applicable. Producer identity and source are verified by the consumer or admitted ingress. |
| Ordering | Occurred time, received time, authority epoch, aggregate version for committed events, sequence/checkpoint per publisher stream, correlation ID and causal event ID. For cameras include captured interval and clock quality. |
| Verification | Source such as staff, edge, POS, KDS, payment provider or rule. Verification status, optional calibrated confidence for estimates, confidence/model version, and references to earlier evidence or corrections. Human or transactional verification uses source and review status as evidence. |
| Payload and provenance | Typed, bounded payload; data classification; evidence/asset references with scoped access; layout/calibration version for camera facts. Corrections refer to superseded event and actor/reason. No contacts, secrets or raw frames in fan-out. |

| Event examples | Producer → consumer |
| --- | --- |
| `vision.occupancy_observed.v1`, `vision.interaction_suspected.v1`, `vision.layout_drift_suspected.v1`, `camera.health_changed.v1` | Edge → scoped evidence, health and staff review. Can inform observed dimensions and prompt verification. |
| `booking.confirmed.v1`, `booking.reallocated.v1`, `queue.offer_created.v1`, `session.seated.v1`, `session.relocated.v1`, `session.departed.v1` | Reservation and journey → twin, service alerts, analytics, notification workers. |
| `service.attendance_confirmed.v1`, `service.assistance_requested.v1`, `order.submitted.v1`, `kitchen.item_ready.v1`, `service.item_delivered.v1`, `payment.recorded.v1`, `table.readiness_confirmed.v1` | Owning modules → service/twin/read projections and analytics. Only validated source grants or provider proof can issue domain facts. |
| `forecast.availability_updated.v1`, `task.escalated.v1`, `timeline.entry_corrected.v1` | Forecast, task and review modules → authorized readers and notifications; correction updates dependent metrics. |

Outbox publish is at least once. Consumers process atomically with an inbox receipt and advance resumable checkpoints only after durable apply. Retries use the same IDs. An event type and version determine schema; use additive compatible changes within a major contract and coordinated parallel readers when changing semantics. On gaps, buffer within limits or recover via replay/snapshot. Route invalid messages for redacted review. Keep an epoch for every authoritative branch writer and device enrollment, distinct from aggregate version. Projectors receiving an older authorized event after a newer event cannot rewind state. Repair confirmed facts through a superseding command and rebuild affected projections; preserve why and when a record changed. Allow event occurrence timestamps to lag commits, but quarantine out-of-bounds clock skew and ambiguous placement joins. Multiple providers can describe the same activity; correlate by scope and source identity before emitting one operational fact.

## Hardening events (v8, 18 Dec 2026)
| Kind | Entity id | Reason field | Notes |
|---|---|---|---|
| `restaurant.retention_configured` | `rest_guest_retention.id` | `enabled` or `disabled` | Policy saved |
| `restaurant.guest_anonymised` | reservation or waitlist id | `retention` or `request` | Payload is `{zone,provenance}` only; no personal data |

The total is now 68 restaurant event kinds.
