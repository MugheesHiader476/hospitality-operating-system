import { createHash } from 'node:crypto'
import type { Db } from '../database/database'
import type { LayoutDocument, RestaurantInput as Input } from '../contracts/restaurant'
import { conflict, fact, invalid, missing, type RestaurantContext } from './support'
import { futureClaims } from './bookings'

type Element = LayoutDocument['elements'][number]
export type Issue = {element:string|null; code:string; message:string}
type Point = [number, number]

const furniture = new Set(['table','chair','bench'])
const structure = new Set(['wall','partition','kitchen'])
// Regions (zone, service, restricted, waiting, entrance, exit, door, decor) describe areas and may contain furniture.

export function corners(e:Element):Point[] {
  const r = e.rotation * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), hw = e.w / 2, hh = e.h / 2
  return ([[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]] as Point[]).map(([dx,dy]) => [e.x + dx*c - dy*s, e.y + dx*s + dy*c])
}
// Separating-axis test for convex polygons. Touching edges do not count as overlap.
export function overlaps(a:Point[], b:Point[]) {
  for (const poly of [a,b]) for (let i = 0; i < poly.length; i++) {
    const [x1,y1] = poly[i], [x2,y2] = poly[(i+1) % poly.length], nx = y2-y1, ny = x1-x2
    const project = (p:Point[]) => p.map(([x,y]) => x*nx + y*ny)
    const pa = project(a), pb = project(b)
    if (Math.max(...pa) <= Math.min(...pb) + 1e-6 || Math.max(...pb) <= Math.min(...pa) + 1e-6) return false
  }
  return true
}

// Pure validation; database references are supplied so the function is testable on its own.
export function validateLayout(doc:LayoutDocument, refs:{tables:Map<number,{active:boolean}>; zones:Set<number>}):Issue[] {
  const issues:Issue[] = []
  const add = (element:string|null, code:string, message:string) => issues.push({element, code, message})
  const ids = new Set<string>(), placed = new Map<number,string>()
  for (const e of doc.elements) {
    if (ids.has(e.id)) add(e.id, 'DUPLICATE_ID', 'Element identifiers must be unique.')
    ids.add(e.id)
    if (e.type === 'table') {
      if (!e.tableId) add(e.id, 'TABLE_REFERENCE', 'Link every table shape to a registered table.')
      else if (!refs.tables.has(e.tableId)) add(e.id, 'TABLE_REFERENCE', 'The linked table does not exist in this branch.')
      else if (placed.has(e.tableId)) add(e.id, 'TABLE_TWICE', 'A table can appear only once in a layout.')
      else placed.set(e.tableId, e.id)
    } else if (e.tableId) add(e.id, 'TABLE_REFERENCE', 'Only table shapes may reference a table.')
    if (e.zoneId !== undefined && !refs.zones.has(e.zoneId)) add(e.id, 'ZONE_REFERENCE', 'The zone does not belong to this floor.')
    if (e.type === 'zone' && e.zoneId === undefined) add(e.id, 'ZONE_REFERENCE', 'Zone areas must reference a zone.')
    const shape = e.points ?? corners(e)
    if (shape.some(([x,y]) => x < -1e-6 || y < -1e-6 || x > doc.width + 1e-6 || y > doc.height + 1e-6))
      add(e.id, 'OUT_OF_BOUNDS', 'Element extends beyond the floor boundary.')
  }
  const solid = doc.elements.filter(e => (furniture.has(e.type) || structure.has(e.type)) && !e.overlap)
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j]
    if (!furniture.has(a.type) && !furniture.has(b.type)) continue
    // Chairs tuck under their table edge; that contact is expected.
    if ((a.type === 'chair' && b.type === 'table') || (a.type === 'table' && b.type === 'chair')) continue
    if (overlaps(a.points ?? corners(a), b.points ?? corners(b))) add(a.id, 'OVERLAP', `Overlaps ${b.id}. Move it or mark an approved overlap.`)
  }
  return issues
}

async function references(tx:Db, floorId:number) {
  const tables = new Map<number,{active:boolean}>((await tx.all('SELECT id,active FROM rest_tables')).map(t => [t.id, {active:t.active}]))
  const zones = new Set<number>((await tx.all('SELECT id FROM rest_zones WHERE floor_id=$1', [floorId])).map(z => z.id))
  return {tables, zones}
}
const digest = (doc:LayoutDocument) => createHash('sha256').update(JSON.stringify(doc)).digest('hex')

