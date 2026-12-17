import type { Db } from '../database/database'
import type { RestaurantInput as Input } from '../contracts/restaurant'
import { currentItem } from './catalog'
import { session } from './dining'
import { conflict, fact, invalid, missing, stockShortage, type RestaurantContext } from './support'

const projection = `SELECT l.id,l.order_id AS "orderId",l.item_id AS "itemId",l.station_id AS "stationId",l.name,
  l.unit_price/100.0 AS price,l.status,l.course,l.instructions,l.prep,
  l.accepted_at AS "acceptedAt",l.started_at AS "startedAt",l.ready_at AS "readyAt",l.collected_at AS "collectedAt",l.served_at AS "servedAt",
  EXISTS(SELECT 1 FROM rest_bill_lines WHERE line_id=l.id) AS billed,
  coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.option_id,'name',m.name,'price',m.price/100.0,'prep',m.prep) ORDER BY m.id)
    FROM rest_order_modifiers m WHERE m.line_id=l.id),'[]') AS options FROM rest_order_lines l`

export async function orders(tx:Db,ctx:RestaurantContext,id:number) {
  await session(tx,ctx,id)
  const records=await tx.all(`SELECT id,created_at AS "createdAt",submitted_at AS "submittedAt"
    FROM rest_orders WHERE session_id=$1 ORDER BY id DESC LIMIT 100`,[id])
  const lines=await tx.all(projection+' WHERE l.order_id=ANY($1::int[]) ORDER BY l.id',[records.map(r=>r.id)])
  return records.map(order=>({...order,lines:lines.filter(l=>l.orderId===order.id)}))
}

export async function kitchen(tx:Db) {
  const tickets=await tx.all(`SELECT t.id,t.order_id AS "orderId",t.station_id AS "stationId",s.name AS station,t.created_at AS "createdAt",
    d.id AS "sessionId",d.mode,tbl.name AS "tableName"
    FROM rest_tickets t JOIN rest_stations s ON t.station_id=s.id JOIN rest_orders o ON o.id=t.order_id
    JOIN rest_sessions d ON d.id=o.session_id LEFT JOIN rest_assignments a ON a.session_id=d.id AND a.ended_at IS NULL
    LEFT JOIN rest_tables tbl ON tbl.id=a.table_id
    WHERE d.closed_at IS NULL AND EXISTS(SELECT 1 FROM rest_order_lines l WHERE l.order_id=t.order_id AND l.station_id=t.station_id
      AND l.status IN ('queued','accepted','preparing','ready','collected','cancelled'))
    ORDER BY t.created_at,t.id LIMIT 150`)
  const lines=await tx.all(projection+' WHERE l.order_id=ANY($1::int[]) ORDER BY l.id',[[...new Set(tickets.map(t=>t.orderId))]])
  return tickets.map(t=>({...t,lines:lines.filter(l=>l.orderId===t.orderId&&l.stationId===t.stationId)
    .map(l=>({...l,options:l.options.map((o:{id:number;name:string;prep:string})=>({id:o.id,name:o.name,prep:o.prep}))}))}))
}

