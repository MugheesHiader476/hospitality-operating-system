# SecureStore POS desktop

The Electron main process connects to a separately supervised NestJS service. Only isolated compatibility runs use the embedded adapter. Both transports call the same TypeScript use cases and PostgreSQL transactions. Keep private server archives separate from desktop user data.

## Local verification on Linux

Use a non-root account with Node 24, npm 11, PostgreSQL 18 server and client tools (`pg_config`, `initdb`, `pg_ctl`, `psql`, `pg_dump`, `pg_restore`), `pdftotext` and a working desktop session for Electron. Use the checked-in npm lock. Review the project and dependency installation scripts first.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix services/core-api --ignore-scripts --no-audit --no-fund
node node_modules/electron/install.js
npm run typecheck
npm run test:guard
npm test
npm run test:ui
npm run test:package
npm run test:package-api
npm run test:boundaries
npm run test:api
npm run test:evolution
npm run test:tenants
npm run test:desktop-api
```

Run database checks through these commands. Each supervisor creates its own SCRAM-protected PostgreSQL installation under a private random directory in /tmp, disables TCP and checks a marker through a read-only connection before starting the child. It supplies disposable credentials, data directories and a fresh database. Services also get an independent recovery cluster. Both clusters are stopped during normal cleanup. An interrupted supervisor can leave resources behind. Verify identity and ownership before manual intervention. No global test database is needed.

## Running a disposable development installation

Run `npm run test:evolution`, `npm run test:tenants` and `npm run test:desktop-api` for disposable v4 rehearsals. The multi-tenant suite needs `pdftotext` and a readable font. Only the guarded fixture prepares v4 automatically. Never change a real installation to test mode. For an independently prepared v4 development database, use a private absolute data directory and separate server and desktop environments. Neither process loads an env file. Set `POS_ENV=development` and `POS_MODE=api` in both.

1. In the **server** environment supply the five `POS_PG_*` settings in [the template](../.env.example), `POS_DATA_DIR` and `POS_API_PORT=3210`. For first setup supply a randomly generated 32-byte base64url `POS_BOOTSTRAP_SECRET` through a private secret provider. Run `npm run api:build` then `npm run api:start`. Also supply `POS_CONTROL_USER`, `POS_CONTROL_PASSWORD` and `POS_PREPARED=yes`. Startup requires a valid ledger and separate non-owner runtime and control logins. It refuses an unprepared database. Verify `GET http://127.0.0.1:3210/v1/ready` returns ready and version 1.1.0.
2. In a **separate desktop** environment supply `POS_API_URL=http://127.0.0.1:3210` and the same one-time provisioning value during setup. Use a different private `POS_DATA_DIR`. Remove all database, archive and unattended account credentials. Run `npm run build` then `npm start`. Create the administrator once. Remove the provisioning value from both environments and restart. No persistent session token is needed.
3. Stop clients normally and terminate the service with SIGTERM. Reuse the same database, server directory, desktop profile and URL on restart. Clients never change to direct database access during an outage. Review the original invoice before starting another bill. Keep the local pending-command files until reconciliation completes.
4. `POS_MODE=legacy` is restricted to isolated non-production installations with their own database. The first writer mode is persistent. Do not run an older build or repoint a legacy client at an API database.

See [OpenAPI](services/core-api/openapi.json) and [IPC registry](services/core-api/ipc-registry.json). Regenerate after changes via `npm run api:build && npm run api:spec`. API PDF generation uses DejaVu Sans on Linux or a trusted absolute `POS_REPORT_FONT` path. The server requires its own installed dependencies as well as the root lock. An unpacked Electron build does not include a server installer.

## Operator boundary

Normal launch reads exported environment variables. See [the names in the template](../.env.example). Use an approved secret provider. Production requires a dedicated login other than postgres and a password of at least 16 UTF-8 bytes. Keep customer data, passwords and archives outside the checkout. Use an absolute private data directory and a dedicated PostgreSQL database with a protected public schema. Off-host connections require certificate verification. Use the authorized outlet timezone and confirm site time and receipt behavior before deployment.

Never point an evaluation or development build at a shop installation. For an authorized installation, first inventory and rehearse a verified backup on a copy. Review legacy schema compatibility and normalized duplicate keys before applying changes. The production server requires a separately provisioned and verified v4 database with API writer ownership, a non-owner runtime login, a separate identity and event control login and TLS key and certificate paths. See [the grant template](services/core-api/grants.sql) for a dedicated database. Establish trust for the loopback IP before use. Production migration, recovery and cutover require separate approval. This development procedure is unsuitable for a site upgrade. Ordinary production startup checks the ledger and skips seeding. No default account password is supplied.

Use the initial administrator setup when required. Cashiers can ring up cash sales and record a balance against a validated customer account. Discounts are role-limited and tax comes from settings. Voiding restores inventory once and preserves the original payment history. It does not refund cash. If a response is lost, retry the same unchanged command with its original operation ID. Reconcile the invoice, ledger and stock before beginning another transaction, especially after a restart.

## Recovery

In API mode, `backup.manage` produces a private `branch-export-v1` JSON extract. The legacy `.db` suffix is for client compatibility. It cannot restore an installation. Full snapshots belong to a separate infrastructure operator. Never deliver them to a tenant or restore into a running service. The isolated tenant suite checks all tables on a second empty cluster.

### Separate legacy installation only

Keep the archive, its JSON manifest and an independent protected copy of the backup registry. A successful list and SHA-256 comparison does not prove restorability. Only isolated local maintenance supports staging. It accepts a registered archive from the configured private backup subfolder. It needs a separately prepared empty PostgreSQL database on the configured server, owned by the recovery role used for the operation, named `recovery_` followed by 24 lowercase hexadecimal characters. Require the database comment `securestore-disposable:<exact database name>` and POS_RECOVERY_DB. Restrict access to the maintenance operator. Staging takes and verifies a safety copy, restores in one transaction, checks the catalog and compares table fingerprints. No automated cutover, in-place replacement or deletion occurs. A failed target needs independent review before reuse. Older archives require an operator-led recovery rehearsal.

Keep exports and backups on encrypted storage with controlled access, key recovery and separately protected off-device copies. Automatic checks run hourly while open. No automatic file deletion is enabled. Retention and disposal require owner review. Packaged verification covers Linux x64 window startup. Signed installers, physical printers, production permissions and actual site recovery require separate validation.
