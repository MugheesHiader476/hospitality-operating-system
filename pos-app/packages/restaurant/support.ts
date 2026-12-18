import { createHash } from 'node:crypto'
import type { Context } from '../database/context'
import { Problem, denied } from '../contracts/problems'
import { withTx, type Db } from '../database/database'
import { auditService } from '../pos-core/auditService'
import { restaurantRoutes, restaurantWrites, type RestaurantOperation } from '../contracts/restaurant'

export const missing = () => new Problem(404, 'NOT_FOUND', 'Restaurant record not found.')
export const conflict = (message: string) => new Problem(409, 'RESTAURANT_CONFLICT', message)
export const invalid = (message: string) => new Problem(422, 'RESTAURANT_INPUT', message)
export const stockShortage = () => new Problem(409,'INSUFFICIENT_STOCK','Insufficient available ingredients.')
export const money = (minor: number) => minor / 100

export type RestaurantContext = Context & {
  actor: NonNullable<Context['actor']>
  branchId: number
  tenantId: number
}

export function requireGrant(ctx: Context, grant: string) {
  if (!ctx.grants.includes(grant)) throw denied()
}
export function restaurantContext(ctx: Context): RestaurantContext {
  if (!ctx.actor || !ctx.branchId || !ctx.tenantId || ctx.source !== 'api' || !ctx.actor.activeScope?.restaurant)
    throw denied()
  return ctx as RestaurantContext
}

const configTables = {
  rest_menus: ['name','active','starts','ends'],
  rest_categories: ['menu_id','name','active'],
  rest_stations: ['name','active'],
  rest_items: ['category_id','station_id','name','description','serving','dietary','allergens','prep','available','price'],
  rest_modifier_groups: ['item_id','name','min_picks','max_picks'],
  rest_modifier_options: ['group_id','name','price','active','prep','ingredient_id','delta','exclusion'],
  rest_ingredients: ['name','category','unit','purchase_unit','purchase_factor','storage','active','cost','minimum'],
  rest_tables: ['name','capacity','active']
} as const

export async function save(tx: Db, table: keyof typeof configTables, id: number | undefined, values: unknown[]) {
  const columns = configTables[table]
  const args = columns.map((_,i)=>'$'+(i+1))
  const updated = table === 'rest_items' ? ', revision=revision+1' : ''
  const sql = id === undefined
    ? 'INSERT INTO '+table+'('+columns.join(',')+') VALUES('+args.join(',')+') RETURNING id'
    : 'UPDATE '+table+' SET '+columns.map((c,i)=>c+'='+args[i]).join(',')+updated+' WHERE id=$'+(args.length+1)+' RETURNING id'
  const row = await tx.get(sql,id===undefined?values:[...values,id])
  if (!row) throw missing()
  return Number(row.id)
}

export const restaurantEventTypes = [
  'restaurant.settings_updated','restaurant.menu_saved','restaurant.category_saved','restaurant.item_saved',
  'restaurant.modifier_group_saved','restaurant.modifier_saved','restaurant.station_saved','restaurant.ingredient_saved',
  'restaurant.recipe_version_created','restaurant.inventory_received','restaurant.inventory_adjusted','restaurant.inventory_reserved',
  'restaurant.inventory_consumed','restaurant.inventory_released','restaurant.waste_recorded','restaurant.table_saved',
  'restaurant.table_assigned','restaurant.table_vacated','restaurant.table_cleaning','restaurant.table_ready',
  'restaurant.session_opened','restaurant.session_departed','restaurant.session_closed','restaurant.waiter_assigned',
  'restaurant.assistance_logged','restaurant.bill_requested','restaurant.order_created','restaurant.order_item_added',
  'restaurant.order_submitted','restaurant.order_item_cancelled','restaurant.ticket_created','restaurant.kitchen_accepted',
  'restaurant.kitchen_preparing','restaurant.kitchen_ready','restaurant.item_collected','restaurant.item_served',
  'restaurant.delivery_corrected','restaurant.bill_issued','restaurant.bill_split','restaurant.payment_recorded','restaurant.bill_settled',
  'restaurant.floor_saved','restaurant.zone_saved','restaurant.layout_drafted','restaurant.layout_published','restaurant.layout_restored',
  'restaurant.combination_saved','restaurant.adjacency_saved','restaurant.table_unavailable','restaurant.table_returned',
  'restaurant.booking_configured','restaurant.table_blocked','restaurant.reservation_held','restaurant.reservation_confirmed',
  'restaurant.reservation_modified','restaurant.reservation_cancelled','restaurant.reservation_expired','restaurant.reservation_arrived',
  'restaurant.reservation_seated','restaurant.reservation_completed','restaurant.reservation_noshow','restaurant.waitlist_joined',
  'restaurant.waitlist_offered','restaurant.waitlist_accepted','restaurant.waitlist_declined','restaurant.waitlist_ended',
  'restaurant.retention_configured','restaurant.guest_anonymised'
] as const
export type RestaurantEvent = typeof restaurantEventTypes[number]

