# Component reuse decisions

Keys join each [tracked path](REPOSITORY_FILE_INVENTORY.md) to the following decisions. A disposition governs future production use. Deprecation preserves files and history pending owner approval. T and S gates are defined in [testing](TESTING_STRATEGY.md).

| Key | Action | Source status, value and risk | Migration boundary and acceptance |
| --- | --- | --- | --- |
| A | ENHANCE | Guidance and exclusions exist, DB assumptions stale | Preserve historical instructions with version labels, document PG prerequisites and private artifacts. Clean checkout succeeds in isolation S1/S9 |
| B | RETAIN | Linux wrappers and assets support familiar entry, depend on prior build | Keep entry names during moves, review icon rights. Launch from spaced paths S9 |
| C | DEPRECATE | Fixed-path one-shot editing script can overwrite unrelated work | Exclude from migration and release. No invocation from CI S1 |
| D | ENHANCE | Useful sandbox, navigation and private path controls. Boot writes DB | Extract DB administration, preserve window policy, verify packaged isolation S3/S9 |
| E | REFACTOR | Named bridge with weak payload typing and unused declarations | Map legacy calls to validated command schemas, test channel/response parity and deny paths S2/S3 |
| F | REPLACE | Reusable tx pattern buried in regex/number/time compatibility | Native typed repositories and branch clock, compare projections and historical dates S2/S4 |
| G | REPLACE | DDL and seed/config rules document old profile, no upgrade tracking | Version runner plus opt-in provisioning, preserve existing values and reconcile reruns S1/S2 |
| H | ENHANCE | bcrypt, input checks and lockout worth preserving, concurrent state risk | Move into authentication port, serialize admin changes and retain compatible hashes S3 |
| I | REPLACE | Singleton cannot represent concurrent devices | Per-device expiring and revocable sessions. Independent logout, lost-device denial T6 |
| J | ENHANCE | Audit accepts tx, error masking and log rotation exist | Require tx on critical writes, minimize exported logs, rollback and redaction checks S3/S7 |
| K | REPLACE | Dump primitives useful, readiness checks misleading | Separate archive and recovery jobs, snapshot outbox and isolated cutover S8 |
| L | REFACTOR | Cash, credit, sale lines and FIFO valuable, retry and lock gaps | Keep existing receipts, extract settlement and account commands. Race and reversal conservation S4/S6 |
| M | REFACTOR | Integer stock and SKU rules useful, edits can clobber stock | Separate movements and versioned price changes before adding ingredients S5 |
| N | REFACTOR | Metrics and escaped output useful, DB and Electron coupled | Use consistent snapshot, pure report rows, desktop output adapters. Cell-level comparisons S7 |
| O | ENHANCE | Functional entry structure and print/reduced-motion styles, hardwired root | Keep boot and print behavior under tokens, route by grants S7/S9 |
| P | REFACTOR | One large checkout component owns session through printing | Extract behind existing UI and compare real receipt, cart recovery and keyboard flow S7 |
| Q | ENHANCE | Separated screens, inconsistent optional calls and fallbacks | Migrate screen by screen to typed client and shared states, verify no false empty or success T3 |
| R | REPLACE | Smoke scenarios useful, database target unsafe | Preserve workflow assertions in isolated harness, require explicit run of both branches S1–S9 |
| S | DEPRECATE | Demo simulates sales and mismatches request shape | Reference visual hierarchy only. No mock or timeout success in any shipped client T3 |
| T | REFACTOR | Web scaffolding, complex controls or hooks tied to framework, client state and versions | Select by use case, audit rights, adapt to shared tokens and SSR. No unapproved telemetry, hydration or keyboard errors T3/T6 |
| U | DEPRECATE | Placeholder assets, competing globals or duplicate hooks | Retain reference, select one hook source after consumer tests, replace dummy branding. Zero shipped placeholder content T3 |
| V | RETAIN | Dormant .NET shell, config, build and historical evidence | Archive read-only for provenance. Confirm deployment inventory before retirement POS-01 |
| W | RETAIN | EF entities, repositories and DDL reveal other providers' semantics | Compare actual source versions and keys. Resolve every enum, collation, FK and money variance before any import S2 |
| X | RETAIN | DTO and entity contracts describe distinct earlier workflows | Extract comparison cases only. Preserve relevant fields and account behavior in parity fixtures S4/S6 |
| Y | DEPRECATE | Reference service, security, utility and view logic duplicates future TS responsibilities | Preserve source, compare hash compatibility, receipts, reports and recovery. No parallel production writes S3/S7/S8 |
| Z | ENHANCE | Separate builds and npm lock usable, native remnants and packaging drift possible | Freeze current resolution for parity then review dependencies and sign artifacts S9 |
| AA | ENHANCE | Prototype UI primitives exist, little integration evidence | Selectively wrap after license and dependency review, validate contrast, touch, screen reader and desktop rendering T3 |
| New | CREATE | Hospitality, platform, operations and research boundaries absent | Per-module dependencies, migration risks and gates in [gap analysis](ARCHITECTURE_GAP_ANALYSIS.md) and [roadmap](DEVELOPMENT_ROADMAP.md) |
