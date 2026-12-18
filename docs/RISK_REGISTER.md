# Risk register

Ratings are planning estimates. Owners are role assignments for the upcoming team. The linked [decision log](DECISION_LOG.md) records questions requiring resolution.

| ID | Risk and impact | Owner | Mitigation and evidence gate |
| --- | --- | --- | --- |
| R-01 | Critical · Concurrent requests or partitioned authority produce inconsistent bookings | Backend | Single writer, atomic interval claims, race tests, cutover and replay drills. |
| R-02 | High · Vision marks an occupied or dirty table free | Operations and AI | Separate evidence, readiness and session authority, and test abstention on field edge cases. |
| R-03 | High · Privacy, employee monitoring, camera or footage rights prevent field use | Product, privacy and site owner | Confirm jurisdiction, authority, categories and retention before access or deployment. |
| R-04 | High · Public training data mismatches restaurant cases or restrictions prevent commercial use | Data lead | Artifact-level rights and provenance, staged coverage, difficult venue holdouts, supervised label review. |
| R-05 | High · Tenant/camera/report/AI scope leakage | Security | Scoped enforcement and denial tests across data planes, independent media authorization, least privilege. |
| R-06 | High · Edge streams overload decode, inference, disk or network | Edge and operations | CPU-first baselines, target hardware trials, bounded buffering and stream admission, health telemetry, degraded mode. |
| R-07 | High · Power/DB failure destroys confirmed transactions while disconnected | Reliability | Local durable writes plus redundancy design, encrypted backups, replay and measured restores. Clarify operational RPO/RTO. |
| R-08 | High · Incorrect timestamps, calibration drift or overlap duplicate detections | Edge and QA | Clock quality checks, region versions, camera drift review, deterministic merge policy and regression suites. |
| R-09 | High · PSP/POS inconsistency produces duplicate charges or bad bills | Integrations | Signed scoped callbacks, provider deduplication, pending uncertainty and reconciliation drills. |
| R-10 | Medium · Biased workload or inaccurate wait metrics erode trust | Operations and analytics | Use verified complete signals, annotate missingness, fairness review and advisory recommendations. |
| R-11 | High · Assistant output leaks data or presents spurious facts | Security and product | Constrained read tools, evidence lineage, confidence and scope enforcement, adversarial acceptance checks. |
| R-12 | Medium · Model redistribution, optional features or provider costs change commercial viability | Product and procurement | Check exact licenses, integration support, operating costs and release scope before procurement. |
| R-13 | Medium · Node/ML tooling or Git/daemon constraints slow implementation | Engineering | Validate pins and wheels in authorized environments. Resolve repository metadata and CI setup before application baseline. |
| R-14 | Medium · Queue priority repeatedly bypasses larger groups | Product and operations | Monitor eligibility and repeated bypass, public policy and audit, simulate alternatives and escalation. |
| R-15 | High · Cloud shows old state as current or misses urgent events | Reliability and UI | Snapshot/watermark, explicit stale and offline state, outbox alerting, resync and staff-local notifications. |
| R-16 | Critical · PostgreSQL row mapping drops prices, IDs or report values | Database | D02 and S2/S4/S7. Reconcile all projections before business use. |
| R-17 | Critical · Counts, retries or unlocked edits distort stock and receivables | Finance and inventory | D03–D05 and S4–S6. Check conservation with independent writers. |
| R-18 | Critical · Smoke tests or startup change a live installation | QA | S1 rejects all unverified targets before DDL. Authorize live access separately. |
| R-19 | Critical · Archive is listed but cannot be restored, legacy history lost | Recovery lead | S8 and M0–M5. Require encrypted copies and reconciliation proof before cutover. |
| R-20 | High · Fallback secrets, broad projections and embedded contact notes | Security | F1–F6. Confirm rotation scope and redaction, test least privilege. |
| R-21 | High · Conflicting frontend assumptions or unclear asset rights | Design and release | UX-04 and S9. No mock success, unapproved telemetry or unlicensed distribution. |
| R-22 | High · Unknown schema, profile or historical rounding leads to silent conversion | Site and finance | POS-01/09. Quarantine unexplained differences, preserve originals. |
