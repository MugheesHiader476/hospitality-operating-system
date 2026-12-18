# SecureStore source audit • 15 December 2026

**Decision for the owner** — Preserve the Electron client. Block business use of this revision as a migration target until the isolated PostgreSQL and recovery gates pass. A successful sign-in or window says very little about the first sale.

## Evidence boundary

[GitHub main](https://github.com/MugheesHiader476/POS-System-/commit/b6e1db5d7d2e5bc4b895c86ba6648f7e0e7514b9), local `POS-System-/` HEAD and local origin/main all resolved to `b6e1db5d7d2e5bc4b895c86ba6648f7e0e7514b9`. Clean working tree, zero ignored files reported. The parent workspace holds the hospitality specifications and this package outside the nested Git repository. Nothing here establishes what any shop runs.

Inspected Git tree, history, file types, source, imports, entry points, SQL and consumers, permission checks, renderer calls, tests, config, packaging and dependency resolutions. The [file register](REPOSITORY_FILE_INVENTORY.md) covers all 226 tracked paths, including reference code, generated declarations and images. Text files were scanned in full with targeted review of implementations and cross-file flows. Images were inventoried by type and use. Lock inspection concerned resolution and metadata, without installing or auditing vendor source. No CI workflow, deployment manifest, database file, migration ledger or standalone ML workspace in this tree.

- **Source** means directly visible in this snapshot. **Expected** denotes static impact or a potential race requiring reproduction. **Checked** refers to specific non-business checks below. **Unknown** includes installed schema, real data, runtime behavior, field performance and backup recoverability. No end-to-end result was obtained.
- History runs from `0f4df5a` (including .NET and Electron) through `9d0e025` (adapter and service changes, tests, management split and removal of old transaction script), `3be8de8` (proposal cleanup), then `b6e1db5` (README). The last README still describes serverless SQLite, as do `pos-app/README.md` and `PROJECT_DETAILS.md`. The former also links to an absent review. The current executable path uses PostgreSQL. Historical test statements in the C# prelaunch report concern a different program.
- **Checked** using Git enumeration and comparison, Python JSON/YAML parsing, file identification, Node 24.21.0 syntax checks on five CJS scripts, Bash syntax checks on four shell entry points. No launch, build, install, database connection, restore or test suite. The current tests can write to the normal database. See [test redesign](TESTING_STRATEGY.md).

## What actually runs according to source

| Tree | Source chain and dependency evidence | Limits |
| --- | --- | --- |
| Root • 6 files | Both launchers delegate to `pos-app/run.sh`, which checks prebuilt output, clears dev flags and redirects logs. Security guidance and environment example sit beside them. | No automatic environment file loading. No PostgreSQL setup in the sample. |
| pos-app • 59 | npm lock v3 has 564 non-root entries with integrity metadata. Electron 39.8.10, electron-vite 5.0.0, Vite 7.3.5, TS 5.9.3, React 18.3.1, Tailwind 3.4.19, pg 8.23.0, bcryptjs 2.4.3, Winston 3.19.0. Strict renderer and Node configs, CJS main/preload, separate renderer build. Builder targets AppImage/deb and Windows NSIS. | Node engine ≥22.12 and <25. Native better-sqlite3 12.10.0 and types remain declared, no active adapter import found. Postinstall processes app deps. Verify packaging, OS permissions, PostgreSQL server and client tools independently. |
| pos-checkout-screen • 85 | pnpm lock v9, 558 packages and 558 snapshots. Direct specifiers matched. Next 16.2.6, React 19.2.4, TS 5.7.3, Tailwind 4.2.0, Radix and shadcn-style wrappers. App Router page renders one checkout. | No persistent backend. Different React, CSS and lock ecosystem. Build ignores TS errors despite strict tsconfig. Production layout includes analytics. |
| SecureStore.POS • 76 | .NET 8, C# 12, Avalonia 11.0.10, EF Core 8.0.4, SQLite and SQL Server providers, BCrypt.Net, Serilog and QuestPDF reference. `Program.cs` sets logging, error handlers and mutex. `App.cs` opens an informational window. | No operational service composition in that entry path. Two service trees, provider-specific DDL, repositories, unit of work, DTOs, receipts and verification script are references. Deployment or import need unknown. |

Desktop chain, relative to `pos-app/` — `src/main.tsx → App → POSPage → window.api → electron/preload.ts → ipc/handlers.ts → services → database/database.ts → pg.Pool`. `electron/main.ts:27–57` first initializes pool, DDL, seeds and scheduler, then window and handlers. `config.ts` sets umask and optional user-data directory, independent of database selection. One process serializes up to 64 pending IPC invokes. Scheduled work, another installation and separate database clients do not join that queue.

## PostgreSQL result audit

[Unquoted identifiers fold to lowercase](https://www.postgresql.org/docs/18/sql-syntax-lexical.html) and [pg object keys follow returned names](https://node-postgres.com/features/queries). `database.ts:98–122` passes rows through with weak types. SQL references within a query can still resolve consistently. The break is usually at the JS boundary. The following source pairs identify what to test, including controls that already align. Paths below use `electron/services/` unless qualified.

| Surface | Source finding | Expected impact |
| --- | --- | --- |
| Setup, login, sessions | Seeder uses `roleid`, auth uses lowercase count/returned IDs and quoted login fields, session reads lowercase status/role. In contrast `../ipc/handlers.ts:40–47` expects `SettingValue`. | Preserve correct projections. Timeout can silently fall back to 30. |
| Users and settings | `userService.ts` quotes role/user lists and uses `userid` on insert, but changePassword selects PasswordHash and reads `user.PasswordHash`. `settingsService.ts:getAll` reads `SettingKey/SettingValue` from bare columns. | Password comparison can fail. Settings object may have an undefined key and omit policy. |
| Product catalog | `productService.ts:66–178,407–418` quotes public shapes. Create at 207–223 reads `.ProductID` from unquoted RETURNING. Edit at 243–309 reads mixed-case stock and prices. 325–365 tests `IsActive` on raw rows. Low stock uses bare camel aliases. | Opening movement may fail, old values become invalid, deactivation may report already inactive. Verify activation duplicate check, low stock DTO and snapshot linkage. |
| Sale | `saleService.ts:50–133` reads `RoleName`, `SellingPrice`, `StockQuantity`, `PurchasePrice` and settings in mixed case. 158–230 reads account fields and returned `CustomerID/SaleID`. | Price becomes non-finite and can reject checkout **before** the returned-ID fault. Missing cost can silently become zero. Role, prefix and discount defaults can be wrong. |
| Sale reads and void | `getTodaySales/getByInvoice` return wildcards and unquoted aliases, invoice loads children via `sale.SaleID`. `getRange` uses bare aliases. `voidSale` reads `IsVoided`, `item.ProductID/Quantity` and `prod.StockQuantity`. | Missing detail or repeated transition. Missing product lookup can skip reversal while the sale header changes. Validate ledger after each void. |
| Stock, debt | `stockService.ts:19–58` uses raw stock arithmetic, snapshot aliases and wildcard history. `debtService.ts:11–67` reads `sale.SaleID` alongside correct lowercase `due`. Summary aliases like `customerId` are bare. | Adjustment can become invalid, repayment can lack sale link and UI can lose customer/amount keys. |
| Reports | `reportService.ts:290–469` mixes lowercase count/collected with `netSales` and camel aliases. 471–936 builds workbook by exact keys. 937 onward uses mixed-case settings and summaries, ignores success flags on subreports. | UI, XML workbook and PDF can disagree or show blanks/zero. Assert cell values, business dates, aggregate types and missing-section errors. |
| Audit and backups | `auditService.getLogs` and `backupService.getProductBackups` return wildcards. Backup path setting, history and checksum lookup use explicit aliases. Product file registration expects `product.productId` from bare aliases. | Audit/history clients need defined DTOs. Product reference may be null despite a file. Preserve correctly quoted history. |

## Dialect and upgrade assessment

`database.ts:62–96` rewrites three literal boolean comparisons, simple local dates, IFNULL, GROUP_CONCAT, datetime, LIKE, INSERT OR IGNORE and every question mark. Reports still use SQLite forms including 19 question-mark parameters across date queries, two two-argument concatenations and local date/boolean expressions. Their repeated date-range arrays match the repeated placeholders inspected. No basis to mark every translation broken. Current concatenation includes a separator but has no stable item order. Session timezone comes from the host. UTC parser truncates fractional seconds and treats naive timestamps as UTC. Check midnight, DST, DATE and bigint count handling.

By inspection a literal `'?'` becomes `'$1'`, mixed numbered and positional placeholders may collide, a one-argument concatenation lacks a delimiter after rewriting, a trailing statement terminator can precede the appended conflict clause, and date expressions with nested calls do not match. These are transformer limitations, not observed live failures. `scripts/fix-migration.cjs` rewrites source at a fixed developer path. It provides no schema upgrade.

`database/migrations.ts` creates two rounding functions including a generic overload, 13 identity tables and indexes if absent, then inserts defaults separately. The supplied pool argument is unused. Seeder repeats defaults and issues independent role/user/category writes. No ordered upgrade, column repair, drift check, historical SQLite import, whole-run transaction or preflight backup is visible. A pre-existing table can retain an older definition. See [migration strategy](DATABASE_MIGRATION_STRATEGY.md) and [preservation map](DATA_PRESERVATION_PLAN.md).

## Change order

First isolate tests and establish a restorable baseline. Then repair each SQL projection with its consumers and run concurrency and financial regressions before extraction. [Feature evidence](EXISTING_FEATURE_INVENTORY.md), [transaction risks](TECHNICAL_DEBT_REGISTER.md), [defensive review](SECURITY_FINDINGS.md) and [reuse decisions](COMPONENT_REUSE_MATRIX.md) distinguish preservation from certification.

## Isolated checks performed

Executed only the extracted pure `toPgSql` function body under Node after removing its export and TypeScript annotations. No module initialization, network or database access. Across 23 backtick query templates in reportService, seven parameterized templates emitted 1, 4, 2, 4, 4, 2 and 2 placeholders in source order. None retained IFNULL, GROUP_CONCAT, localtime, question marks or the three literal numeric flag equality forms. This checks string output only. It cannot check SQL execution, rows or reporting accuracy.

| Probe input | Observed output | Implication |
| --- | --- | --- |
| `SELECT '?' AS label, ?` | `SELECT '$1' AS label, $2` | Changed literal and bind offset |
| `SELECT $1, ?` | `SELECT $1, $1` | Two intended inputs can collapse |
| `SELECT GROUP_CONCAT(name) FROM items` | `SELECT string_agg(name) FROM items` | Missing delimiter |
| `INSERT OR IGNORE INTO items(id) VALUES (?);` | `INSERT INTO items(id) VALUES ($1); ON CONFLICT DO NOTHING` | Clause after terminator |
| `SELECT date(coalesce(x,y), 'localtime')` | Unchanged | Nested expression skipped |

Set comparison found identical channel names in preload and handlers and identical 46 method names in preload and the optional renderer declaration. Types, permissions and runtime replies were not exercised. Both npm direct dependency maps match the lock root. Integrity fields were counted, without downloading packages.

## Legacy differences that matter

Both C# SQL files define the same 13 table families, but inventory and payment codes can be numeric. `Domain/Enums` includes Manager and PartialRefund, absent from the Electron role and payment-status checks. EF uses provider-specific collation and a filtered unique barcode index. The Electron schema has a nonunique barcode index. Both C# sale services use UTC invoice days and decimal Math.Round calls. The entity service allocates discount per line. Electron uses a host-local day and JS rounding. Compare boundary cases without repricing history. SQLite restore in `Services/BackupService.cs` stages a pending file while the SQL Server path requests replacement. Neither is a PostgreSQL restore drill. Review old accounts and partial refunds explicitly when an installation is confirmed.
