import type { Db } from '../database/database'
import type { RestaurantInput } from '../contracts/restaurant'
import { conflict, fact, missing, type RestaurantContext } from './support'

// Guest-data governance (SF-P7-04). No retention period is assumed: until an owner records an approved policy
// (with a reference to the approval, e.g. a legal memo), nothing is eligible and nothing is anonymised automatically.
// Anonymisation replaces guest name, phone, email, notes and occasion, revokes the self-service reference, and
// keeps every operational and financial fact (times, party size, tables, sessions, bills, payments, history).
// The erasure log and events carry only ids, so they hold no personal data.
const anonymous = 'Anonymised guest'
const terminalReservation = "('completed','cancelled','expired','no_show')"
const terminalWaitlist = "('seated','cancelled','left')"

async function policy(tx:Db) {
  const row = await tx.get(`SELECT revision,enabled,reservation_days AS "reservationDays",waitlist_days AS "waitlistDays",approval,updated_at AS "updatedAt"
    FROM rest_guest_retention`)
  return row ? {...row, updatedAt:new Date(row.updatedAt).toISOString()} as {revision:number; enabled:boolean; reservationDays:number|null;
    waitlistDays:number|null; approval:string; updatedAt:string|null} :
    {revision:0, enabled:false, reservationDays:null, waitlistDays:null, approval:'', updatedAt:null}
}
const reservationEligible = `state IN ${terminalReservation} AND anonymised_at IS NULL
  AND greatest(ends_at,coalesce(completed_at,cancelled_at,no_show_at,ends_at)) < now()-make_interval(days=>$1)`
const waitlistEligible = `state IN ${terminalWaitlist} AND anonymised_at IS NULL
  AND coalesce(ended_at,seated_at,joined_at) < now()-make_interval(days=>$1)`

async function count(tx:Db, sql:string, days:number|null) {
  if (days === null) return 0
  return Number((await tx.get(sql, [days]))!.n)
}
// Dry-run assessment. Reports counts only; never contact data.
export async function retention(tx:Db, _ctx:RestaurantContext) {
  const p = await policy(tx)
  const live = p.enabled
  const anonymised = await tx.get(`SELECT (SELECT count(*) FROM rest_reservations WHERE anonymised_at IS NOT NULL)::int AS reservations,
    (SELECT count(*) FROM rest_waitlist WHERE anonymised_at IS NOT NULL)::int AS waitlist`)
  return {policy:p, eligible:{
      reservations:live ? await count(tx, `SELECT count(*)::int n FROM rest_reservations WHERE ${reservationEligible}`, p.reservationDays) : 0,
      waitlist:live ? await count(tx, `SELECT count(*)::int n FROM rest_waitlist WHERE ${waitlistEligible}`, p.waitlistDays) : 0},
    anonymised:{reservations:anonymised!.reservations, waitlist:anonymised!.waitlist}}
}

async function anonymiseReservations(tx:Db, ctx:RestaurantContext, ids:number[], basis:'retention'|'request', revision:number|null, reason:string) {
  if (!ids.length) return 0
  await tx.run(`UPDATE rest_reservations SET guest_name=$2,contact_phone='',contact_email='',notes='',occasion='',token_hash=NULL,anonymised_at=now()
    WHERE id=ANY($1::int[]) AND anonymised_at IS NULL`, [ids, anonymous])
  for (const id of ids) {
    await tx.run(`INSERT INTO rest_guest_erasures(kind,entity_id,basis,policy_revision,reason,actor) VALUES('reservation',$1,$2,$3,$4,$5)`,
      [id, basis, revision, reason, ctx.actor.userId])
    await fact(tx, ctx, 'restaurant.guest_anonymised', id, basis)
  }
  return ids.length
}
async function anonymiseWaitlist(tx:Db, ctx:RestaurantContext, ids:number[], basis:'retention'|'request', revision:number|null, reason:string) {
  if (!ids.length) return 0
  await tx.run(`UPDATE rest_waitlist SET guest_name=$2,contact_phone='',notes='',anonymised_at=now() WHERE id=ANY($1::int[]) AND anonymised_at IS NULL`, [ids, anonymous])
  for (const id of ids) {
    await tx.run(`INSERT INTO rest_guest_erasures(kind,entity_id,basis,policy_revision,reason,actor) VALUES('waitlist',$1,$2,$3,$4,$5)`,
      [id, basis, revision, reason, ctx.actor.userId])
    await fact(tx, ctx, 'restaurant.guest_anonymised', id, basis)
  }
  return ids.length
}

