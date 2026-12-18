# Architecture gap and ownership map

The existing POS terminates a retail transaction. Hospitality needs concurrent, independently progressing work linked to one visit. The following CREATE decisions join requirement families in the [registry](FEATURE_REGISTRY.md) to target owners. Phase numbers indicate delivery slices. T suites apply with the detailed gates in the [roadmap](DEVELOPMENT_ROADMAP.md).

| Requirements | Starting point → accountable module | Phase, dependency, risk and exit |
| --- | --- | --- |
| POS, ENG, QA | Local services → database, pos-core, core-api | 1–3. Reconcile records and isolate tests first. IPC/HTTP outcomes match under retries T1/T2/T7 |
| TEN, RBAC, SEC | Two roles → authentication, permissions, tenant control | 3 and 13. Explicit adoption of existing accounts. Deny cross-scope access including background workers T6 |
| UX | Two incompatible visual stacks → design-system, ui-components | 4 and 11. No forced framework upgrade. Keyboard, print and touch parity T3 |
| ORD, INV | Retail stock → hospitality menu, recipe and station modules plus pos-core finance | 5 and 10. Version ingredients independently, reconcile waste, split and partial settlement T1/T2 |
| TWIN, STATE | No physical inventory → layout and table-state services | 6. Version stable IDs before allocation. Occupancy uncertainty cannot clear table T1/T3 |
| RES, ALLOC, QUEUE | No time claims → booking and optimization | 7. Depend on approved layout, single writer and transactional claims. No competing acceptance T2 |
| JRN, SRV | Sale timestamps only → sessions, shifts, tasks, notifications | 5–10. Preserve transfer and timer continuity, enforce source authority T2/T8 |
| DATA, CV, CAM | No vision pipeline → ML workspaces, edge-agent, ai-vision, media-gateway | 8A–9 and 15. Rights, holdouts and calibration before promotion. Stale and cross-camera checks T4/T5/T6 |
| MGR, WAIT, CUST | Desktop and a demo → management-web, staff-pwa, customer-web and kitchen-display | 5–11. Require verified read models, accessible degraded workflows T3/T8 |
| ANA, PRED, AIA | Local retail reports → read projections, forecasting, assistant | 12. Require verified timelines and scoped data. Disclose gaps and beat baselines before showing predictions T5/T6 |
| OFF, TEN, QA | Remote-capable pool only → authority controller, sync, recovery, entitlements | 2–3 foundations, 13–15 release. No dual writers or cross-tenant replay, restore drill T2/T7/T8 |
