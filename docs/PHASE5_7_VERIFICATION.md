# Phases 5–7 final verification and hardening (18 Dec 2026)

Branch `phase7/verification`, created from `e98f1dc` (`phase7/reservations`). Local commits only; nothing was pushed or deployed. No production database, dataset download, model training or camera was touched. **Stopped at the Phase 8A entry gate.**

Status vocabulary: **Verified** (exercised by a passing automated test on this host), **Partially verified**, **Implemented** (built, not exercised at runtime), **Blocked** (cannot run here, cause named), **Not applicable**.

## 1. Baseline recovery
- Read CLAUDE.md, AGENTS.md, EXECUTION_CHECKPOINT, PHASE5/6/7 execution reports, task and check registries, PHASE8A_READINESS and SECURITY_FINDINGS. Worktree at `e98f1dc` was clean.
- Verification branch `phase7/verification`. Commits: `f54167d` docs into git, `3a9c586` evidence paths, `badfeaf` hardening (schema v8), `548f43e` per-credential export budget and decisions, `263634e` first documentation checkpoint, `8acc9f7` review fix (reference operations never spend the write budget; `guest.retention` owner-only), plus the final documentation checkpoint.

## 2. Electron sandbox (§2) — Blocked
Electron 45.7.0 still aborts before opening a window. The cause is `kernel.apparmor_restrict_unprivileged_userns=1` together with a `chrome-sandbox` helper that is not root-owned SUID (`setuid_sandbox_host.cc:172`). The binaries were verified as the unmodified upstream release: the zip sha256 matches the pin in `checksums.json`, and the extracted binaries are byte-identical. Exact hashes and two scoped owner options are in [PHASE8A_READINESS §7a](PHASE8A_READINESS.md#7a-electron-sandbox-exact-restriction-trust-evidence-and-owner-options-18-dec-2026). The sandbox was not disabled, nothing ran as root, and AppArmor was not changed.

## 3. UI suites (§3) — Blocked (exact results)
| Command | Exit | Observed |
|---|---|---|
| `npm run test:restaurant-ui` | 1 | API build, renderer build and isolated cluster OK; Electron FATAL at `setuid_sandbox_host.cc:172` |
| `npm run test:desktop-api` | 1 | same FATAL |
| `npm run test:ui` | 1 | same FATAL |
| `npm run test:package` | 1 | `electron-builder --linux --dir` packaged successfully; the packaged `securestore-pos` aborts with the same FATAL, so the test reports `No window signal` |
| `npm run test:package-api` | 1 | same as `test:package` |

No assertion was weakened and no result was fabricated.

## 4–5. Screen inspection, visual and accessibility review (§4, §5) — Blocked
No Phase 5–7 screenshots, screenshot package, axe results, keyboard, focus or contrast measurements were produced, because no Electron window can be created on this host. A browser rendering of the renderer was deliberately **not** used as a substitute: it would not exercise the preload bridge, CSP or IPC, and it would misrepresent the evidence.

Static substitute (Partially verified, code review only):
- No placeholder handlers, `TODO` controls or `href="#"` in `src/features/restaurant/*`.
- The renderer only keys on `SESSION_EXPIRED`, so the new error classes cannot break UI flows.
- Every restaurant operation the UI invokes is mapped. `test:boundaries` counts 78 restaurant IPC mappings and 153 REST operations.
- Navigation defect fixed: owners and administrators saw **Guest booking** because they held `booking.channel`. They no longer hold it (SF-P7-06).

When the owner applies §7a, `restaurant-ui` writes screens to `hoteldataset/evidence/phase5/screens`.

## 6. Database error classification (SF-P5-01) — Verified
`services/core-api/errors.ts` (ADR-034):
| Class | Response | Retryable |
|---|---|---|
| 23505 unique | 409 `CONFLICT` | no |
| 23P01 booking exclusion | 409 `TABLE_TAKEN` | no |
| 23503 foreign key | 422 `INVALID_REFERENCE` | no |
| other 23*, 22* input | 422 `INVALID_INPUT` | no |
| 40001 serialization, 40P01 deadlock, 55P03 lock | 503 `CONCURRENT_UPDATE`, `Retry-After: 1` | yes |
| 08* connection, 57P01–03 shutdown, 53* resources, 57014 cancel, socket resets, closed pool | 503 `UNAVAILABLE`, `Retry-After: 5` | yes |
| 42501 privilege, 28* DB auth, 3D000, 42* undefined or syntax, 0A, XX, 58 | 500 `CONFIGURATION` | no |
| anything else | 500 `INTERNAL` | no |

Application-level authentication and permission failures stay 401 and 403 (Problems raised before any SQL). Client bodies hold only `code`, `status`, `detail` and `correlation`. Protected logs hold SQLSTATE, constraint and table, keyed by correlation, never `err.detail` or the driver message.

Evidence (`test:restaurant`, hardening section):
- 40 classifier cases.
- Live 42501: a revoked grant gives 500 with no `Retry-After`, and after re-granting, the same command ID applies once.
- Live 57P01: a runtime-role backend terminated while waiting on the branch lock gives 503 with `Retry-After: 5`, and the same-key retry applies exactly once (one receipt).
- `test:api` shows a closed pool still returns 503 on `/v1/ready`.

## 7. Persistent booking security (SF-P7-02/03) — Verified
`rest_channel_guard` (schema v8, ADR-035) holds one row per principal and client (sha256 of the session device), with a window anchored at the first request. It is updated by an atomic upsert in its own transaction, so rejected and rolled-back commands still count. It survives restart and is shared by every API instance on the database. Stale rows are deleted by ordinary traffic.
- Budgets: only record-creating operations (holds, waiting-list joins) spend the write budget, 30 per client and 120 per principal per minute. Reference misses are limited to 10 per client per minute. Lookup, confirm and cancel spend no write budget, so exhausting a shared gateway session can never block an existing booking.
- A matching reference is always honoured. 256-bit entropy makes guessing infeasible, so a third party's misses cannot lock a guest out. Before this fix, ten misses by anyone returned 429 to every guest of the shared channel principal.
- Reference review: 32 random bytes, sha256 stored, unique partial index, plaintext shown once and removed from receipts. Anonymisation revokes it.

Evidence:
- Per-kiosk budgets; valid reference after ten misses returns 200.
- The budget survives an API restart.
- A second independent API process (`tests/api-instance.cjs`) shares the counts.
- 24 concurrent misses across both processes admit exactly 10 as 404.
- 40 concurrent waiting-list joins admit exactly 30.
- With both budgets exhausted, the same session still serves a valid reference (200). This was found in review: the first implementation charged lookups to the write budget and has been corrected.
- An expired window resets; rows older than 10 minutes are deleted.
- Columns are counts only, with no reference digest stored.
- Scenario 47 was updated to the new semantics.

## 8. Guest booking permissions — Verified
ADR-036: `booking.channel` is excluded from owner and Admin grants, and `guest.retention` is owner-only (not assignable to Admin or custom roles). Owners may delegate it without holding it. A role holding it may hold nothing else, and guest operations also refuse any principal with other grants (defence in depth for older roles). Platform administration has no booking capability (unchanged).

Evidence:
- Owner login lacks `booking.channel`.
- An owner calling a guest operation gets 403.
- A mixed role definition is refused with 403.
- A legacy mixed role inserted directly is refused at runtime.
- The channel principal is refused staff reservations and governance operations.
- A reference used from another tenant's channel returns 404.
- Delegating `guest.retention` to a custom role is refused with 403.

## 9. Guest data governance (SF-P7-04) — Verified (infrastructure); policy Open
ADR-037 and the new owner-only `guest.retention` grant provide:
- `GET/PUT /guest-data/retention`: policy disabled by default, no period assumed, and an approval reference required to enable it.
- Dry-run eligibility counts only.
- `POST /guest-data/retention/apply`: bounded and revision-checked.
- `POST /guest-data/erasures`: individual requests; active bookings refused.

Anonymisation replaces name, phone, email, notes and occasion, and nulls the reference hash. Times, party, tables, sessions, bills, payments and history are preserved. `rest_guest_erasures` and `restaurant.guest_anonymised` events carry ids only. Receipts no longer store guest names.

Evidence: default disabled with zero eligible, approval required, stale revision refused, apply equals the dry run, ledger counts unchanged, reference revoked, erasure log and events PII-free, individual and repeat requests handled, no guest names in receipts, disabling stops apply.

Open owner and legal decisions:
- Retention periods.
- Whether anonymisation should run on a schedule (there is no scheduler).
- Treatment of staff free-text reasons in append-only history and audit logs.
- Lawful basis and notice text.
- A retention UI (API only; not built, because the UI cannot be verified here).
- Anonymisation does not reach existing `pg_dump` files or infrastructure backups. Backup retention and custody are a separate owner decision.
- `rest_guest_erasures.reason` is free text. The log is PII-free by convention (the UI and operators must not enter personal data), not by enforcement.

## 10. Documentation protection — Verified
All 86 documents were copied byte-for-byte into `POS-System-/docs/` (sha256 manifests compared equal), and links were rewritten and checked. CLAUDE.md, AGENTS.md and README moved to `docs/workspace/`. The root and repo `CLAUDE.md` files are thin `@import` pointers.

The originals were removed only after commit `f54167d` and an archive integrity check. They are archived at `hoteldataset/archive/docs-original-20261218.tgz`, with a `.sha256` manifest. Generated screenshots (31 MB) live outside git in `hoteldataset/evidence/`, and the tests write there. A secret scan of the documents found no credentials.

## 11. Earlier-phase issues
- **Dependency audit:** 11 moderate, all in the electron-builder 26.18.0 toolchain (latest stable). npm proposes a breaking downgrade, which was not applied. Runtime (`--omit=dev`) and core-api audits show 0. Accepted (SF-DEP-01).
- **Intermittent PDF export (P3-D2 / P4-02): contributing cause found and mitigated; the original failure remains unconfirmed.**
  - The 24-per-minute export and backup budget was one server-wide counter, charged before authentication. Unauthenticated and denied probes, and other operators, consumed it, so a report export could get a 429 depending on window alignment.
  - Measured before the fix (`POS_PDF_STRESS=40`): 8 × 201 and 32 × 429, so about 16 expensive calls had already been charged to the window.
  - Fix: 24 per minute per credential digest, with a 96 per minute global ceiling.
  - After the fix: 18 × 201 (24 minus the session's own 6) and 22 × 429; 16 within budget gave 16 × 201. Median 162–172 ms, maximum 263–302 ms.
  - Every successful PDF was text-verified, and no other failure mode appeared under load.
  - Limits of this evidence: in the current suite the single PDF is at most about the 16th expensive call, so it cannot reach the old limit; the original Phase 2 failure never recorded its status. This shared-budget flaw is a plausible cause, not a confirmed one, so P3-D2 and P4-02 stay open as *mitigated*. The new opt-in diagnostic records status and timing if the failure recurs.
  - Many distinct or fake credentials can still reach the 96 per minute global ceiling. That is a local denial-of-service limit, and the API is loopback-only.
- **Still not verifiable here:** physical printer, scanner, touchscreen, assistive technology, production migration, encrypted backup custody, owner policy.

## 12. Regression (final, after the last source edit)
Commands run from `pos-app` after source commit `8acc9f7`, each wrapped in `timeout -k 10 400`. Details are in `PHASE5_7_CHECKS.json`.

| Command | Exit | Duration | PASS lines |
|---|---|---|---|
| `npm run typecheck` | 0 | 15s | 0 |
| `npm run api:build` | 0 | 5s | 0 |
| `npm run build` | 0 | 3s | 0 |
| `npm test` | 0 | 16s | 10 |
| `npm run test:tenants` | 0 | 15s | 11 |
| `npm run test:api` | 0 | 20s | 10 |
| `npm run test:evolution` | 0 | 7s | 1 |
| `npm run test:boundaries` | 0 | 6s | 1 |
| `npm run test:restaurant` | 0 | 49s | 11 |
| `npm run test:restaurant` | 0 | 49s | 11 |
| `npm run test:restaurant` | 0 | 46s | 11 |

`test:restaurant` covers concurrent ordering and payments, inventory reconciliation, tenant and branch isolation, permissions, the digital twin, all 50 reservation scenarios (allocation, booking concurrency, holds, waiting lists, public booking security), durable events and WebSocket scoping, the new hardening sections, and an isolated `pg_dump`/`pg_restore` of all 72 relations with row fingerprints. `npm test` covers services and upgrade migrations; `test:evolution` covers schema evolution; `test:api` covers the network contracts, PDF and the closed-pool 503. Last-run metrics: workflow 1791 ms; availability over 80 tables and 30 combinations 5–10 ms per day; booking decision median 4.0 ms, maximum 5.7 ms (synthetic fixture, not field performance).

Not run or not produced: Electron integration, UI workflows, accessibility, visual regression and packaging start-up (all Blocked, see §3).