async function publishDocument(tx:Db, ctx:RestaurantContext, floorId:number, doc:LayoutDocument, restoredFrom:number|null) {
  const layout = await tx.get('SELECT id FROM rest_layouts WHERE floor_id=$1', [floorId])
  if (!layout) throw missing()
  const issues = validateLayout(doc, await references(tx, floorId))
  if (issues.length) throw invalid('Layout has ' + issues.length + ' problem(s): ' + issues.slice(0,3).map(i => (i.element ?? 'layout') + ' ' + i.message).join(' '))
  const tableIds = doc.elements.filter(e => e.type === 'table').map(e => e.tableId!)
  // A physical table belongs to one floor: reject placement already published on another floor.
  const elsewhere = await tx.get(`SELECT t.name FROM rest_layout_tables p JOIN rest_tables t ON t.id=p.table_id
    JOIN rest_layout_versions v ON v.id=p.version_id
    WHERE p.table_id=ANY($1::int[]) AND v.floor_id<>$2 AND v.version=(SELECT max(version) FROM rest_layout_versions x WHERE x.floor_id=v.floor_id) LIMIT 1`,
    [tableIds, floorId])
  if (elsewhere) throw conflict(`${elsewhere.name} is placed on another floor's published layout.`)
  // Do not remove a table that is currently hosting a party.
  const busy = await tx.get(`SELECT t.name FROM rest_layout_tables p JOIN rest_tables t ON t.id=p.table_id
    JOIN rest_assignments a ON a.table_id=p.table_id AND a.ended_at IS NULL
    WHERE p.version_id=(SELECT id FROM rest_layout_versions WHERE floor_id=$1 ORDER BY version DESC LIMIT 1) AND NOT p.table_id=ANY($2::int[]) LIMIT 1`,
    [floorId, tableIds])
  if (busy) throw conflict(`${busy.name} has a seated party and cannot be removed from the floor.`)
  const removed = await tx.all(`SELECT p.table_id AS id FROM rest_layout_tables p
    WHERE p.version_id=(SELECT id FROM rest_layout_versions WHERE floor_id=$1 ORDER BY version DESC LIMIT 1) AND NOT p.table_id=ANY($2::int[])`, [floorId, tableIds])
  const booked = removed.length ? await futureClaims(tx, removed.map(r => r.id)) : []
  if (booked.length) throw conflict(`Upcoming reservations use tables this layout removes (${booked.map(r => r.code).join(', ')}). Move them first.`)
  const row = await tx.get(`INSERT INTO rest_layout_versions(layout_id,floor_id,version,document,digest,restored_from,published_by)
    SELECT $1,$2,coalesce(max(version),0)+1,$3,$4,$5,$6 FROM rest_layout_versions WHERE layout_id=$1 RETURNING id,version`,
    [layout.id, floorId, JSON.stringify(doc), digest(doc), restoredFrom, ctx.actor.userId])
  for (const e of doc.elements.filter(e => e.type === 'table'))
    await tx.run(`INSERT INTO rest_layout_tables(version_id,table_id,zone_id,element,x,y,width,height,rotation,shape) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [row!.id, e.tableId, e.zoneId ?? null, e.id, e.x, e.y, e.w, e.h, e.rotation, e.shape])
  return {id:Number(row!.id), version:Number(row!.version)}
}

export const twinWriters = {
  async REST_FLOOR_SAVE(tx:Db, p:Input<'REST_FLOOR_SAVE'>, ctx:RestaurantContext) {
    const row = p.id ? await tx.get('UPDATE rest_floors SET name=$2,active=$3,sort=$4 WHERE id=$1 RETURNING id', [p.id, p.name, p.active, p.sort])
      : await tx.get('INSERT INTO rest_floors(name,active,sort) VALUES($1,$2,$3) RETURNING id', [p.name, p.active, p.sort])
    if (!row) throw missing()
    await fact(tx, ctx, 'restaurant.floor_saved', row.id)
    return {id:row.id}
  },
  async REST_ZONE_SAVE(tx:Db, p:Input<'REST_ZONE_SAVE'>, ctx:RestaurantContext) {
    if (!await tx.get('SELECT 1 FROM rest_floors WHERE id=$1', [p.floorId])) throw missing()
    const row = p.id ? await tx.get('UPDATE rest_zones SET name=$2,active=$3,kind=$4 WHERE id=$1 AND floor_id=$5 RETURNING id', [p.id, p.name, p.active, p.kind, p.floorId])
      : await tx.get('INSERT INTO rest_zones(floor_id,name,active,kind) VALUES($1,$2,$3,$4) RETURNING id', [p.floorId, p.name, p.active, p.kind])
    if (!row) throw missing()
    await fact(tx, ctx, 'restaurant.zone_saved', row.id)
    return {id:row.id}
  },
  // Optimistic concurrency: the caller states the revision it edited; a stale revision is rejected.
  async REST_LAYOUT_DRAFT(tx:Db, p:Input<'REST_LAYOUT_DRAFT'>, ctx:RestaurantContext) {
    if (!await tx.get('SELECT 1 FROM rest_floors WHERE id=$1', [p.id])) throw missing()
    const doc = p.document as LayoutDocument
    const row = p.revision === 0
      ? await tx.get(`INSERT INTO rest_layouts(floor_id,revision,document,updated_by) VALUES($1,1,$2,$3)
          ON CONFLICT(tenant_id,branch_id,floor_id) DO NOTHING RETURNING id,revision`, [p.id, JSON.stringify(doc), ctx.actor.userId])
      : await tx.get(`UPDATE rest_layouts SET revision=revision+1,document=$3,updated_by=$4,updated_at=now()
          WHERE floor_id=$1 AND revision=$2 RETURNING id,revision`, [p.id, p.revision, JSON.stringify(doc), ctx.actor.userId])
    if (!row) throw conflict('Someone else changed this layout. Reload it before saving again.')
    await fact(tx, ctx, 'restaurant.layout_drafted', row.id)
    return {id:row.id, revision:row.revision, issues:validateLayout(doc, await references(tx, p.id))}
  },
  async REST_LAYOUT_PUBLISH(tx:Db, p:Input<'REST_LAYOUT_PUBLISH'>, ctx:RestaurantContext) {
    const draft = await tx.get('SELECT document,revision FROM rest_layouts WHERE floor_id=$1 FOR UPDATE', [p.id])
    if (!draft) throw missing()
    if (draft.revision !== p.revision) throw conflict('The draft changed after you reviewed it. Reload before publishing.')
    const result = await publishDocument(tx, ctx, p.id, draft.document, null)
    await fact(tx, ctx, 'restaurant.layout_published', result.id)
    return result
  },
  // Rollback never rewrites history: the old document becomes a new published version and the draft.
  async REST_LAYOUT_RESTORE(tx:Db, p:Input<'REST_LAYOUT_RESTORE'>, ctx:RestaurantContext) {
    const old = await tx.get('SELECT id,document FROM rest_layout_versions WHERE floor_id=$1 AND version=$2', [p.id, p.version])
    if (!old) throw missing()
    const moved = await tx.get(`UPDATE rest_layouts SET revision=revision+1,document=$3,updated_by=$4,updated_at=now()
      WHERE floor_id=$1 AND revision=$2 RETURNING id`, [p.id, p.revision, JSON.stringify(old.document), ctx.actor.userId])
    if (!moved) throw conflict('Someone else changed this layout. Reload it before restoring.')
    const result = await publishDocument(tx, ctx, p.id, old.document, old.id)
    await fact(tx, ctx, 'restaurant.layout_restored', result.id, p.reason)
    return result
  },
  async REST_COMBINATION_SAVE(tx:Db, p:Input<'REST_COMBINATION_SAVE'>, ctx:RestaurantContext) {
    if (new Set(p.tables).size !== p.tables.length) throw invalid('List each table once.')
    const members = await tx.all('SELECT id,active FROM rest_tables WHERE id=ANY($1::int[])', [p.tables])
    if (members.length !== p.tables.length) throw missing()
    if (p.active && members.some(m => !m.active)) throw invalid('Active combinations need tables that are in service.')
    const row = p.id ? await tx.get('UPDATE rest_combinations SET name=$2,capacity=$3,active=$4,setup_minutes=$5,notes=$6 WHERE id=$1 RETURNING id',
      [p.id, p.name, p.capacity, p.active, p.setupMinutes, p.notes])
      : await tx.get('INSERT INTO rest_combinations(name,capacity,active,setup_minutes,notes) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [p.name, p.capacity, p.active, p.setupMinutes, p.notes])
    if (!row) throw missing()
    await tx.run('DELETE FROM rest_combination_tables WHERE combination_id=$1', [row.id])
    await tx.run('INSERT INTO rest_combination_tables(combination_id,table_id) SELECT $1,unnest($2::int[])', [row.id, p.tables])
    await fact(tx, ctx, 'restaurant.combination_saved', row.id)
    return {id:row.id}
  },
  async REST_ADJACENCY_SAVE(tx:Db, p:Input<'REST_ADJACENCY_SAVE'>, ctx:RestaurantContext) {
    if (p.a === p.b) throw invalid('Choose two different tables.')
    const [a, b] = p.a < p.b ? [p.a, p.b] : [p.b, p.a]
    if ((await tx.all('SELECT 1 FROM rest_tables WHERE id IN ($1,$2)', [a, b])).length !== 2) throw missing()
    if (p.adjacent) await tx.run('INSERT INTO rest_adjacency(table_a,table_b) VALUES($1,$2) ON CONFLICT DO NOTHING', [a, b])
    else await tx.run('DELETE FROM rest_adjacency WHERE table_a=$1 AND table_b=$2', [a, b])
    await fact(tx, ctx, 'restaurant.adjacency_saved', a)
    return {a, b}
  },
  async REST_TABLE_SERVICE(tx:Db, p:Input<'REST_TABLE_SERVICE'>, ctx:RestaurantContext) {
    if (!p.active) {
      const booked = await futureClaims(tx, [p.id])
      if (booked.length) throw conflict(`Upcoming reservations use this table (${booked.map(r => r.code).join(', ')}). Move them or add a maintenance block instead.`)
    }
    const row = await tx.get(`UPDATE rest_tables t SET active=$2 WHERE id=$1 AND active<>$2
      AND ($2 OR NOT EXISTS(SELECT 1 FROM rest_assignments WHERE table_id=t.id AND ended_at IS NULL)) RETURNING id`, [p.id, p.active])
    if (!row) {
      if (!await tx.get('SELECT 1 FROM rest_tables WHERE id=$1', [p.id])) throw missing()
      throw conflict(p.active ? 'The table is already in service.' : 'Vacate the table before taking it out of service.')
    }
    await fact(tx, ctx, p.active ? 'restaurant.table_returned' : 'restaurant.table_unavailable', p.id, p.reason)
    return {id:p.id}
  }
}

export async function saveTableDetails(tx:Db, id:number, p:Input<'REST_TABLE_SAVE'>) {
  if (p.zoneId && !await tx.get('SELECT 1 FROM rest_zones WHERE id=$1', [p.zoneId])) throw missing()
  if (p.kind === undefined && p.accessible === undefined && p.zoneId === undefined && p.notes === undefined) return
  await tx.run(`UPDATE rest_tables SET kind=coalesce($2,kind),accessible=coalesce($3,accessible),
    zone_id=CASE WHEN $4 THEN $5 ELSE zone_id END,notes=coalesce($6,notes) WHERE id=$1`,
    [id, p.kind ?? null, p.accessible ?? null, p.zoneId !== undefined, p.zoneId ?? null, p.notes ?? null])
}

export async function versions(tx:Db, floorId:number) {
  if (!await tx.get('SELECT 1 FROM rest_floors WHERE id=$1', [floorId])) throw missing()
  return tx.all(`SELECT id,version,published_at AS "publishedAt",
    (SELECT version FROM rest_layout_versions o WHERE o.id=v.restored_from) AS "restoredFrom",digest
    FROM rest_layout_versions v WHERE floor_id=$1 ORDER BY version DESC LIMIT 100`, [floorId])
}

// Live state is assembled from authoritative staff-recorded records only. No AI source exists yet.
export async function twinState(tx:Db, ctx:RestaurantContext) {
  const editor = ctx.grants.includes('layout.edit')
  const [{now}] = await tx.all('SELECT now() AS now')
  const tables = await tx.all(`SELECT t.id,t.name,t.capacity,t.kind,t.accessible,t.zone_id AS "zoneId",t.active,t.readiness,
      CASE WHEN a.session_id IS NULL THEN 'vacant' ELSE 'occupied' END AS occupancy,a.session_id AS "sessionId",s.guests,
      s.waiter_id AS "waiterId",s.opened_at AS "openedAt",s.departed_at AS "departedAt",
      jsonb_build_object('draft',coalesce(q.draft,0),'kitchen',coalesce(q.kitchen,0),'ready',coalesce(q.ready,0),'collected',coalesce(q.collected,0),'served',coalesce(q.served,0)) AS items,
      jsonb_build_object('unbilled',coalesce(q.unbilled,0),'pending',coalesce(b.pending,0),'settled',coalesce(b.settled,0)) AS billing,
      greatest(a.began_at,q.changed) AS "lastChange",'staff' AS source,'staff-recorded' AS verification,
      EXISTS(SELECT 1 FROM rest_claims c LEFT JOIN rest_reservations r ON r.id=c.reservation_id WHERE c.table_id=t.id AND c.active AND c.kind='booking'
        AND c.during @> now() AND (r.state<>'held' OR r.hold_expires_at>now())) AS "claimedNow",
      EXISTS(SELECT 1 FROM rest_claims c WHERE c.table_id=t.id AND c.active AND c.kind='block' AND c.during @> now()) AS blocked,
      (SELECT jsonb_build_object('code',r.code,'start',to_char(r.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'party',r.party,'state',r.state)
        FROM rest_claims c JOIN rest_reservations r ON r.id=c.reservation_id WHERE c.table_id=t.id AND c.active AND r.state IN ('held','confirmed','arrived')
          AND (r.state<>'held' OR r.hold_expires_at>now()) AND r.starts_at>now()-interval '2 hours' AND r.starts_at<now()+interval '24 hours'
        ORDER BY r.starts_at LIMIT 1) AS next
    FROM rest_tables t
    LEFT JOIN rest_assignments a ON a.table_id=t.id AND a.ended_at IS NULL
    LEFT JOIN rest_sessions s ON s.id=a.session_id
    LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE l.status='draft') AS draft,
        count(*) FILTER (WHERE l.status IN ('queued','accepted','preparing')) AS kitchen,
        count(*) FILTER (WHERE l.status='ready') AS ready, count(*) FILTER (WHERE l.status='collected') AS collected,
        count(*) FILTER (WHERE l.status='served') AS served,
        count(*) FILTER (WHERE l.status='served' AND NOT EXISTS(SELECT 1 FROM rest_bill_lines bl WHERE bl.line_id=l.id)) AS unbilled,
        max(greatest(l.accepted_at,l.started_at,l.ready_at,l.collected_at,l.served_at,l.cancelled_at,o.submitted_at,o.created_at)) AS changed
      FROM rest_orders o JOIN rest_order_lines l ON l.order_id=o.id WHERE o.session_id=a.session_id) q ON true
    LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE sa.paymentstatus='Pending') AS pending, count(*) FILTER (WHERE sa.paymentstatus='Completed') AS settled
      FROM rest_bills rb JOIN sales sa ON sa.saleid=rb.sale_id WHERE rb.session_id=a.session_id AND NOT sa.isvoided) b ON true
    ORDER BY t.name LIMIT 1000`)
  const layouts = await tx.all(`SELECT f.id AS "floorId",coalesce(l.revision,0) AS revision,${editor ? 'l.document' : 'NULL::jsonb'} AS draft,
      (SELECT jsonb_build_object('id',v.id,'version',v.version,'publishedAt',v.published_at,'digest',v.digest,'document',v.document,
        'restoredFrom',(SELECT o.version FROM rest_layout_versions o WHERE o.id=v.restored_from))
       FROM rest_layout_versions v WHERE v.floor_id=f.id ORDER BY v.version DESC LIMIT 1) AS published
    FROM rest_floors f LEFT JOIN rest_layouts l ON l.floor_id=f.id ORDER BY f.sort,f.name`)
  return {
    asOf:new Date(now).toISOString(),
    floors:await tx.all('SELECT id,name,sort,active FROM rest_floors ORDER BY sort,name LIMIT 100'),
    zones:await tx.all('SELECT id,floor_id AS "floorId",name,kind,active FROM rest_zones ORDER BY name LIMIT 500'),
    tables, layouts:layouts.map(l => ({...l, published:l.published ? {...l.published, publishedAt:new Date(l.published.publishedAt).toISOString()} : null})),
    combinations:await tx.all(`SELECT c.id,c.name,c.capacity,c.active,c.setup_minutes AS "setupMinutes",c.notes,
      coalesce((SELECT array_agg(table_id ORDER BY table_id) FROM rest_combination_tables WHERE combination_id=c.id),'{}') AS tables
      FROM rest_combinations c ORDER BY c.name LIMIT 500`),
    adjacency:await tx.all('SELECT table_a AS a,table_b AS b FROM rest_adjacency ORDER BY 1,2 LIMIT 2000')
  }
}
