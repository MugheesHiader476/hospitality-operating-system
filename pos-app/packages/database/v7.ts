import { createHash } from 'node:crypto'
import { withTx, type Db } from './database'
import { fingerprintV4, v4Checksum } from './v4'
import { member, ref, scope, setting, table, v5Checksum, verifyChain } from './v5'
import { v6Checksum, verifyTwinSchema } from './v6'

// Phase 7 reservations. Physical tables stay in rest_tables; every booking, hold, waitlist offer and
// maintenance block reserves physical tables through rest_claims. The exclusion constraint makes
// overlapping active claims on one table impossible, whatever code path inserts them.
// Intervals are half-open [start, end) and include the turnaround buffer.
const states = "'held','confirmed','arrived','seated','completed','cancelled','expired','no_show'"
const contact = "text NOT NULL DEFAULT '' CHECK(length(contact_phone)<=40)"
const registry = {
  rest_booking_policy: `revision int NOT NULL DEFAULT 1 CHECK(revision>0),
    slot_minutes int NOT NULL DEFAULT 15 CHECK(slot_minutes IN (5,10,15,20,30,60)),
    default_minutes int NOT NULL DEFAULT 90 CHECK(default_minutes BETWEEN 15 AND 480),
    large_party int NOT NULL DEFAULT 7 CHECK(large_party BETWEEN 2 AND 200),
    large_minutes int NOT NULL DEFAULT 120 CHECK(large_minutes BETWEEN 15 AND 600),
    buffer_minutes int NOT NULL DEFAULT 15 CHECK(buffer_minutes BETWEEN 0 AND 120),
    hold_minutes int NOT NULL DEFAULT 10 CHECK(hold_minutes BETWEEN 1 AND 60),
    horizon_days int NOT NULL DEFAULT 60 CHECK(horizon_days BETWEEN 1 AND 365),
    notice_minutes int NOT NULL DEFAULT 0 CHECK(notice_minutes BETWEEN 0 AND 2880),
    late_minutes int NOT NULL DEFAULT 15 CHECK(late_minutes BETWEEN 0 AND 240),
    no_show_minutes int NOT NULL DEFAULT 30 CHECK(no_show_minutes BETWEEN 5 AND 480),
    protect_minutes int NOT NULL DEFAULT 60 CHECK(protect_minutes BETWEEN 0 AND 480),
    offer_minutes int NOT NULL DEFAULT 5 CHECK(offer_minutes BETWEEN 1 AND 60),
    max_party int NOT NULL DEFAULT 20 CHECK(max_party BETWEEN 1 AND 200),
    channel_party int NOT NULL DEFAULT 8 CHECK(channel_party BETWEEN 1 AND 200),
    weights jsonb NOT NULL DEFAULT '{"waste":10,"tables":15,"setup":1,"zone":20,"kind":8,"scarce":5}',
    updated_by int, updated_at timestamptz NOT NULL DEFAULT now(), ${member('updated_by')}, UNIQUE(${scope})`,
  rest_hours: `weekday int NOT NULL CHECK(weekday BETWEEN 0 AND 6), opens time NOT NULL, closes time NOT NULL,
    CHECK(opens<>closes), UNIQUE(${scope},weekday,opens)`,
  rest_calendar: `day date NOT NULL, closed boolean NOT NULL, opens time, closes time, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 240),
    CHECK(closed = (opens IS NULL AND closes IS NULL)), CHECK(opens IS NULL OR opens<>closes), UNIQUE(${scope},day)`,
  rest_reservations: `code text NOT NULL CHECK(code ~ '^R-[0-9A-HJ-NP-Z]{8}$'), token_hash bytea CHECK(octet_length(token_hash)=32),
    state text NOT NULL CHECK(state IN (${states})), version int NOT NULL DEFAULT 1 CHECK(version>0),
    party int NOT NULL CHECK(party BETWEEN 1 AND 200), starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, buffer_minutes int NOT NULL,
    guest_name text NOT NULL CHECK(length(btrim(guest_name)) BETWEEN 1 AND 100), contact_phone ${contact},
    contact_email text NOT NULL DEFAULT '' CHECK(length(contact_email)<=254), notes text NOT NULL DEFAULT '' CHECK(length(notes)<=500),
    occasion text NOT NULL DEFAULT '' CHECK(length(occasion)<=60), accessible boolean NOT NULL DEFAULT false, zone_id int,
    table_kind text, source text NOT NULL CHECK(source IN ('staff','phone','channel','walk_in','waitlist')),
    combination_id int, tables int[] NOT NULL DEFAULT '{}' CHECK(cardinality(tables)<=8), session_id int, hold_expires_at timestamptz, policy_revision int NOT NULL, created_by int NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz, arrived_at timestamptz, seated_at timestamptz,
    completed_at timestamptz, cancelled_at timestamptz, no_show_at timestamptz, reason text NOT NULL DEFAULT '' CHECK(length(reason)<=240),
    CHECK(ends_at>starts_at), CHECK(state<>'held' OR hold_expires_at IS NOT NULL), CHECK(state<>'seated' OR session_id IS NOT NULL),
    ${ref('zone_id','rest_zones')}, ${ref('combination_id','rest_combinations')}, ${ref('session_id','rest_sessions')}, ${member('created_by')},
    UNIQUE(${scope},code)`,
  rest_claims: `table_id int NOT NULL, reservation_id int, kind text NOT NULL CHECK(kind IN ('booking','block')),
    during tstzrange NOT NULL CHECK(NOT isempty(during) AND lower_inc(during) AND NOT upper_inc(during) AND NOT lower_inf(during) AND NOT upper_inf(during)),
    active boolean NOT NULL DEFAULT true, reason text NOT NULL DEFAULT '' CHECK(length(reason)<=240), created_by int NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), CHECK((kind='booking') = (reservation_id IS NOT NULL)),
    ${ref('table_id','rest_tables')}, ${ref('reservation_id','rest_reservations')}, ${member('created_by')},
    EXCLUDE USING gist (tenant_id WITH =, branch_id WITH =, table_id WITH =, during WITH &&) WHERE (active)`,
  rest_reservation_history: `reservation_id int NOT NULL, from_state text, to_state text NOT NULL, actor int NOT NULL, channel boolean NOT NULL,
    at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL DEFAULT '', detail jsonb NOT NULL DEFAULT '{}',
    ${ref('reservation_id','rest_reservations')}, ${member('actor')}`,
  rest_allocation_decisions: `reservation_id int NOT NULL, policy_revision int NOT NULL, mode text NOT NULL CHECK(mode IN ('ranked','manual')),
    chosen jsonb NOT NULL, candidates jsonb NOT NULL, considered int NOT NULL, elapsed_ms numeric(10,3) NOT NULL, truncated boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), ${ref('reservation_id','rest_reservations')}`,
  rest_waitlist: `party int NOT NULL CHECK(party BETWEEN 1 AND 200), guest_name text NOT NULL CHECK(length(btrim(guest_name)) BETWEEN 1 AND 100),
    contact_phone ${contact}, notes text NOT NULL DEFAULT '' CHECK(length(notes)<=500), accessible boolean NOT NULL DEFAULT false, zone_id int,
    state text NOT NULL CHECK(state IN ('waiting','offered','seated','cancelled','left')), joined_at timestamptz NOT NULL DEFAULT now(),
    quote_min int NOT NULL CHECK(quote_min>=0), quote_max int NOT NULL CHECK(quote_max>=quote_min), reservation_id int, offers int NOT NULL DEFAULT 0,
    seated_at timestamptz, ended_at timestamptz, created_by int NOT NULL, source text NOT NULL CHECK(source IN ('staff','channel')),
    ${ref('zone_id','rest_zones')}, ${ref('reservation_id','rest_reservations')}, ${member('created_by')}`,
  rest_waitlist_history: `entry_id int NOT NULL, from_state text, to_state text NOT NULL, actor int NOT NULL, at timestamptz NOT NULL DEFAULT now(),
    reason text NOT NULL DEFAULT '', ${ref('entry_id','rest_waitlist')}, ${member('actor')}`
}
export const bookingTables = Object.keys(registry)
const sql = `CREATE EXTENSION IF NOT EXISTS btree_gist;\n` + Object.entries(registry).map(([name, body]) => table(name, body)).join('\n') + `
CREATE INDEX rest_reservations_day ON rest_reservations(${scope},starts_at);
CREATE INDEX rest_reservations_open ON rest_reservations(${scope},state) WHERE state IN ('held','confirmed','arrived','seated');
CREATE UNIQUE INDEX rest_reservations_token ON rest_reservations(token_hash) WHERE token_hash IS NOT NULL;
CREATE UNIQUE INDEX rest_reservations_session ON rest_reservations(${scope},session_id) WHERE session_id IS NOT NULL;
CREATE INDEX rest_claims_reservation ON rest_claims(${scope},reservation_id);
CREATE INDEX rest_history_reservation ON rest_reservation_history(${scope},reservation_id,id);
CREATE INDEX rest_waitlist_open ON rest_waitlist(${scope},joined_at,id) WHERE state IN ('waiting','offered');
CREATE UNIQUE INDEX rest_waitlist_reservation ON rest_waitlist(${scope},reservation_id) WHERE reservation_id IS NOT NULL;
` + bookingTables.map(name => `
ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON ${name} USING (tenant_id=${setting('tenant')} AND branch_id=${setting('branch')} AND branch_id=(select pos_access()));
`).join('\n')
export const v7Checksum = createHash('sha256').update(sql).digest('hex')
const v7 = (tx: Pick<Db,'get'>) => tx.get('SELECT 1 FROM schema_migrations WHERE version=7')

export async function verifyBookingSchema(tx: Db) {
  if (!await v7(tx)) return verifyTwinSchema(tx)
  if (await tx.get('SELECT 1 FROM schema_migrations WHERE version>7')) throw Error('Newer schema requires a newer verifier')
  await verifyChain(tx, {4:v4Checksum, 5:v5Checksum, 6:v6Checksum, 7:v7Checksum}, 'Reservations')
}
export async function migrateBookings() {
  if (process.env.POS_ENV !== 'test') throw Error('Isolated migration requires reviewed test installation')
  await withTx(async tx => {
    await tx.get('SELECT pg_advisory_xact_lock(146008,1)')
    if (await tx.get('SELECT 1 FROM schema_migrations WHERE version>7')) return
    await verifyBookingSchema(tx)
    if (await v7(tx)) return
    await tx.run(sql)
    await tx.run('INSERT INTO schema_migrations(version,checksum,schema_hash) VALUES(7,$1,$2)', [v7Checksum, await fingerprintV4(tx)])
  })
}
