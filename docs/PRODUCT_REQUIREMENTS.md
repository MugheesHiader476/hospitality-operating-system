# Product requirements

The [master specification](PROJECT_SPECIFICATION.md) is the preserved source. The [feature registry](FEATURE_REGISTRY.md) breaks its sections into requirements with test scenarios, gates, and known limits. Use those IDs in issues, API and event changes, migrations and acceptance evidence. Related roadmap phases can deliver increments of the same feature.

| Workflow | Product behavior | Requirements |
| --- | --- | --- |
| Book, check in, queue and seat | Present bookable slots in branch time. Commit approved table arrangements transactionally, respect grace and priority rules, and offer suitable alternatives. Check in by staff or scoped guest credential. Confirm safe seating with an auditable dining session. | RES, ALLOC, QUEUE, JRN, CUST |
| Manage the room | Publish authorized layouts, camera regions and seating rules. Let staff read multiple table dimensions, investigate evidence and correct operational records. An empty image or stale feed never releases a table. | TWIN, STATE, CV, CAM, MGR |
| Serve, prepare, deliver and pay | Assign staff, monitor timers, handle menu, assistance and bill requests, synchronize item-level kitchen stages, partial deliveries and separate payments. Staff can review uncertain service evidence. | SRV, ORD, JRN, WAIT |
| Forecast and improve | Present intervals and data coverage. Use verified signals for performance, distinguish sources of delay, and answer manager questions with scoped data, provenance and freshness. | PRED, ANA, AIA |
| Operate commercially | Scope people, configuration, cameras, records and entitlements. Maintain stable offline authority, recovery, privacy, accessible experiences and evidence-driven releases. | TEN, RBAC, OFF, SEC, UX, ENG, QA |

Branch configuration includes timezone, currency, display locale, opening hours and exceptions, durations and buffers, booking/grace rules, accessibility features, staffing rules, service thresholds and permitted integrations. Defaults and overrides must be versioned and auditable. Guest-facing screens expose only public listings, their own authorized records, aggregate estimates and bookable availability. Employees receive only data needed for assigned duties.

## Product questions for discovery

- Confirm pilot geography, number of branches, camera types and coverage, operating hours, languages, accessibility obligations, and expected peak booking and dining loads.
- Establish branch policies for duration, holds, waitlist offers, large groups, optional recurring bookings, optional split seating, sharing, late arrivals, no-shows, high chairs, and manual transitions.
- Validate guest verification and contact rules, channel preferences, service SLA ownership, provider and POS needs, payment reconciliation, and terminology with floor, reception and kitchen staff.
- Agree on field evidence and correction workflows with staff and legal/privacy stakeholders. Agree on program owners, release metrics and reporting definitions before pilot execution.