type RequestedLine = Input<'REST_ORDER_CREATE'>['lines'][number]
async function addLines(tx:Db,order:number,input:RequestedLine[]) {
  const count=input.reduce((sum,line)=>sum+line.quantity,0)
  if (count+(await tx.get('SELECT count(*) AS units FROM rest_order_lines WHERE order_id=$1',[order]))!.units>100)
    throw invalid('An order can contain up to 100 units.')
  for (const line of input) {
    const item=await currentItem(tx,line.itemId)
    if (item.revision!==line.revision) throw conflict('Menu item changed. Refresh the menu and review your draft.')
    if (new Set(line.options).size!==line.options.length) throw invalid('Select each option only once.')
    const groups=await tx.all('SELECT * FROM rest_modifier_groups WHERE item_id=$1 ORDER BY id',[item.id])
    const options=await tx.all(`SELECT o.* FROM rest_modifier_options o JOIN rest_modifier_groups g ON g.id=o.group_id
      WHERE g.item_id=$1 AND o.active AND o.id=ANY($2::int[]) ORDER BY o.id`,[item.id,line.options])
    if (options.length!==line.options.length) throw invalid('An option is unavailable for this item.')
    const exclusions=options.map(o=>o.exclusion).filter(Boolean)
    if (new Set(exclusions).size!==exclusions.length) throw invalid('Selected options cannot be combined.')
    for (const group of groups) {
      const picks=options.filter(o=>o.group_id===group.id).length
      if (picks<group.min_picks || picks>group.max_picks) throw invalid('Check selections for '+group.name+'.')
    }
    const price=options.reduce((sum,o)=>sum+o.price,item.price)
    if (price>999999999999) throw invalid('Item price exceeds the supported amount.')
    const components=await tx.all(`WITH amounts AS (
      SELECT ingredient_id,ceil(amount/$2*1000000)/1000000 AS amount FROM rest_recipe_lines WHERE recipe_id=$1
      UNION ALL SELECT ingredient_id,delta FROM rest_modifier_options WHERE id=ANY($3::int[]) AND ingredient_id IS NOT NULL
    ) SELECT a.ingredient_id,sum(a.amount) AS amount,round(sum(a.amount)*i.cost) AS cost,i.active
    FROM amounts a JOIN rest_ingredients i ON i.id=a.ingredient_id
    GROUP BY a.ingredient_id,i.cost,i.active ORDER BY a.ingredient_id`,[item.recipe_id,item.yield_count,line.options])
    if (components.some(c=>c.amount<0||(!c.active&&c.amount>0))) throw invalid('Recipe ingredients are unavailable or the modifier removes too much.')
    const cost=components.reduce((sum,c)=>sum+c.cost,0)
    if (cost>999999999999) throw invalid('Recipe cost exceeds the supported amount.')
    const saved=await tx.all(`INSERT INTO rest_order_lines(order_id,item_id,station_id,recipe_id,name,unit_price,unit_cost,course,instructions,prep,item_revision)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11 FROM generate_series(1,$12::int) RETURNING id`,
    [order,item.id,item.station_id,item.recipe_id,item.name,price,cost,line.course,line.instructions,item.prep,item.revision,line.quantity])
    const ids=saved.map(row=>row.id)
    if (options.length) await tx.run(`INSERT INTO rest_order_modifiers(line_id,option_id,name,price,prep)
      SELECT line.id,o.id,o.name,o.price,o.prep FROM unnest($1::int[]) line(id) CROSS JOIN rest_modifier_options o WHERE o.id=ANY($2::int[])`,[ids,line.options])
    for (const comp of components) if (comp.amount>0) await tx.run(`INSERT INTO rest_requirements(line_id,ingredient_id,amount)
      SELECT id,$2,$3 FROM unnest($1::int[]) line(id)`,[ids,comp.ingredient_id,comp.amount])
  }
}

