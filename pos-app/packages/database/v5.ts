import { createHash } from 'node:crypto'
import { withTx, type Db } from './database'
import { fingerprintV4, verifyV4, v4Checksum } from './v4'
import { verifyInstalledSchema } from './migrations'

export const scope = 'tenant_id,branch_id'
export const setting = (key: string) => "nullif(current_setting('pos." + key + "',true),'')::integer"
const own = (name: string) => 'FOREIGN KEY(' + scope + ',' + name + ')'
export const ref = (key: string, table: string, column = 'id') => own(key) + ' REFERENCES ' + table + '(' + scope + ',' + column + ')'
export const table = (name: string, body: string) => 'CREATE TABLE ' + name + '(' + `
 tenant_id int NOT NULL DEFAULT ${setting('tenant')},
 branch_id int NOT NULL DEFAULT ${setting('branch')},
 id int GENERATED ALWAYS AS IDENTITY, ${body},
 PRIMARY KEY(${scope},id), FOREIGN KEY(${scope}) REFERENCES branches
 );`
export const member = (key: string) => ref(key, 'branch_members', 'userid')
export const label = "text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100)"
const qty = 'numeric(16,6)'
const minor = 'bigint NOT NULL CHECK'
const registry = {
  rest_settings: `modes text[] NOT NULL CHECK(cardinality(modes)>0 AND modes <@ ARRAY['dine-in','takeaway']),
    hours text NOT NULL, UNIQUE(${scope})`,
  rest_tables: `name ${label}, capacity int NOT NULL CHECK(capacity BETWEEN 1 AND 100),
    active boolean NOT NULL, readiness text NOT NULL DEFAULT 'ready' CHECK(readiness IN ('ready','dirty','cleaning')),
    UNIQUE(${scope},name)`,
  rest_menus: `name ${label}, active boolean NOT NULL, starts time, ends time, UNIQUE(${scope},name),
    CHECK((starts IS NULL)=(ends IS NULL)), CHECK(starts IS NULL OR starts<>ends)`,
  rest_categories: `menu_id int NOT NULL, name ${label}, active boolean NOT NULL, ${ref('menu_id','rest_menus')}, UNIQUE(${scope},menu_id,name)`,
  rest_stations: `name ${label}, active boolean NOT NULL, UNIQUE(${scope},name)`,
  rest_items: `category_id int NOT NULL, station_id int NOT NULL, name ${label},
    description text NOT NULL, serving text NOT NULL, dietary text NOT NULL, allergens text NOT NULL,
    prep text NOT NULL, available boolean NOT NULL, price ${minor}(price BETWEEN 1 AND 999999999999),
    revision int NOT NULL DEFAULT 1 CHECK(revision>0), ${ref('category_id','rest_categories')}, ${ref('station_id','rest_stations')}, UNIQUE(${scope},category_id,name)`,
  rest_modifier_groups: `item_id int NOT NULL, name ${label}, min_picks int NOT NULL CHECK(min_picks BETWEEN 0 AND 20),
    max_picks int NOT NULL CHECK(max_picks BETWEEN greatest(1,min_picks) AND 20), ${ref('item_id','rest_items')}, UNIQUE(${scope},item_id,name)`,
  rest_ingredients: `name ${label}, category text NOT NULL, unit text NOT NULL CHECK(unit IN ('g','ml','each')),
    purchase_unit text NOT NULL, purchase_factor ${qty} NOT NULL CHECK(purchase_factor>0),
    storage text NOT NULL, active boolean NOT NULL, cost ${minor}(cost BETWEEN 0 AND 999999999999),
    minimum ${qty} NOT NULL CHECK(minimum>=0), on_hand ${qty} NOT NULL DEFAULT 0 CHECK(on_hand>=0),
    reserved ${qty} NOT NULL DEFAULT 0 CHECK(reserved>=0 AND reserved<=on_hand), UNIQUE(${scope},name)`,
  rest_modifier_options: `group_id int NOT NULL, name ${label}, price ${minor}(price BETWEEN 0 AND 999999999999),
    active boolean NOT NULL, prep text NOT NULL, ingredient_id int, delta ${qty} NOT NULL DEFAULT 0,
    exclusion text NOT NULL DEFAULT '', CHECK(ingredient_id IS NOT NULL OR delta=0),
    ${ref('group_id','rest_modifier_groups')}, ${ref('ingredient_id','rest_ingredients')}, UNIQUE(${scope},group_id,name)`,
  rest_recipes: `item_id int NOT NULL, version int NOT NULL CHECK(version>0),
    yield_count int NOT NULL CHECK(yield_count BETWEEN 1 AND 10000), created_at timestamptz NOT NULL DEFAULT now(),
    created_by int NOT NULL, ${member('created_by')}, ${ref('item_id','rest_items')}, UNIQUE(${scope},item_id,version)`,
  rest_recipe_lines: `recipe_id int NOT NULL, ingredient_id int NOT NULL, amount ${qty} NOT NULL CHECK(amount>0),
    ${ref('recipe_id','rest_recipes')}, ${ref('ingredient_id','rest_ingredients')}, UNIQUE(${scope},recipe_id,ingredient_id)`,
  rest_sessions: `mode text NOT NULL CHECK(mode IN ('dine-in','takeaway')), guests int NOT NULL CHECK(guests BETWEEN 1 AND 100),
    waiter_id int, opened_by int NOT NULL, opened_at timestamptz NOT NULL DEFAULT now(),
    departed_at timestamptz, closed_at timestamptz, ${member('waiter_id')}, ${member('opened_by')}`,
  rest_assignments: `session_id int NOT NULL, table_id int NOT NULL, actor int NOT NULL, began_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz, ${ref('session_id','rest_sessions')}, ${ref('table_id','rest_tables')}, ${member('actor')}`,
  rest_orders: `session_id int NOT NULL, actor int NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    submitted_at timestamptz, ${ref('session_id','rest_sessions')}, ${member('actor')}`,
  rest_order_lines: `order_id int NOT NULL, item_id int NOT NULL, station_id int NOT NULL, recipe_id int NOT NULL,
    name ${label}, unit_price ${minor}(unit_price BETWEEN 1 AND 999999999999), unit_cost ${minor}(unit_cost BETWEEN 0 AND 999999999999),
    course text NOT NULL, instructions text NOT NULL, prep text NOT NULL, item_revision int NOT NULL CHECK(item_revision>0),
    status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','queued','accepted','preparing','ready','collected','served','cancelled')),
    accepted_at timestamptz, started_at timestamptz, ready_at timestamptz, collected_at timestamptz,
    served_at timestamptz, cancelled_at timestamptz, reason text,
    ${ref('order_id','rest_orders')}, ${ref('item_id','rest_items')}, ${ref('station_id','rest_stations')}, ${ref('recipe_id','rest_recipes')},
    UNIQUE(${scope},order_id,id)`,
  rest_order_modifiers: `line_id int NOT NULL, option_id int NOT NULL, name ${label}, price ${minor}(price>=0),
    prep text NOT NULL, ${ref('line_id','rest_order_lines')}, ${ref('option_id','rest_modifier_options')}, UNIQUE(${scope},line_id,option_id)`,
  rest_requirements: `line_id int NOT NULL, ingredient_id int NOT NULL, amount ${qty} NOT NULL CHECK(amount>0),
    state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','reserved','consumed','released')),
    ${ref('line_id','rest_order_lines')}, ${ref('ingredient_id','rest_ingredients')}, UNIQUE(${scope},line_id,ingredient_id)`,
  rest_movements: `ingredient_id int NOT NULL, line_id int, kind text NOT NULL CHECK(kind IN ('receipt','adjustment','reserve','consume','release','waste','prepared_waste')),
    amount ${qty} NOT NULL CHECK(amount<>0), on_hand ${qty} NOT NULL CHECK(on_hand>=0),
    reserved ${qty} NOT NULL CHECK(reserved>=0 AND reserved<=on_hand), reason text NOT NULL,
    actor int NOT NULL, at timestamptz NOT NULL DEFAULT now(), ${ref('ingredient_id','rest_ingredients')},
    ${ref('line_id','rest_order_lines')}, ${member('actor')}`,
  rest_tickets: `order_id int NOT NULL, station_id int NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    ${ref('order_id','rest_orders')}, ${ref('station_id','rest_stations')}, UNIQUE(${scope},order_id,station_id)`,
  rest_deliveries: `line_id int NOT NULL, kind text NOT NULL CHECK(kind IN ('collected','served','corrected')),
    actor int NOT NULL, reason text NOT NULL, at timestamptz NOT NULL DEFAULT now(),
    ${ref('line_id','rest_order_lines')}, ${member('actor')}`,
  rest_bills: `session_id int NOT NULL, sale_id int NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    ${ref('session_id','rest_sessions')}, ${ref('sale_id','sales','saleid')}, UNIQUE(${scope},sale_id)`,
  rest_bill_lines: `bill_id int NOT NULL, line_id int NOT NULL,
    discount ${minor}(discount>=0), tax ${minor}(tax>=0), total ${minor}(total>=0),
    ${ref('bill_id','rest_bills')}, ${ref('line_id','rest_order_lines')}, UNIQUE(${scope},line_id)`
}
export const restaurantTables = Object.keys(registry)
const sql = Object.entries(registry).map(([name, schema]) => table(name, schema)).join('\n') + `
CREATE UNIQUE INDEX rest_table_one_assignment ON rest_assignments(${scope},table_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX rest_session_one_assignment ON rest_assignments(${scope},session_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX rest_movement_lifecycle ON rest_movements(${scope},line_id,ingredient_id,kind) WHERE line_id IS NOT NULL;
CREATE INDEX rest_sessions_open ON rest_sessions(${scope},id) WHERE closed_at IS NULL;
CREATE INDEX rest_orders_session ON rest_orders(${scope},session_id,id);
CREATE INDEX rest_lines_queue ON rest_order_lines(${scope},station_id,status,id);
CREATE INDEX rest_bills_session ON rest_bills(${scope},session_id,id);
ALTER TABLE saleitems ALTER COLUMN productid DROP NOT NULL,
  ADD COLUMN restaurant_line_id int, ADD ${ref('restaurant_line_id','rest_order_lines')},
  ADD CHECK ((productid IS NULL)<>(restaurant_line_id IS NULL)),
  ADD UNIQUE(${scope},restaurant_line_id);
CREATE FUNCTION pos_restaurant_staff() RETURNS TABLE(id int,name text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT u.userid,u.fullname FROM branch_members m JOIN users u USING(userid)
 JOIN tenant_members t USING(tenant_id,userid)
 WHERE m.tenant_id=${setting('tenant')} AND m.branch_id=pos_access()
 AND m.active AND t.active AND u.status='Active'
 $$;
REVOKE ALL ON FUNCTION pos_restaurant_staff() FROM PUBLIC;
` + restaurantTables.map(name => `
ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON ${name} USING (tenant_id=${setting('tenant')} AND branch_id=${setting('branch')} AND branch_id=(select pos_access()));
`).join('\n')
const checksum = createHash('sha256').update(sql).digest('hex')
const v5 = (tx: Pick<Db,'get'>) => tx.get('SELECT checksum,schema_hash FROM schema_migrations WHERE version=5')
export const v5Checksum = checksum
// Verifies an evolved chain: every evolution checksum matches its code, and only the newest
// migration's recorded fingerprint is compared with the live catalogue.
export async function verifyChain(tx: Pick<Db,'all'>, checksums: Record<number,string>, label: string) {
  const top = Math.max(...Object.keys(checksums).map(Number))
  await verifyInstalledSchema(tx, top)
  const history = await tx.all('SELECT version,checksum,schema_hash FROM schema_migrations ORDER BY version')
  for (const [version, expected] of Object.entries(checksums)) if (history[Number(version)-1].checksum !== expected) throw Error(label + ' schema drift')
  if (history[top-1].schema_hash !== await fingerprintV4(tx)) throw Error(label + ' schema drift')
}
export async function verifyRestaurantSchema(tx: Db) {
  if (!await v5(tx)) return verifyV4(tx)
  await verifyChain(tx, {4:v4Checksum, 5:checksum}, 'Restaurant')
}
export async function migrateRestaurant() {
  if (process.env.POS_ENV !== 'test') throw Error('Isolated migration requires reviewed test installation')
  await withTx(async tx => {
    await tx.get('SELECT pg_advisory_xact_lock(146008,1)')
    // A later evolution owns verification once installed; v5 is then already present.
    if (await tx.get('SELECT 1 FROM schema_migrations WHERE version>5')) return
    await verifyRestaurantSchema(tx)
    if (await v5(tx)) return
    await tx.run(sql)
    await tx.run('INSERT INTO schema_migrations(version,checksum,schema_hash) VALUES(5,$1,$2)', [checksum, await fingerprintV4(tx)])
  })
}
