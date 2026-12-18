# Phase 4 • SecureStore POS desktop transformation

**16 December 2026 · Conditional local handover.** The desktop design, operation, isolation, automated accessibility and Linux startup checks passed. The full tooling audit remains open. Phase 5 has not begun.

[Before and after](../../evidence/phase4/index.html) · [Offline package](../../evidence/phase4-review.zip) · [Interactive studio](../../evidence/phase4/studio/index.html) · [26 tasks](PHASE4_TASKS.json) · [Commands, evidence and checksums](PHASE4_CHECKS.json)

## 1–4. Starting point, risks and design authority

1. The parent workspace contains the planning and evidence records outside version control. The Git worktree is `POS-System-`. It began on `phase3/tenant-isolation` at `992cb2cdd34d0a57fb453fb8e2c9ff5bfac0be75` with 48 modified and seven untracked P3 paths. Reviewed the P3 manifest, source, generated contracts, previous preservation records and actual changes. Matched all 55 paths and hashes. Created local checkpoint `846f71d9eb0e09fde1e8a9e0df789bef865a9309` and branched `phase4/hospitality-ui` from it. The baseline verification chain passed eight commands. Recorded the original UI with capture instrumentation before changing the renderer.
2. Confirmed the prior [P3 gate](PHASE3_EXECUTION.md), 30 tables, RLS on 19, 75 REST operations, 47 IPC mappings and previous 18/19 result. No database migration change. Retained the packaging dependency risk, intermittent PDF investigation, installation ownership mapping, recovery custody and equipment checks.
3. Reviewed the public [Embra listing](https://www.framer.com/marketplace/templates/embra-restaurant/), [live page](https://convivial-daisy-928647.framer.app/), reservation flow and device comparison. The [study](EMBRA_REFERENCE_ANALYSIS.md) records crop, type, grid, navigation, mobile evidence and limits on motion inspection.
4. Reviewed the [free-content terms](https://www.framer.com/legal/community-terms). Used original drawing and implementation with independently licensed assets. No dependency on Framer, extracted media or stock photography.

## 5–11. Delivered design and source

5. [Tokens](DESIGN_TOKEN_REGISTRY.md) use a #121210 canvas, #1c1c19 surfaces, #f7f1e6 foreground, #ff7845 actions and #dbbc8c accents. The light palette adjusts text, surface, focus and status contrast. Future state aliases have no business logic.
6. [Asset choices](ASSET_LICENSE_REGISTRY.md) are Oswald and DM Sans Latin variable files, existing Lucide icons and a custom SVG engraving. The two font packages are pinned at 5.3.1 and axe-core at 4.14.1 for tests. No new runtime service.
7. Dark, light and system appearance are selectable with device-local persistence. Both explicit themes were captured. Print keeps independent white-paper styling.
8. [Controls](COMPONENT_REGISTRY.md) include named fields, password visibility, native modals and drawers, segmented filters, searchable and paged records, live outcomes, metrics and labeled charts. The studio includes supplementary input and feedback examples.
9. The [screen inventory](FRONTEND_SCREEN_INVENTORY.md) includes setup, authentication, account, checkout, customer details, bill and receipt, products, stock, debt, reporting, users, backup and settings. Added scoped overview, organization, property, outlet, role, membership, device, history and audit views over existing operations.
10. [All 25 future interface specifications](FUTURE_HOSPITALITY_UI_SPECIFICATIONS.md) include authority, tasks, data contracts, layout and failure states. Separate offline studies cover floor selection, kitchen lanes, waiter sections, party selection and the component library. No future domain command or production route.
11. [Incremental architecture](FRONTEND_ARCHITECTURE.md) keeps React 18, Tailwind 3 and Electron. Split out design primitives and five feature files. Preserve the checkout coordinator, existing service and compatibility path. Left the React 19 Next sample and older desktop source untouched. Added 22 allowlisted desktop mappings to existing API contracts, giving 69 IPC mappings. REST stays at 75.

## 12–16. Integration and inspection

12. Guarded PostgreSQL fixtures exercised API and compatibility modes. The UI assertions cover initial setup, checkout, repayment, account status, password change, product creation, inventory adjustment, role creation, history, PDF, spreadsheet and backup. One two-unit bill asserted 100 subtotal, 10 discount, 9 tax, 99 total, 100 tendered, 1 change and inventory of 6. The export test checked 100.00 in a separate earlier reporting window, receipt 50.00, markup escaping and the authenticated audit actor. Concurrency checks include last-unit, replay, payment, rollback and outage recovery.
13. A dirty cart required confirmation before a branch switch. Destination products and sales were empty and no receipt persisted. A restricted cashier switched between two independent businesses and returned to the original catalogue. Direct role access was rejected. Revocation cleared the terminal. Separate service tests covered 63 branch route overrides, three concurrent outlets, old-session refusal, sockets, RLS and all 30 tables reconciled after restore.
14. [Accessibility evidence](ACCESSIBILITY_REPORT.md) shows zero reported tagged axe violations across 76 final screen/theme combinations. Corrected accessible name and scrolling issues. Tested F2, dialog focus, Escape and 200% checkout zoom.
15. [Visual findings](VISUAL_REGRESSION_REPORT.md) include the revised rail, sticky review action, disabled stock controls, checkout composition, seven widths and limitations. Review used rendered images from the actual application.
16. [109 captures](../../evidence/phase4/index.html) comprise 14 before, 76 themed, eight size and zoom, and eleven isolated preview images. The [archive](../../evidence/phase4-review.zip) includes the offline studio, notices and observations.

## 17–19. Performance, security and dependencies

17. The [latest run](../../evidence/phase4/after/observations.json) measured 454 ms to setup, 31 ms median for 18 screen changes, 113 ms to receipt, 106 ms to search match, 26 ms to reveal the chart, 309,848 KiB renderer working set and a 3.49% CPU sample. The isolated 1,000-row paged grid took 776 ms including scheduling. The built JS, CSS and fonts total 618,569 bytes. These are local instrumented samples with no field-performance claim.
18. [Boundary review](SECURITY_FINDINGS.md) found no new unresolved critical frontend issue in tested scope. Kept sandbox, isolation, blocked direct renderer connections, bounded sender-checked IPC and server authorization. Preserved operator-only infrastructure recovery and server-side financial authority.
19. Both runtime audit and API audit reported zero. The development audit returned eleven moderate findings in the electron-builder dependency tree, including minimatch. npm proposed a forced breaking change to electron-builder 25.1.0. No forced downgrade. Revalidate the toolchain separately. Three waves of four concurrent tenant PDFs plus desktop report and receipt extraction passed. This does not explain the prior intermittent failure.

## 20–21. Exact verification and outcome

Commands in `POS-System-/pos-app`. The final suite passed **19 of 20**, with one failed audit, zero skipped and zero blocked commands. PASS counts below are emitted groups, which overlap across suites. A dash means no grouped PASS count is available. The harness has no unified per-assertion total. The later independent cross-business extension passed three further commands.

| # | Command | Exit | PASS groups |
| --- | --- | ---: | ---: |
| 1 | `npm run test:guard` | 0 | — |
| 2 | `npm run typecheck` | 0 | — |
| 3 | `npm test` | 0 | 10 |
| 4 | `npm run build` | 0 | — |
| 5 | `npm run api:build` | 0 | — |
| 6 | `npm run api:spec` | 0 | — |
| 7 | `npm run test:boundaries` | 0 | 1 |
| 8 | `npm run test:api` | 0 | 10 |
| 9 | `npm run test:evolution` | 0 | 1 |
| 10 | `npm run test:tenants` | 0 | 11 |
| 11 | `npm run test:ui` | 0 | 2 |
| 12 | `npm run test:desktop-api` | 0 | 6 |
| 13 | `npm run test:package` | 0 | 3 |
| 14 | `npm run test:package-api` | 0 | 1 |
| 15 | `npm audit --omit=dev --fetch-retries=1 --cache /tmp/securestore-npm-cache` | 0 | — |
| 16 | `npm audit --fetch-retries=1 --cache /tmp/securestore-npm-cache` | 1 | — |
| 17 | `npm audit --prefix services/core-api --cache /tmp/securestore-npm-cache --fetch-retries=1` | 0 | — |
| 18 | `git diff --check` | 0 | — |
| 19 | `npm run test:studio` | 0 | 1 |
| 20 | `npm run test:visual` | 0 | 7 |
| 21 | `node tests/isolated.cjs desktop-api` | 0 | 7 |
| 22 | `npm run test:visual` | 0 | 8 |
| 23 | `git diff --check` | 0 | — |

Rows 1–20 correspond to final4. Rows 21–23 are tenantUI and extended4. The expanded check increased 74 combinations to 76. The latest observations supersede the initial timing sample. Package checks concern Linux window startup, including the wrappers, not a full transactional suite inside the installed binary. See [the ledger](PHASE4_CHECKS.json) for baseline, acquisition, iteration exits, errors and final outputs.

### Issues found during execution

| Observation | Disposition |
| --- | --- |
| Guard review timed out initially. Sandbox child process creation refused pg_config and later ImageMagick. | Authorized local reruns passed. No guard bypass. |
| Prop compatibility and JSX errors during extraction | Corrected component signatures and conditional forms. Final typecheck passed. |
| Completed repayment and stock selection prompted discard | Clear saved form state and distinguish search or selection from edits. Verified later navigation and real draft cancellation. |
| Accessibility findings on account name and scrolling regions | Reconciled visible labels and keyboard scrolling. Repeated both themes. |
| Memory measurement called an unavailable WebContents method | Matched renderer PID with Electron app metrics. |
| First studio test stalled. Its bounded rerun reached the deadline. | Closed only the original test process. Removed redundant resize and unnecessary frame waits, bounded test lifetime and verified rendering and keyboard behavior twice. |
| Cancellation assertion was accidentally inserted in a second sale after two posted invoices | Kept the no-sale assertion at the first cancellation and preserved posted count and totals after the later completed sale. |
| Native window added one pixel to the capture | Fixed the measured region. Repeated comparison against the reviewed fingerprints. |

## 22–23. Actual files and local state

The following list is relative to the nested Git root. M means modified tracked content, ?? means new untracked source. No P4 changes were staged or committed. No push. Parent records and the full artifact inventory with hashes are in [PHASE4_CHECKS.json](PHASE4_CHECKS.json).

```text
 M pos-app/electron/ipc/handlers.ts
 M pos-app/electron/preload.ts
 M pos-app/package-lock.json
 M pos-app/package.json
 M pos-app/services/core-api/ipc-registry.json
 M pos-app/shared/types.ts
 M pos-app/src/index.css
 M pos-app/src/main.tsx
 M pos-app/src/pages/POSPage.tsx
 M pos-app/src/pages/management/AccountScreen.tsx
 M pos-app/src/pages/management/BackupScreen.tsx
 M pos-app/src/pages/management/DebtsScreen.tsx
 M pos-app/src/pages/management/ProductsScreen.tsx
 M pos-app/src/pages/management/ReportsScreen.tsx
 M pos-app/src/pages/management/SettingsScreen.tsx
 M pos-app/src/pages/management/StockScreen.tsx
 M pos-app/src/pages/management/UsersScreen.tsx
 M pos-app/src/pages/management/shared.tsx
 M pos-app/src/types/electron.d.ts
 M pos-app/tests/boundaries.cjs
 M pos-app/tests/desktop-api.cjs
 M pos-app/tests/isolated.cjs
 M pos-app/tests/ui-smoke.cjs
 M pos-app/tsconfig.json
?? pos-app/public/licenses/dm-sans.txt
?? pos-app/public/licenses/lucide.txt
?? pos-app/public/licenses/oswald.txt
?? pos-app/showcase/build.mjs
?? pos-app/showcase/main.tsx
?? pos-app/showcase/studio.css
?? pos-app/src/design/foundation.css
?? pos-app/src/design/management.css
?? pos-app/src/design/primitives.tsx
?? pos-app/src/design/shell.css
?? pos-app/src/design/tokens.css
?? pos-app/src/features/Access.tsx
?? pos-app/src/features/Administration.tsx
?? pos-app/src/features/Catalogue.tsx
?? pos-app/src/features/Overview.tsx
?? pos-app/src/features/Shell.tsx
?? pos-app/tests/showcase.cjs
?? pos-app/tests/visual-baseline.json
?? pos-app/tests/visual-verify.cjs
```

Parent workspace files created or updated under the Phase 4 instruction

```text
AGENTS.md
docs/PHASE4_EXECUTION.md
docs/PHASE4_TASKS.json
docs/PHASE4_CHECKS.json
docs/EMBRA_REFERENCE_ANALYSIS.md
docs/EMBRA_DESIGN_SYSTEM.md
docs/DESIGN_TOKEN_REGISTRY.md
docs/COMPONENT_REGISTRY.md
docs/FRONTEND_ARCHITECTURE.md
docs/FRONTEND_SCREEN_INVENTORY.md
docs/FRONTEND_TRANSFORMATION_PLAN.md
docs/FUTURE_HOSPITALITY_UI_SPECIFICATIONS.md
docs/ACCESSIBILITY_REPORT.md
docs/VISUAL_REGRESSION_REPORT.md
docs/ASSET_LICENSE_REGISTRY.md
docs/TESTING_STRATEGY.md
docs/FEATURE_REGISTRY.md
docs/SECURITY_FINDINGS.md
docs/TECHNICAL_DEBT_REGISTER.md
docs/DECISION_LOG.md
docs/DEVELOPMENT_ROADMAP.md
docs/PROJECT_STATUS.md
docs/phase4-review.zip
docs/phase4/   (see artifact manifest)
```

## 24–25. Risks and authorization

The [open risk register](TECHNICAL_DEBT_REGISTER.md) retains the development audit, PDF recurrence, manual assistive technology and touch trials, printer and scanner checks, site mapping, independent recovery, translations and high-volume performance. Production and commercial readiness have not been established.

**Phase 5 is conditionally ready for local engineering after separate authorization.** Preserve the server settlement and inventory rules and agree future menu, recipe and order boundaries first. Work stopped at the Phase 4 gate. No operational hospitality lifecycle, camera access, dataset acquisition, training, deployment or publishing.
