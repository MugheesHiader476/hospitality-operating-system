import { createHash } from 'node:crypto'
import { withTx, type Db } from './database'
import { fingerprintV4, v4Checksum } from './v4'
import { label, member, ref, scope, setting, table, v5Checksum, verifyChain, verifyRestaurantSchema } from './v5'

// Phase 6 digital restaurant twin. Physical tables stay in rest_tables (Phase 5 identity);
// layouts only place them. Published versions are append-only: the runtime role gets no UPDATE.
const zoneKinds = "'dining','bar','outdoor','private','waiting','service','kitchen','restricted','entrance'"
const registry = {
  rest_floors: `name ${label}, sort int NOT NULL DEFAULT 0 CHECK(sort BETWEEN 0 AND 1000), active boolean NOT NULL, UNIQUE(${scope},name)`,
  rest_zones: `floor_id int NOT NULL, name ${label}, kind text NOT NULL CHECK(kind IN (${zoneKinds})), active boolean NOT NULL,
    ${ref('floor_id','rest_floors')}, UNIQUE(${scope},floor_id,name)`,
  rest_layouts: `floor_id int NOT NULL, revision int NOT NULL DEFAULT 0 CHECK(revision>=0), document jsonb NOT NULL,
    updated_by int NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), ${ref('floor_id','rest_floors')}, ${member('updated_by')},
    UNIQUE(${scope},floor_id)`,
  rest_layout_versions: `layout_id int NOT NULL, floor_id int NOT NULL, version int NOT NULL CHECK(version>0), document jsonb NOT NULL,
    digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'), restored_from int, published_by int NOT NULL,
    published_at timestamptz NOT NULL DEFAULT now(), ${ref('layout_id','rest_layouts')}, ${ref('floor_id','rest_floors')},
    ${member('published_by')}, UNIQUE(${scope},layout_id,version)`,
  rest_layout_tables: `version_id int NOT NULL, table_id int NOT NULL, zone_id int, element text NOT NULL CHECK(length(element) BETWEEN 1 AND 64),
    x numeric(10,2) NOT NULL, y numeric(10,2) NOT NULL, width numeric(10,2) NOT NULL CHECK(width>0), height numeric(10,2) NOT NULL CHECK(height>0),
    rotation numeric(6,2) NOT NULL CHECK(rotation>=0 AND rotation<360), shape text NOT NULL CHECK(shape IN ('rect','round')),
    ${ref('version_id','rest_layout_versions')}, ${ref('table_id','rest_tables')}, ${ref('zone_id','rest_zones')}, UNIQUE(${scope},version_id,table_id)`,
  rest_combinations: `name ${label}, capacity int NOT NULL CHECK(capacity BETWEEN 2 AND 200), active boolean NOT NULL,
    setup_minutes int NOT NULL DEFAULT 0 CHECK(setup_minutes BETWEEN 0 AND 240), notes text NOT NULL DEFAULT '', UNIQUE(${scope},name)`,
  rest_combination_tables: `combination_id int NOT NULL, table_id int NOT NULL, ${ref('combination_id','rest_combinations')},
    ${ref('table_id','rest_tables')}, UNIQUE(${scope},combination_id,table_id)`,
  rest_adjacency: `table_a int NOT NULL, table_b int NOT NULL, CHECK(table_a<table_b), ${ref('table_a','rest_tables')}, ${ref('table_b','rest_tables')},
    UNIQUE(${scope},table_a,table_b)`
}
export const twinTables = Object.keys(registry)
const sql = Object.entries(registry).map(([name, body]) => table(name, body)).join('\n') + `
ALTER TABLE rest_tables
  ADD COLUMN kind text NOT NULL DEFAULT 'square' CHECK(kind IN ('square','rectangle','round','booth','bar','counter','bench')),
  ADD COLUMN accessible boolean NOT NULL DEFAULT false,
  ADD COLUMN zone_id int, ADD ${ref('zone_id','rest_zones')},
  ADD COLUMN notes text NOT NULL DEFAULT '' CHECK(length(notes)<=500);
CREATE INDEX rest_versions_latest ON rest_layout_versions(${scope},floor_id,version DESC);
CREATE INDEX rest_layout_tables_table ON rest_layout_tables(${scope},table_id);
CREATE INDEX rest_combination_members ON rest_combination_tables(${scope},table_id);
` + twinTables.map(name => `
ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON ${name} USING (tenant_id=${setting('tenant')} AND branch_id=${setting('branch')} AND branch_id=(select pos_access()));
`).join('\n')
export const v6Checksum = createHash('sha256').update(sql).digest('hex')
const v6 = (tx: Pick<Db,'get'>) => tx.get('SELECT 1 FROM schema_migrations WHERE version=6')

export async function verifyTwinSchema(tx: Db) {
  if (!await v6(tx)) return verifyRestaurantSchema(tx)
  if (await tx.get('SELECT 1 FROM schema_migrations WHERE version>6')) throw Error('Newer schema requires a newer verifier')
  await verifyChain(tx, {4:v4Checksum, 5:v5Checksum, 6:v6Checksum}, 'Digital twin')
}
export async function migrateTwin() {
  if (process.env.POS_ENV !== 'test') throw Error('Isolated migration requires reviewed test installation')
  await withTx(async tx => {
    await tx.get('SELECT pg_advisory_xact_lock(146008,1)')
    if (await tx.get('SELECT 1 FROM schema_migrations WHERE version>6')) return
    await verifyTwinSchema(tx)
    if (await v6(tx)) return
    await tx.run(sql)
    await tx.run('INSERT INTO schema_migrations(version,checksum,schema_hash) VALUES(6,$1,$2)', [v6Checksum, await fingerprintV4(tx)])
  })
}
