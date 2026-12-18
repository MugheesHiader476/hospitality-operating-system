# Dependency roadmap • SecureStore revision

Numbers identify delivery gates, not approval. Phase 0 is complete. The owner authorized [P1 stabilization](PHASE1_EXECUTION.md) and [P2 extraction](PHASE2_EXECUTION.md). P2 passed its isolated engineering gates. P3 is conditionally ready and awaits separate authorization. Carry [requirement IDs](FEATURE_REGISTRY.md), migration evidence, open risks, actual [test results](TESTING_STRATEGY.md) and a rollback decision at every gate. No implementation evidence is implied.

## Original §30 crosswalk

| Original ID and work | Revised destination |
| --- | --- |
| 0 foundation | 0 plus existing-source investigation |
| 1 dataset | 8A executed 18 Dec 2026: provisional release `ssds-0.1.0`; review gates open (PHASE8A_EXECUTION.md) |
| 2 AI baselines | 8B |
| 3 application foundation | 1 POS protection, 2 extraction, 3 tenancy and data, 4 design foundations |
| 4 twin | 6 |
| 5 reservations | 7 |
| 6 live vision | 9 |
| 7 journey and service | 5 manual session, 6–7 placements, 10 intelligence |
| 8 kitchen and orders | 5 core lifecycle and settlement, 10 operational integration |
| 9 applications | 4 foundations, owning workflow increments, 11 integration |
| 10 prediction and analytics | 12 |
| 11 commercial readiness | 13 hybrid and commercial, 14 verification |
| 12 site improvement | 15 |

## Dependency and acceptance gates

| Phase / prerequisites | Subphases, affected modules and deliverable | Migration risk and required exit evidence |
| --- | --- | --- |
| 0 • owner planning instruction | 0a inspect tree/history and trace workflows. 0b register findings, schema, architecture and roadmap. 0c check package. | Stale README assumptions. Account for every path and prior ID, validate links and dependency graph. No operational changes |
| 1 • 0 plus explicit stabilization instruction | 1a baseline, installation inventory and isolated harness. 1b recovery proof and version runner. 1c settings, access and native mappings. 1d financial and inventory concurrency. 1e reports, backup and packaging regressions. | Unintended writes or changed historical totals. POS-01–07, all applicable S1–S9 gates below, no unexplained differences |
| 2 • 1 | 2a extract pos-core and ports. 2b introduce core-api, event-contracts and client. 2c route IPC and private REST through identical handlers. | Duplicate rules or delivery. T2/T7/S9 parity and crash replay, one effect per command. No public exposure |
| 3 • 2 | 3a expand tenant keys and policy versions. 3b map approved legacy scope and identity. 3c enforce grants, RLS, device enrollment, audit, event checkpoints and profiles. | Orphans and privilege widening. T2/T6 pooled and worker negative tests, zero unauthorized reads or writes. M0–M4 rehearsal |
| 4 • 2 contracts, 3 for scoped UI | 4a tokens and accessible components. 4b split POSPage and migrate management views. 4c Next and print adapters. | Peer mismatch or slower till. T3/S9 keyboard and receipt parity, contrast and reduced motion, no demo success |
| 5 • 3 and 4 | 5a menus, ingredients and units. 5b manual dine-in and takeaway, concurrent courses and ticket state. 5c stock consumption, billing, splits, reversals and receipt. | Retail double deduction or altered credit. T1–T3/S4–S7 quantity and money conservation. Defer physical placement to 6–7 |
| 6 • 3 and 4, align session IDs with 5 | 6a floors, zones, seats, capacity and regions. 6b layout publication and independent states. 6c shifts, manual readiness and accessible twin. | Broken history or unsafe clearance. T1–T3 retain old layouts, reject unapproved capacity and stale writes. No live camera needed |
| 7 • 5 and 6 | 7a inventory exclusions, solver baseline and holds. 7b queue and alternatives. 7c booking, check-in, session transfer and turnover. | Split claims or overstay. T1/T2/T7 zero overlaps and partial combinations, oracle and latency report, no prediction-based confirmation |
| 8A • 0 plus dedicated scope and rights | 8A.1 discovery and licensing. 8A.2 limited ingest, annotation and review. 8A.3 split, publish internally approved manifest and export. | Leakage or unclear rights. T5/T6 identical release hashes, zero forbidden members or overlapping groups |
| 8B • 8A approved release | 8B.1 benchmark perception and temporal baselines. 8B.2 blind evaluation and calibration. 8B.3 export, parity and registry. | Domain shift and licensing. T4/T5 signed evidence and rollback candidate. Failed capabilities stay research-only |
| 9 • 3, 6, 8B and site permission for real input | 9a isolated media and calibration. 9b inference, health, evidence and overlay. 9c shadow review and manual fallback. | Stale evidence or unauthorized view. T4/T6/T7 clock, outage and grant tests, zero authoritative effects |
| 10 • 5–7, 9 for evidence | 10a waiter assignments and timers. 10b station KDS, delivery, notifications, escalation and external POS adapter. 10c review and attribution. | Double fulfillment or unfair inference. T2–T4/T8 validated quantities, correction history and acknowledged alerts. No punitive automation |
| 11 • 4–7, 9–10 for full scope | 11a customer and mobile journeys. 11b management, owner, live center and administration. 11c cross-device accessibility and lifecycle E2E. | Inconsistent views or exposed records. T3/T6/T7 no premature success, missed denial or inaccessible critical path |
| 12 • 7, 10, 11 and approved data | 12a metric reconciliation. 12b wait, table, kitchen and demand backtests. 12c scoped manager tools. | Biased labels and unsupported answers. T2/T5/T6 verified totals, temporal holdouts, compare with baseline, abstain for insufficient evidence |
| 13 • 2–3 foundations, integrated features 5–12 | 13a LAN packaging, queue and fenced recovery. 13b cloud relay, analytics and entitlements. 13c approved providers, deposits and optional workflows. | Split authority and replay. T2/T6/T7 partition, key rotation, outage and restore with zero duplicate effects. Optional modules separately gated |
| 14 • 13 and release candidates | 14a security/privacy review and dependency provenance. 14b load, power, backup and rollback drills. 14c sign readiness report. | Unmeasured capacity. T1–T7 rerun, documented percentile and recovery evidence, no unresolved critical defects, gate unproven claims |
| 15 • 14 plus explicit pilot, site and data authorization | 15a training and supervised shadow shifts. 15b controlled branch rollout with rollback. 15c field acceptance, difficult cases and monitored releases. | Operational harm or privacy breach. T8 genuine labeled shifts, staff sign-off, incident review and independent revalidation before expansion |