async function lineById(tx:Db,id:number) {
  const line=await tx.get(`SELECT l.*,o.session_id FROM rest_order_lines l JOIN rest_orders o ON o.id=l.order_id WHERE l.id=$1`,[id])
  if (!line) throw missing()
  return line
}
type Transition = 'reserve'|'consume'|'release'|'prepared_waste'
async function ingredients(tx:Db,ctx:RestaurantContext,id:number,kind:Transition,reason='') {
  const previous=kind==='reserve'?'draft':kind==='prepared_waste'?'consumed':'reserved'
  const target={reserve:'reserved',consume:'consumed',release:'released',prepared_waste:'consumed'}[kind]
  const components=await tx.all('SELECT id,ingredient_id,amount FROM rest_requirements WHERE line_id=$1 AND state=$2 ORDER BY ingredient_id',[id,previous])
  for (const item of components) {
    const amount=item.amount
    const onHand=kind==='consume'?-amount:0
    const reserve=kind==='reserve'?amount:kind==='prepared_waste'?0:-amount
    const stock=await tx.get(`UPDATE rest_ingredients SET on_hand=on_hand+$2,reserved=reserved+$3
      WHERE id=$1 AND reserved+$3>=0 AND on_hand+$2>=reserved+$3 AND ($4=false OR active)
      RETURNING on_hand,reserved`,[item.ingredient_id,onHand,reserve,kind==='reserve'])
    if (!stock) throw stockShortage()
    await tx.run('UPDATE rest_requirements SET state=$2 WHERE id=$1',[item.id,target])
    const movement=await tx.get(`INSERT INTO rest_movements(ingredient_id,line_id,kind,amount,on_hand,reserved,reason,actor)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[item.ingredient_id,id,kind,kind==='reserve'||kind==='prepared_waste'?amount:-amount,
        stock.on_hand,stock.reserved,reason,ctx.actor.userId])
    const types={reserve:'restaurant.inventory_reserved',consume:'restaurant.inventory_consumed',
      release:'restaurant.inventory_released',prepared_waste:'restaurant.waste_recorded'} as const
    await fact(tx,ctx,types[kind],movement!.id,reason)
  }
}

export const orderWriters = {
  async REST_ORDER_CREATE(tx:Db,p:Input<'REST_ORDER_CREATE'>,ctx:RestaurantContext) {
    const visit=await session(tx,ctx,p.sessionId,true)
    if (visit.mode==='dine-in' && !await tx.get('SELECT 1 FROM rest_assignments WHERE session_id=$1 AND ended_at IS NULL',[p.sessionId]))
      throw conflict('Seat the party before taking an order.')
    const order=await tx.get('INSERT INTO rest_orders(session_id,actor) VALUES($1,$2) RETURNING id',[p.sessionId,ctx.actor.userId])
    await addLines(tx,order!.id,p.lines)
    await fact(tx,ctx,'restaurant.order_created',order!.id)
    return {id:order!.id}
  },
  async REST_ORDER_ADD(tx:Db,p:Input<'REST_ORDER_ADD'>,ctx:RestaurantContext) {
    const order=await tx.get('SELECT * FROM rest_orders WHERE id=$1',[p.id])
    if (!order) throw missing()
    await session(tx,ctx,order.session_id,true)
    if (order.submitted_at) throw conflict('Create an additional order for an already submitted ticket.')
    await addLines(tx,p.id,p.lines)
    await fact(tx,ctx,'restaurant.order_item_added',p.id)
    return {id:p.id}
  },
  async REST_ORDER_SUBMIT(tx:Db,{id}:Input<'REST_ORDER_SUBMIT'>,ctx:RestaurantContext) {
    const order=await tx.get('SELECT * FROM rest_orders WHERE id=$1',[id])
    if (!order) throw missing()
    await session(tx,ctx,order.session_id,true)
    if (order.submitted_at) throw conflict('Order already submitted.')
    const lines=await tx.all("SELECT * FROM rest_order_lines WHERE order_id=$1 AND status='draft' ORDER BY id",[id])
    if (!lines.length) throw conflict('Add at least one item.')
    const stations=new Set<number>()
    const checked=new Map<number,number>()
    for (const line of lines) {
      if (!checked.has(line.item_id)) checked.set(line.item_id,(await currentItem(tx,line.item_id)).revision)
      if (line.item_revision!==checked.get(line.item_id)) throw conflict('Menu changed since draft entry. Cancel stale items and add them again.')
      await ingredients(tx,ctx,line.id,'reserve')
      stations.add(line.station_id)
    }
    for (const station of stations) {
      const ticket=await tx.get('INSERT INTO rest_tickets(order_id,station_id) VALUES($1,$2) RETURNING id',[id,station])
      await fact(tx,ctx,'restaurant.ticket_created',ticket!.id)
    }
    await tx.run("UPDATE rest_order_lines SET status='queued' WHERE order_id=$1 AND status='draft'",[id])
    await tx.run('UPDATE rest_orders SET submitted_at=now() WHERE id=$1',[id])
    await fact(tx,ctx,'restaurant.order_submitted',id)
    return {id}
  },
  async REST_KITCHEN_STEP(tx:Db,p:Input<'REST_KITCHEN_STEP'>,ctx:RestaurantContext) {
    const line=await lineById(tx,p.id)
    const previous={accepted:'queued',preparing:'accepted',ready:'preparing'}[p.stage]
    if (line.status!==previous) throw conflict('Refresh the ticket. The item is in a different stage.')
    if (p.stage==='preparing') await ingredients(tx,ctx,p.id,'consume')
    const timestamp={accepted:'accepted_at',preparing:'started_at',ready:'ready_at'}[p.stage]
    await tx.run('UPDATE rest_order_lines SET status=$2,'+timestamp+'=now() WHERE id=$1',[p.id,p.stage])
    const types={accepted:'restaurant.kitchen_accepted',preparing:'restaurant.kitchen_preparing',ready:'restaurant.kitchen_ready'} as const
    await fact(tx,ctx,types[p.stage],p.id)
    return {id:p.id}
  },
  async REST_DELIVERY(tx:Db,p:Input<'REST_DELIVERY'>,ctx:RestaurantContext) {
    const line=await lineById(tx,p.id)
    await session(tx,ctx,line.session_id,true)
    if (line.status!==(p.stage==='collected'?'ready':'collected')) throw conflict('Confirm readiness, collection and serving in order.')
    const time=p.stage==='collected'?'collected_at':'served_at'
    await tx.run('UPDATE rest_order_lines SET status=$2,'+time+'=now() WHERE id=$1',[p.id,p.stage])
    await tx.run('INSERT INTO rest_deliveries(line_id,kind,actor,reason) VALUES($1,$2,$3,$4)',[p.id,p.stage,ctx.actor.userId,''])
    await fact(tx,ctx,p.stage==='served'?'restaurant.item_served':'restaurant.item_collected',p.id)
    return {id:p.id}
  },
  async REST_DELIVERY_CORRECT(tx:Db,p:Input<'REST_DELIVERY_CORRECT'>,ctx:RestaurantContext) {
    const line=await lineById(tx,p.id)
    await session(tx,ctx,line.session_id,true)
    if (line.status!=='served'||await tx.get('SELECT 1 FROM rest_bill_lines WHERE line_id=$1',[p.id]))
      throw conflict('Only unbilled serving confirmations can be corrected.')
    await tx.run("UPDATE rest_order_lines SET status='collected',served_at=NULL WHERE id=$1",[p.id])
    await tx.run("INSERT INTO rest_deliveries(line_id,kind,actor,reason) VALUES($1,'corrected',$2,$3)",[p.id,ctx.actor.userId,p.reason])
    await fact(tx,ctx,'restaurant.delivery_corrected',p.id,p.reason)
    return {id:p.id}
  },
  async REST_ITEM_CANCEL(tx:Db,p:Input<'REST_ITEM_CANCEL'>,ctx:RestaurantContext) {
    const line=await lineById(tx,p.id)
    await session(tx,ctx,line.session_id,true)
    if (['served','collected','cancelled'].includes(line.status)) throw conflict('This item cannot be cancelled at its current stage.')
    if (['queued','accepted'].includes(line.status)) await ingredients(tx,ctx,p.id,'release',p.reason)
    if (['preparing','ready'].includes(line.status)) await ingredients(tx,ctx,p.id,'prepared_waste',p.reason)
    await tx.run("UPDATE rest_order_lines SET status='cancelled',reason=$2,cancelled_at=now() WHERE id=$1",[p.id,p.reason])
    await fact(tx,ctx,'restaurant.order_item_cancelled',p.id,p.reason)
    return {id:p.id}
  }
}
