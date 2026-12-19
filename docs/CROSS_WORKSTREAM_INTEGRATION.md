# Integration boundary for later phases

The Phase 7.5 workstream does not change the PostgreSQL schema, API version, model contracts or domain event names. The core API and its v1.1.0 typed routes retain tenant/branch context, physical table identifiers, floor version IDs, scoped reservation and dining session IDs, order IDs and durable event IDs. The dataset pipeline remains on its own branch.

Preserve the existing EVENT_SCHEMA.md, DIGITAL_TWIN_ARCHITECTURE.md, CAMERA_ARCHITECTURE.md, SPATIAL_DATA_MODEL.md and AI_ARCHITECTURE.md decisions. Future camera observations require scope, camera and region IDs, exact published layout/calibration version, captured and received time, source, model version, verification status and optional calibrated confidence. Unknown and stale observations remain explicit; an observation cannot confirm departure, release a table, alter a bill or constitute a booking.

Future assistant boundary proposal:

| Contract | Required properties |
|---|---|
| Observation | observation ID/schema version, tenant/branch, source/device, capture interval, received timestamp, entity and geometry references, confidence if calibrated, verification and freshness |
| Recommendation | ID, rule/model version, inputs and evidence IDs, associated entity versions, reason, expiry, uncertainty, authoring agent |
| Action proposal | Approved operation ID, typed arguments, scope and expected domain revision, proposal ID/idempotency key, approval requirements, reason |
| Approval | Authenticated actor, exact proposal digest, decision, reason, timestamp and expiry |
| Execution result | Existing authoritative command response, receipt/event ID, correlation, terminal outcome or recoverable ambiguity |
| Human override | Actor with domain permission, reason, superseded recommendation/observation IDs and audit reference |

No new production AI service or inferred state is wired. Future ingress validates scoped device identity, schema version and provenance, and keeps restricted evidence separate from committed business facts. Agents invoke the same authorized domain commands with version and idempotency checks; action approvals do not override permission checks.

Integration order after owner review: preserve both branch checkpoints, merge the documented Phase 7.5 and Phase 8A.2 changes in a separate integration branch, reconcile shared documentation conflicts in status/roadmap/registry, rerun API, boundary, tenant, restaurant, browser and dataset contract tests, then authorize the Phase 8B gate separately. No model training or production camera access is part of this work.
