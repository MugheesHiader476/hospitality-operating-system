# SecureStore POS desktop

Electron, React and TypeScript with a PostgreSQL server. The desktop app runs without an HTTP backend. Electron user data contains logs, exports and archives. It does not isolate the database.

## Local verification on Linux

Use a non-root account with Node 24, npm 11, PostgreSQL 18 server and client tools (`pg_config`, `initdb`, `pg_ctl`, `psql`, `pg_dump`, `pg_restore`), `pdftotext` and a working desktop session for Electron. Use the checked-in npm lock. Review the project and dependency installation scripts first.

```bash
npm ci --ignore-scripts --no-audit --no-fund
node node_modules/electron/install.js
npm run typecheck
npm run test:guard
npm test
npm run test:ui
npm run test:package
```

Run database checks through these commands. Each supervisor creates its own SCRAM-protected PostgreSQL installation under a private random directory in /tmp, disables TCP and checks a marker through a read-only connection before starting the child. It supplies disposable credentials, data directories and a fresh database. Services also get an independent recovery cluster. Both clusters are stopped during normal cleanup. An interrupted supervisor can leave resources behind. Verify identity and ownership before manual intervention. No global test database is needed.

## Operator boundary

Normal launch reads exported environment variables. See [the names in the template](../.env.example). Use an approved secret provider. Production requires a dedicated login other than postgres and a password of at least 16 UTF-8 bytes. Keep customer data, passwords and archives outside the checkout. Use an absolute private data directory and a dedicated PostgreSQL database with a protected public schema. Off-host connections require certificate verification. Use one agreed business timezone across clients.

Never point an evaluation or development build at a shop installation. For an authorized installation, first inventory and rehearse a verified backup on a copy. Review legacy schema compatibility and normalized duplicate keys before applying changes. A pending production migration requires an explicitly authorized maintenance session with POS_MIGRATE=yes and a separate schema owner. Complete setup in controlled conditions and remove that flag and elevated account before ordinary use. Run the application with only the needed table and sequence privileges. Ordinary production startup checks the ledger and skips seeding. No default account password is supplied.

Use the initial administrator setup when required. Cashiers can ring up cash sales and record a balance against a validated customer account. Discounts are role-limited and tax comes from settings. Voiding restores inventory once and preserves the original payment history. It does not refund cash. If a response is lost, retry the same unchanged command with its original operation ID. Reconcile the invoice, ledger and stock before beginning another transaction, especially after a restart.

## Recovery

Keep the archive, its JSON manifest and an independent protected copy of the backup registry. A successful list and SHA-256 comparison does not prove restorability. Staging accepts a registered archive from the configured private backup subfolder. It needs a separately prepared empty PostgreSQL database on the configured server, owned by the recovery role used for the operation, named `recovery_` followed by 24 lowercase hexadecimal characters. Require the database comment `securestore-disposable:<exact database name>` and POS_RECOVERY_DB. Restrict access to the maintenance operator. Staging takes and verifies a safety copy, restores in one transaction, checks the catalog and compares table fingerprints. No automated cutover, in-place replacement or deletion occurs. A failed target needs independent review before reuse. Older archives require an operator-led recovery rehearsal.

Keep exports and backups on encrypted storage with controlled access, key recovery and separately protected off-device copies. Automatic checks run hourly while open. No automatic file deletion is enabled. Retention and disposal require owner review. Packaged verification covers Linux x64 window startup. Signed installers, physical printers, production permissions and actual site recovery require separate validation.