Independent lanes after authorization — P8A can overlap POS work. P8B needs approved data, not a deployed twin. P4 token work can overlap tenancy. P5 and P6 share a session contract but can progress independently. P7 does not wait for cameras. P10 manual service can precede vision. P12 metric instrumentation and P13 outage tests start at the owning phases. P14 verifies the integrated release. T8 checks before P15 use approved rehearsals only, with field claims deferred until authorized.

## First implementation instruction to authorize separately

Limit P1 to the current POS and its tests. Start by recording the source and supported installation baseline, removing inherited connection defaults from test paths, proving target rejection and creating an isolated PostgreSQL regression fixture. Reproduce reported issues before repair. Establish synthetic restore and drift checks, then fix row/setting/permission mappings, native SQL and monetary handling, guarded transactions, numbering, command retry, audit and recovery. Preserve current retail behavior under approved policies. End with clean builds, protected smoke tests, reconciled financial reports, rollback proof and a redacted exception report. Any unresolved deployed baseline blocks installation adoption. No live migration, new backend rollout, UI redesign, repository move, datasets, cameras or models in P1.

## Phase 3 handover • 16 December 2026

The owner authorized Phase 3 after Phase 2. The reviewed local checkpoint is `992cb2c`. [Local execution](PHASE3_EXECUTION.md) and [26 subphases](PHASE3_TASKS.json) supersede the previous pending status. P4 is conditionally ready for separately authorized Embra design engineering on the preserved contracts. Carry scope selection, permission-based navigation, checkout keyboard flow, receipts, denied and offline states through any redesign. Keep the builder audit and reporting investigation visible. Site migration, release, P5 operational modules and 8A data work remain separately gated.

## Phase 4 handover

The [execution record](PHASE4_EXECUTION.md) covers the desktop foundation, protected P3 checkpoint, real scoped reads and commands, print behavior and design-only studies. The later Phase 4 instruction preserves Next as a separate prototype. Shared CSS and the isolated web studio demonstrate a reuse boundary. Public application integration belongs to the corresponding authorized phase. Phase 5 is conditionally ready for separately authorized local development. Agree menu versions, inventory consumption, order state and cash reconciliation boundaries before implementing them. No Phase 5 work or deployment is authorized.