export const retentionWriters = {
  async REST_RETENTION_SAVE(tx:Db, p:RestaurantInput<'REST_RETENTION_SAVE'>, ctx:RestaurantContext) {
    const current = await tx.get('SELECT revision FROM rest_guest_retention FOR UPDATE')
    if ((current?.revision ?? 0) !== p.revision) throw conflict('The retention policy changed. Refresh and review it.')
    if (p.enabled && (p.approval.trim().length < 3 || (p.reservationDays === null && p.waitlistDays === null)))
      throw conflict('An enabled policy needs an approval reference and at least one retention period.')
    const values = [p.enabled, p.reservationDays, p.waitlistDays, p.approval.trim(), ctx.actor.userId]
    const row = current
      ? await tx.get(`UPDATE rest_guest_retention SET revision=revision+1,enabled=$1,reservation_days=$2,waitlist_days=$3,approval=$4,updated_by=$5,updated_at=now() RETURNING id,revision`, values)
      : await tx.get(`INSERT INTO rest_guest_retention(enabled,reservation_days,waitlist_days,approval,updated_by) VALUES($1,$2,$3,$4,$5) RETURNING id,revision`, values)
    await fact(tx, ctx, 'restaurant.retention_configured', row!.id, p.enabled ? 'enabled' : 'disabled')
    return {revision:row!.revision as number}
  },
  // Applies the approved policy the operator reviewed (revision must match), in bounded batches.
  async REST_RETENTION_APPLY(tx:Db, p:RestaurantInput<'REST_RETENTION_APPLY'>, ctx:RestaurantContext) {
    const pol = await policy(tx)
    if (!pol.enabled) throw conflict('No approved retention policy is enabled for this branch.')
    if (pol.revision !== p.revision) throw conflict('The retention policy changed. Refresh and review it.')
    const pick = async (sql:string, days:number|null) => days === null ? [] :
      (await tx.all(sql + ' ORDER BY id LIMIT $2 FOR UPDATE', [days, p.limit])).map(r => r.id as number)
    const reservations = await anonymiseReservations(tx, ctx, await pick(`SELECT id FROM rest_reservations WHERE ${reservationEligible}`, pol.reservationDays),
      'retention', pol.revision, '')
    const waitlist = await anonymiseWaitlist(tx, ctx, await pick(`SELECT id FROM rest_waitlist WHERE ${waitlistEligible}`, pol.waitlistDays),
      'retention', pol.revision, '')
    return {reservations, waitlist}
  },
  // An individual erasure request (for example from the guest). Active bookings must be cancelled or completed first.
  async REST_ERASE_GUEST(tx:Db, p:RestaurantInput<'REST_ERASE_GUEST'>, ctx:RestaurantContext) {
    const table = p.kind === 'reservation' ? 'rest_reservations' : 'rest_waitlist'
    const row = await tx.get(`SELECT id,state,anonymised_at FROM ${table} WHERE id=$1 FOR UPDATE`, [p.id])
    if (!row) throw missing()
    if (row.anonymised_at) return {kind:p.kind, id:p.id, anonymised:false}
    const terminal = p.kind === 'reservation' ? ['completed','cancelled','expired','no_show'] : ['seated','cancelled','left']
    if (!terminal.includes(row.state)) throw conflict('Cancel or complete this booking before erasing the guest details.')
    if (p.kind === 'reservation') await anonymiseReservations(tx, ctx, [p.id], 'request', null, p.reason)
    else await anonymiseWaitlist(tx, ctx, [p.id], 'request', null, p.reason)
    return {kind:p.kind, id:p.id, anonymised:true}
  }
}
