# Preservation before adoption • POS-01, POS-07, OFF-03

**Unresolved** — No authorized deployed schema, data classification, verified recovery copy or shop inventory was supplied. A clean source tree cannot resolve any of these. Treat every existing installation as potentially live. Never discover by launching the app or tests. No conversion or live access in Phase 0.

1. With the owner, identify sites, operators, application build/digest, platform, active database engine/version, topology, clients, backup tools, external payment records, currency, timezone and retention obligations. Ask for an approved, sanitized catalog export before any direct access. Record unknowns. Distinguish PostgreSQL, historical Electron SQLite and any .NET SQLite/SQL Server estate by schema and provenance, never filename alone.
2. Under separate access authorization compare catalog signatures (names, exact types, defaults, generated keys and sequence positions, indexes, constraints, functions, grants, extensions, collation, timezone, schema history) to source. Inventory presence by aggregate counts with site approval. Record only redacted discrepancies and digests outside restricted storage. Do not copy shop rows into development.
3. Establish encrypted consistent source recovery including side files, receipt archives, configuration version and recoverable keys held separately. For embedded DBs use an engine-consistent snapshot including pending writes. For SQL Server use its supported backup path. Rehearse full recovery and checks first. See [recovery procedure](DATABASE_MIGRATION_STRATEGY.md).
4. Map a verified installation to an explicitly authorized legacy retail tenant and branch. Provision a separate empty hospitality scope. Never infer tenancy from names or attach unmapped history to a default restaurant. Keep immutable restricted source records and a versioned source→target ID map. Do not merge accounts based on phone alone.

## Reconciliation map

All thirteen unquoted tables from `electron/database/migrations.ts` have integer identity PKs. Names below use source spelling. Validate zero unexplained variance per scope, currency and business day, and per entity where applicable. Quarantine exceptions with a reason, owner and disposition. Never rewrite totals to force agreement.

| Source and relationship | Target or retained artifact | Control |
| --- | --- | --- |
| Roles • unique Admin/Cashier | roles, role_permissions | Explicit least privilege mapping, no inherited owner access |
| Users → Roles • unique lower username | principals, memberships, role_grants | Match counts, status, locks, compatible hash version and login test on synthetic equivalents. Revoke sessions, require reset where incompatible |
| Categories • unique label | categories | Preserve agriculture labels and inactive state inside retail only |
| Products → Categories | products, stock_items, stock_balances | Compare ID, normalized duplicates, barcode, on-hand, reorder threshold, purchase/sale price and active flag |
| Customers • unique nullable account | customer_contacts and accounts | Match nullable links, balances, loyalty and deactivation. Restrict historic family fields. Preserve original snapshots separately |
| Sales → Users, optional Customers | sales and legacy bill references | Preserve invoice strings, times, notes under restriction, void/payment flags, subtotal, discounts, tax, net, tender and change. Unique across source series |
| SaleItems → Sales, Products | sale_lines | Match item count, qty, historical name, unit price/cost, line discount and stored total. Do not recalculate from catalog |
| Payments → Sales | payment_records, payment_allocations | Retain method, reference, payment date and notes. Compare by method and allocation. Review payments retained on voided sales |
| InventoryTransactions → Products, Users • loose SaleID | stock_movements | Validate old + delta = new, running sequence and closing stock. Flag missing sale or opening balance |
| AuditLogs → optional Users | audit_entries plus restricted original descriptions | Preserve chronology, actor, action, entity, nullable provenance and device metadata within policy. Verify hashes and counts |
| Settings • global unique key | branch_policy_versions and restricted operational settings | Map defaults separately from actual values. Resolve missing or conflicting currency and tax with owner |
| BackupLogs → optional Users | backup_runs and original manifest | Check path inventory, file size, digest, metadata, recorded statuses and restore evidence separately |
| ProductBackups • loose ProductID, optional creator | product_snapshots and encrypted objects | Match JSON hashes and product links. Inventory null links, missing files and orphan files without deleting them |

Check collected = tender − change against applied payments on comparable nonvoid sales. Reconcile pending balance to original net less applied collections with repayment dates preserved. Compare reports by both sale date and receipt date. Distinguish missing receipt originals from reconstructed copies. Keep a signed report of omissions, unallocated differences and scope approvals. Legacy data can remain readable through restricted compatibility views if conversion cannot be proved. No deletion, mass reclassification, forced account activation or history contraction without explicit approval.

## Phase 1 local rehearsal

The historical fixture was generated from the two SQL literals in b6e1db5d and contains synthetic records only. Before and after upgrade, compare row counts and digests over every original column in each of 13 tables, including IDs, relationships, timestamps, prices, balances, settings, audit and backup history. Exclude only the new auth_version, snapshot_json and manifest_sha256 columns. A deliberately conflicting normalized product name stops migration without edits. Only the disposable fixture was corrected for a successful retry. A separate repeated seed comparison verifies stability after insertion of missing defaults.

The [execution record](PHASE1_EXECUTION.md) covers the separate 16-table archive rehearsal. Preserve external historical product JSON files, recorded backup locations, trusted registry, manifests, credentials under secure custody and legacy archives independently. New product snapshots also commit their serialized content in PostgreSQL. A rolled-back write can leave an unregistered JSON file, which must be quarantined and reconciled by an authorized operator. Do not delete it automatically. A restored database alone cannot prove that external assets survived.

## Phase 3 • operator and tenant boundaries

Keep legacy invoices, keys, category names, movements, settings, audit and issued amounts. Confirm legal entity, outlet, owner and timezone independently for each installation before any future mapping. Compare source and destination IDs, references, row digests, credit by customer, collections, stock and event head by scope. Do not overwrite a source on failure.

- Infrastructure backup includes every tenant and credential store. Restrict it to operators. The rehearsal restored the data and schema in a second disposable cluster with no inherited ACLs or owners. Provision and verify grants separately before any service access.
- API `backup.manage` produces private `branch-export-v1` JSON with products, tenant categories, sales, sale lines, customers, payments, inventory transactions and settings. Treat it as sensitive. The `.db` suffix preserves desktop compatibility. No identities, session secrets, all-business archive or restore route. Checksum verification establishes file integrity only.
- A report is a filtered view. A tenant-wide recovery requires operator restoration in isolation, authorized extraction, dependency closure, session invalidation, financial reconciliation, deletion-ledger replay and approval for reintroduction. No tenant merge or self-service restoration is implemented.
- Retention settings are policy inputs. Keep immutable ledgers, preserve legal holds and deny ordinary deletes. Minimize contact data and restrict private exports. Establish approved retention, verified encryption, independent off-device custody, recovery objectives, key-loss rehearsals and secure expiry before live use.
