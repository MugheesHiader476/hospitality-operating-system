# Phase 7.5 task register

| ID | Work | State |
|---|---|---|
| WEB-01 | Worktree isolation, phase history, ownership, prototype evaluation | Completed and verified from repository evidence. |
| WEB-02 | Next.js browser shell and shared Embra renderer | Implemented, production build and browser workflow verified. |
| WEB-03 | Cookie session transport, permissions, branch changes, CSRF, expiry, revocation | Implemented, guarded gateway/browser checks passed. |
| WEB-04 | Retail interactions and document exports | Browser checkout and downloads verified, desktop management regression passed. |
| WEB-05 | Restaurant orders, waiter, kitchen, ingredients, billing and cleaning | Browser main lifecycle, ingredient receipt and waste, transfer, two-item order, split bills and partial settlement verified. Backend verifies cancellation and stock invariants; further browser variants remain open. Ingredient stock receipt and waste browser workflow passed after fixing a missing fixed movement type. |
| WEB-06 | Digital twin editing, geometry, floors, zones, combinations and monitoring | Browser floor/zone/table configuration, adjacency, approved combinations, availability allocation, validation and publication verified. |
| WEB-07 | Reservations, waitlist and booking channel | Browser search, booking, branch-local modification, cancellation, waitlist entry/departure and private guest reference lifecycle verified. Full reservation concurrency suite passed. Public anonymous channel, guest self-modification and retention-management UI remain open. |
| WEB-08 | Real-time invalidation and recovery | Verified HTTP/SSE ready, scoped invalidation, network interruption, backend restart (including temporary 503), branch switch and reload. |
| WEB-09 | Desktop regression and packaging | Existing guarded desktop and package commands passed. Physical hardware and production packaging remain open. |
| WEB-10 | Visual, accessibility and performance | 78 actual dark/light browser screenshots and 78 automated axe assessments, zero reported violations. Manual assistive technology, real POS/kitchen hardware and large browser workload certification remain pending. |
| WEB-11 | Security and durability | Runtime audits, gateway checks, backend tenant/rate-limit/reconciliation/restore suites passed. Historical moderate toolchain advisories remain; installation TLS, retention policy and production recovery require owner approval. |
| WEB-12 | Hybrid edge/cloud, license and AI integration contracts | Architecture preparation documented. No production licensing, inference, camera access or deployment. |
