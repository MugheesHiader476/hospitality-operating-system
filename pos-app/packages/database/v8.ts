import { createHash } from 'node:crypto'
import { withTx, type Db } from './database'
import { fingerprintV4, v4Checksum } from './v4'
import { member, scope, setting, table, v5Checksum, verifyChain } from './v5'
import { v6Checksum } from './v6'
import { v7Checksum, verifyBookingSchema } from './v7'

// Phase 5–7 hardening (18 Dec 2026).
// 1. rest_channel_guard: durable, bounded counters (one row per principal and client, window anchored at its first request) for the booking channel. They survive an API
//    restart and are shared by every API instance using this database. Rows hold counts only, keyed by
//    the principal and a sha256 of the client hint; never an attempted reference, IP address or contact.
// 2. Guest-data retention: a per-branch policy that is disabled by default (nothing is ever eligible until an
//    owner records an approved policy), anonymisation markers, and an append-only erasure log without personal data.
const registry = {
  rest_channel_guard: `principal int NOT NULL, client bytea NOT NULL CHECK(octet_length(client)=32), window_start timestamptz NOT NULL,
    writes int NOT NULL DEFAULT 0 CHECK(writes>=0), failures int NOT NULL DEFAULT 0 CHECK(failures>=0),
    ${member('principal')}, UNIQUE(${scope},principal,client)`,
  rest_guest_retention: `revision int NOT NULL DEFAULT 1 CHECK(revision>0), enabled boolean NOT NULL DEFAULT false,
    reservation_days int CHECK(reservation_days BETWEEN 1 AND 3650), waitlist_days int CHECK(waitlist_days BETWEEN 1 AND 3650),
    approval text NOT NULL DEFAULT '' CHECK(length(approval)<=240),
    CHECK(NOT enabled OR (length(btrim(approval))>=3 AND (reservation_days IS NOT NULL OR waitlist_days IS NOT NULL))),
    updated_by int NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), ${member('updated_by')}, UNIQUE(${scope})`,
  rest_guest_erasures: `kind text NOT NULL CHECK(kind IN ('reservation','waitlist')), entity_id int NOT NULL,
    basis text NOT NULL CHECK(basis IN ('retention','request')), policy_revision int, reason text NOT NULL DEFAULT '' CHECK(length(reason)<=240),
    actor int NOT NULL, at timestamptz NOT NULL DEFAULT now(), CHECK((basis='retention') = (policy_revision IS NOT NULL)),
    ${member('actor')}, UNIQUE(${scope},kind,entity_id)`
}
export const hardeningTables = Object.keys(registry)
const sql = Object.entries(registry).map(([name, body]) => table(name, body)).join('\n') + `
CREATE INDEX rest_channel_guard_window ON rest_channel_guard(${scope},window_start);
ALTER TABLE rest_reservations ADD COLUMN anonymised_at timestamptz;
ALTER TABLE rest_waitlist ADD COLUMN anonymised_at timestamptz;
` + hardeningTables.map(name => `
ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON ${name} USING (tenant_id=${setting('tenant')} AND branch_id=${setting('branch')} AND branch_id=(select pos_access()));
`).join('\n')
export const v8Checksum = createHash('sha256').update(sql).digest('hex')
const v8 = (tx: Pick<Db,'get'>) => tx.get('SELECT 1 FROM schema_migrations WHERE version=8')

export async function verifyHardeningSchema(tx: Db) {
  if (!await v8(tx)) return verifyBookingSchema(tx)
  if (await tx.get('SELECT 1 FROM schema_migrations WHERE version>8')) throw Error('Newer schema requires a newer verifier')
  await verifyChain(tx, {4:v4Checksum, 5:v5Checksum, 6:v6Checksum, 7:v7Checksum, 8:v8Checksum}, 'Hardening')
}
export async function migrateHardening() {
  if (process.env.POS_ENV !== 'test') throw Error('Isolated migration requires reviewed test installation')
  await withTx(async tx => {
    await tx.get('SELECT pg_advisory_xact_lock(146008,1)')
    if (await tx.get('SELECT 1 FROM schema_migrations WHERE version>8')) return
    await verifyHardeningSchema(tx)
    if (await v8(tx)) return
    await tx.run(sql)
    await tx.run('INSERT INTO schema_migrations(version,checksum,schema_hash) VALUES(8,$1,$2)', [v8Checksum, await fingerprintV4(tx)])
  })
}