export async function fact(tx: Db, ctx: RestaurantContext, event: RestaurantEvent, id: number, reason = '', provenance: 'staff'|'guest' = 'staff') {
  const aggregate = event.split('.')[1].split('_')[0]
  const actor = ctx.actor.userId
  await auditService.log(event, aggregate, reason || event, actor, String(id), tx)
  const head = await tx.get('UPDATE branch_streams SET head=head+1 RETURNING head')
  if (!head) throw Error('Restaurant sequence unavailable')
  await tx.run(`INSERT INTO pos_outbox(seq,kind,entity,entity_id,actor,correlation,origin,payload)
    VALUES($1,$2,$3,$4,$5,$6,'api',$7)`,
  [head.head,event,aggregate,String(id),actor,ctx.correlation,JSON.stringify({zone:ctx.zone??'UTC',provenance})])
}

export function restaurantTransaction<T>(op: RestaurantOperation, input: object, ctx: RestaurantContext, action: (tx: Db) => Promise<T>) {
  requireGrant(ctx,restaurantRoutes[op].permission)
  if (!restaurantWrites.includes(op)) return withTx(action,'snapshot')
  const key = ctx.operationId
  if (!key) throw invalid('Command ID required.')
  const digest = createHash('sha256').update(JSON.stringify(input)).digest('hex')
  return withTx(async tx=>{
    // Share the established receipt lock namespace, including reconciliation.
    await tx.get('SELECT pg_advisory_xact_lock(hashtextextended($1,1))',[ctx.branchId+':'+key])
    const prior = await tx.get('SELECT actor,kind,digest,outcome FROM command_receipts WHERE operation_id=$1',[key])
    if (prior) {
      if (prior.actor!==ctx.actor.userId || prior.kind!==op || prior.digest!==digest)
        throw new Problem(409,'KEY_CONFLICT','Operation ID already used with different details.')
      return prior.outcome as T
    }
    // Restaurant commands share a branch writer lock. Other branches and retail proceed independently.
    await tx.get('SELECT pg_advisory_xact_lock(146009,$1)',[ctx.branchId])
    const result = await action(tx)
    const validated = restaurantRoutes[op].output.safeParse({success:true,data:result})
    if (!validated.success) throw Error('Invalid restaurant response')
    // A guest booking reference is shown once and stored only as a hash. A replay returns the hold without it.
    // Receipts outlive guest-data retention, so guest names are not kept in them; a replay returns name ''.
    const stored = op === 'REST_GUEST_HOLD' && (result as {reference?:string|null}).reference ? {...result, reference:null} :
      (op === 'REST_GUEST_CONFIRM' || op === 'REST_GUEST_CANCEL') ? {...result, name:''} : result
    await tx.run('INSERT INTO command_receipts(operation_id,actor,kind,digest,outcome) VALUES($1,$2,$3,$4,$5)',
      [key,ctx.actor.userId,op,digest,JSON.stringify(stored)])
    return result
  })
}
