import type { Db } from '../database/database'
import type { RestaurantInput as Input } from '../contracts/restaurant'
import { conflict, fact, invalid, missing, save, type RestaurantContext } from './support'
import { saveTableDetails } from './twin'
import { completeSeated, futureClaims, guardWalkIn, moveSeated } from './bookings'

export async function configuration(tx:Db) {
  return await tx.get('SELECT modes,hours FROM rest_settings') ?? {modes:['dine-in','takeaway'],hours:''}
}
export async function configure(tx:Db,ctx:RestaurantContext,p:Input<'REST_CONFIGURE'>) {
  const row=await tx.get(`INSERT INTO rest_settings(modes,hours) VALUES($1,$2)
    ON CONFLICT(tenant_id,branch_id) DO UPDATE SET modes=excluded.modes,hours=excluded.hours RETURNING id`,[[...new Set(p.modes)],p.hours])
  await fact(tx,ctx,'restaurant.settings_updated',row!.id)
  return {id:row!.id}
}

function monitorAll(ctx: RestaurantContext) {
  return ['dining.manage','bill.issue','bill.pay','restaurant.report'].some(grant=>ctx.grants.includes(grant))
}
export async function session(tx:Db,ctx:RestaurantContext,id:number,open=false) {
  const row=await tx.get('SELECT * FROM rest_sessions WHERE id=$1',[id])
  if (!row || (!monitorAll(ctx) && row.waiter_id && row.waiter_id!==ctx.actor.userId)) throw missing()
  if (open && (row.departed_at || row.closed_at)) throw conflict('This party has already departed.')
  return row
}

export async function room(tx:Db,ctx:RestaurantContext) {
  return {
    tables:await tx.all(`SELECT t.id,t.name,t.capacity,t.active,t.readiness,a.session_id AS "sessionId"
      FROM rest_tables t LEFT JOIN rest_assignments a ON a.table_id=t.id AND a.ended_at IS NULL
      ORDER BY t.name LIMIT 400`),
    sessions:await tx.all(`SELECT s.id,s.mode,s.guests,s.waiter_id AS "waiterId",a.table_id AS "tableId",
      t.name AS "tableName",s.opened_at AS "openedAt",s.departed_at AS "departedAt",s.closed_at AS "closedAt"
      FROM rest_sessions s LEFT JOIN LATERAL (
        SELECT table_id FROM rest_assignments WHERE session_id=s.id ORDER BY id DESC LIMIT 1
      ) a ON true LEFT JOIN rest_tables t ON t.id=a.table_id
      WHERE ($1 OR waiter_id IS NULL OR waiter_id=$2)
      ORDER BY s.closed_at IS NOT NULL,s.id DESC LIMIT 200`,[monitorAll(ctx),ctx.actor.userId]),
    staff:ctx.grants.includes('dining.manage')?await tx.all('SELECT id,name FROM pos_restaurant_staff() ORDER BY name LIMIT 200'):[]
  }
}

async function eligibleWaiter(tx: Db, id?:number|null) {
  if (id && !await tx.get('SELECT 1 FROM pos_restaurant_staff() WHERE id=$1',[id])) throw missing()
}

export async function saveTable(tx:Db,ctx:RestaurantContext,p:Input<'REST_TABLE_SAVE'>) {
  if (p.id && await tx.get(`SELECT 1 FROM rest_assignments a JOIN rest_sessions s ON s.id=a.session_id
    WHERE a.table_id=$1 AND a.ended_at IS NULL AND ($2=false OR $3<s.guests)`,[p.id,p.active,p.capacity]))
    throw conflict('The active party needs this table and its current capacity.')
  if (p.id) {
    const affected = await futureClaims(tx,[p.id],p.active?p.capacity:undefined)
    if (affected.length) throw conflict(`Upcoming reservations need this table (${affected.map(r=>r.code).join(', ')}). Move them first.`)
  }
  const id=await save(tx,'rest_tables',p.id,[p.name,p.capacity,p.active])
  await saveTableDetails(tx,id,p)
  await fact(tx,ctx,'restaurant.table_saved',id)
  return {id}
}

async function assignTable(tx:Db,ctx:RestaurantContext,id:number,tableId:number,guests:number,reason:string) {
  const selected=await tx.get('SELECT * FROM rest_tables WHERE id=$1',[tableId])
  if (!selected) throw missing()
  if (!selected.active || selected.readiness!=='ready' || selected.capacity<guests)
    throw conflict('Choose an active, clean table with enough seats.')
  const previous=await tx.get('SELECT * FROM rest_assignments WHERE session_id=$1 AND ended_at IS NULL',[id])
  if (previous?.table_id!==tableId) {
    if (await tx.get('SELECT 1 FROM rest_assignments WHERE table_id=$1 AND ended_at IS NULL',[tableId]))
      throw conflict('This table already has a party.')
    // Reservations, holds and maintenance blocks protect the table for the near-term horizon.
    const reservation=await guardWalkIn(tx,tableId,id)
    if (reservation) await moveSeated(tx,ctx,reservation,tableId)
    if (previous) {
      await tx.run('UPDATE rest_assignments SET ended_at=now() WHERE id=$1',[previous.id])
      await tx.run("UPDATE rest_tables SET readiness='dirty' WHERE id=$1",[previous.table_id])
      await fact(tx,ctx,'restaurant.table_vacated',previous.table_id,reason)
    }
    await tx.run('INSERT INTO rest_assignments(session_id,table_id,actor) VALUES($1,$2,$3)',[id,tableId,ctx.actor.userId])
  }
  await tx.run('UPDATE rest_sessions SET guests=$2 WHERE id=$1',[id,guests])
  await fact(tx,ctx,'restaurant.table_assigned',tableId,reason)
  return {id}
}

export const diningWriters = {
  async REST_SESSION_OPEN(tx:Db,p:Input<'REST_SESSION_OPEN'>,ctx:RestaurantContext) {
    if (!(await configuration(tx)).modes.includes(p.mode) || (p.mode==='takeaway' && p.tableId))
      throw invalid('Choose a supported service mode and table.')
    await eligibleWaiter(tx,p.waiterId)
    const row=await tx.get(`INSERT INTO rest_sessions(mode,guests,waiter_id,opened_by)
      VALUES($1,$2,$3,$4) RETURNING id`,[p.mode,p.guests,p.waiterId??null,ctx.actor.userId])
    await fact(tx,ctx,'restaurant.session_opened',row!.id)
    if (p.tableId) await assignTable(tx,ctx,row!.id,p.tableId,p.guests,'Initial seating')
    if (p.waiterId) await fact(tx,ctx,'restaurant.waiter_assigned',row!.id)
    return {id:row!.id}
  },
  async REST_SESSION_SEAT(tx:Db,p:Input<'REST_SESSION_SEAT'>,ctx:RestaurantContext) {
    const row=await session(tx,ctx,p.id,true)
    if (row.mode!=='dine-in') throw invalid('Takeaway orders have no table.')
    return assignTable(tx,ctx,p.id,p.tableId,p.guests,p.reason)
  },
  async REST_SESSION_ASSIGN(tx:Db,p:Input<'REST_SESSION_ASSIGN'>,ctx:RestaurantContext) {
    await session(tx,ctx,p.id,true)
    await eligibleWaiter(tx,p.waiterId)
    await tx.run('UPDATE rest_sessions SET waiter_id=$2 WHERE id=$1',[p.id,p.waiterId])
    await fact(tx,ctx,'restaurant.waiter_assigned',p.id,p.reason)
    return {id:p.id}
  },
  async REST_SESSION_DEPART(tx:Db,{id}:Input<'REST_SESSION_DEPART'>,ctx:RestaurantContext) {
    await session(tx,ctx,id,true)
    if (await tx.get(`SELECT 1 FROM rest_order_lines l JOIN rest_orders o ON o.id=l.order_id
      WHERE o.session_id=$1 AND l.status NOT IN ('served','cancelled') LIMIT 1`,[id]))
      throw conflict('Complete or cancel outstanding food before recording departure.')
    await tx.run('UPDATE rest_sessions SET departed_at=now() WHERE id=$1',[id])
    const table=await tx.get('UPDATE rest_assignments SET ended_at=now() WHERE session_id=$1 AND ended_at IS NULL RETURNING table_id',[id])
    if (table) {
      await tx.run("UPDATE rest_tables SET readiness='dirty' WHERE id=$1",[table.table_id])
      await fact(tx,ctx,'restaurant.table_vacated',table.table_id)
    }
    await fact(tx,ctx,'restaurant.session_departed',id)
    await completeSeated(tx,ctx,id)
    return {id}
  },
  async REST_SESSION_CLOSE(tx:Db,{id}:Input<'REST_SESSION_CLOSE'>,ctx:RestaurantContext) {
    const row=await session(tx,ctx,id)
    if (!row.departed_at || row.closed_at) throw conflict('Record departure before closing the session.')
    const incomplete=await tx.get(`SELECT 1 FROM rest_order_lines l JOIN rest_orders o ON o.id=l.order_id
      LEFT JOIN rest_bill_lines bl ON bl.line_id=l.id LEFT JOIN rest_bills b ON b.id=bl.bill_id
      LEFT JOIN sales s ON s.saleid=b.sale_id
      WHERE o.session_id=$1 AND l.status<>'cancelled' AND (s.paymentstatus IS DISTINCT FROM 'Completed') LIMIT 1`,[id])
    if (incomplete) throw conflict('All served items need a settled bill before closure.')
    await tx.run('UPDATE rest_sessions SET closed_at=now() WHERE id=$1',[id])
    await fact(tx,ctx,'restaurant.session_closed',id)
    return {id}
  },
  async REST_CLEAN(tx:Db,p:Input<'REST_CLEAN'>,ctx:RestaurantContext) {
    const changed=await tx.get(`UPDATE rest_tables t SET readiness=$2 WHERE id=$1 AND active
      AND readiness=$3 AND NOT EXISTS(SELECT 1 FROM rest_assignments WHERE table_id=t.id AND ended_at IS NULL)
      AND ($2<>'ready' OR NOT EXISTS(SELECT 1 FROM rest_assignments a JOIN rest_sessions s ON s.id=a.session_id
        WHERE a.id=(SELECT max(last.id) FROM rest_assignments last WHERE last.table_id=t.id) AND s.departed_at IS NOT NULL AND s.closed_at IS NULL))
      RETURNING id`,[p.id,p.stage,p.stage==='cleaning'?'dirty':'cleaning'])
    if (!changed) throw conflict('Table is occupied, awaiting session closure or in a different cleaning state.')
    await fact(tx,ctx,p.stage==='ready'?'restaurant.table_ready':'restaurant.table_cleaning',p.id)
    return {id:p.id}
  },
  async REST_SERVICE(tx:Db,p:Input<'REST_SERVICE'>,ctx:RestaurantContext) {
    await session(tx,ctx,p.id,true)
    await fact(tx,ctx,p.kind==='assistance'?'restaurant.assistance_logged':'restaurant.bill_requested',p.id,p.reason)
    return {id:p.id}
  }
}
