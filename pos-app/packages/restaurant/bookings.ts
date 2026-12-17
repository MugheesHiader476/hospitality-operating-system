import { createHash, randomBytes, randomInt } from 'node:crypto'
import type { Db } from '../database/database'
import { Problem } from '../contracts/problems'
import type { RestaurantInput as Input } from '../contracts/restaurant'
import { conflict, fact, invalid, missing, type RestaurantContext, type RestaurantEvent } from './support'

// Deterministic reservation engine. Hard constraints filter candidates; soft preferences only rank them.
// Every write runs inside restaurantTransaction (branch writer lock); rest_claims' exclusion constraint is the
// final, code-path-independent guarantee that no physical table carries overlapping active claims.
const MIN = 60000
const BUDGET_MS = 250
type Weights = Record<'waste'|'tables'|'setup'|'zone'|'kind'|'scarce', number>
export type Policy = {revision:number; slotMinutes:number; defaultMinutes:number; largeParty:number; largeMinutes:number; bufferMinutes:number;
  holdMinutes:number; horizonDays:number; noticeMinutes:number; lateMinutes:number; noShowMinutes:number; protectMinutes:number;
  offerMinutes:number; maxParty:number; channelParty:number; weights:Weights}
const defaults:Policy = {revision:1, slotMinutes:15, defaultMinutes:90, largeParty:7, largeMinutes:120, bufferMinutes:15, holdMinutes:10,
  horizonDays:60, noticeMinutes:0, lateMinutes:15, noShowMinutes:30, protectMinutes:60, offerMinutes:5, maxParty:20, channelParty:8,
  weights:{waste:10, tables:15, setup:1, zone:20, kind:8, scarce:5}}
type Want = {party:number; accessible:boolean; zoneId?:number|null; kind?:string|null; minutes?:number}
type Table = {id:number; name:string; capacity:number; active:boolean; accessible:boolean; zoneId:number|null; kind:string; readiness:string;
  placed:boolean; openedAt:string|null; guests:number|null}
type Claim = {tableId:number; reservationId:number|null; kind:string; from:number; to:number; seated:boolean}
type Resource = {tables:Table[]; combinationId:number|null; name:string; capacity:number; setup:number}
type Inventory = {now:number; policy:Policy; tables:Map<number,Table>; resources:Resource[]; claims:Claim[]}
export type Option = {tables:number[]; names:string[]; combinationId:number|null; capacity:number; score:number; reasons:string[]}
type Manual = {tables:number[]; reason:string}

// The database layer returns timestamptz as ISO strings; arithmetic always goes through ms().
const ms = (v:string|number|Date) => typeof v === 'string' ? Date.parse(v) : +v
const iso = (d:string|Date|null|undefined) => d ? new Date(d).toISOString() : null
const local = (zone:string) => new Intl.DateTimeFormat('en-GB', {timeZone:zone, hour:'2-digit', minute:'2-digit', hourCycle:'h23'})
const alphabet = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const newCode = () => 'R-' + Array.from({length:8}, () => alphabet[randomInt(alphabet.length)]).join('')
const digest = (token:string) => createHash('sha256').update(token).digest()
export const unavailableProblem = (message:string) => new Problem(409, 'NO_AVAILABILITY', message)

export async function bookingPolicy(tx:Db):Promise<Policy> {
  const row = await tx.get(`SELECT revision,slot_minutes AS "slotMinutes",default_minutes AS "defaultMinutes",large_party AS "largeParty",
    large_minutes AS "largeMinutes",buffer_minutes AS "bufferMinutes",hold_minutes AS "holdMinutes",horizon_days AS "horizonDays",
    notice_minutes AS "noticeMinutes",late_minutes AS "lateMinutes",no_show_minutes AS "noShowMinutes",protect_minutes AS "protectMinutes",
    offer_minutes AS "offerMinutes",max_party AS "maxParty",channel_party AS "channelParty",weights FROM rest_booking_policy`)
  return row ? row as Policy : defaults
}
const duration = (pol:Policy, party:number, minutes?:number) => minutes ?? (party >= pol.largeParty ? pol.largeMinutes : pol.defaultMinutes)

// Branch-local wall time to an instant. The transaction TimeZone is the branch zone. A time skipped by a
// daylight-saving change is rejected; a repeated time requires an explicit offset.
export async function instant(tx:Db, wall:string, offset?:string):Promise<Date> {
  const row = await tx.get(`WITH x AS (SELECT $1::timestamp::timestamptz AS t)
    SELECT t, to_char(t,'YYYY-MM-DD"T"HH24:MI') AS back, to_char(t-interval '1 hour','YYYY-MM-DD"T"HH24:MI') AS before,
      to_char(t+interval '1 hour','YYYY-MM-DD"T"HH24:MI') AS after,
      CASE WHEN $2::text IS NULL THEN NULL ELSE ($3::text||':00'||$2::text)::timestamptz END AS explicit,
      CASE WHEN $2::text IS NULL THEN NULL ELSE to_char(($3::text||':00'||$2::text)::timestamptz,'YYYY-MM-DD"T"HH24:MI') END AS explicit_back FROM x`,
    [wall, offset ?? null, wall])
  if (row!.back !== wall) throw invalid('That local time does not exist on this date because of a clock change.')
  const repeated = row!.before === wall || row!.after === wall
  if (offset) {
    if (row!.explicit_back !== wall) throw invalid('The UTC offset does not match the branch time zone for that time.')
    return new Date(row!.explicit)
  }
  if (repeated) throw invalid('That local time occurs twice because of a clock change. Choose the earlier or later occurrence.')
  return new Date(row!.t)
}

type Interval = {day:string; opens:number; closes:number}
async function openIntervals(tx:Db, day:string):Promise<{intervals:Interval[]; closed:string|null}> {
  const rows = await tx.all(`WITH days AS (SELECT d::date AS d FROM generate_series($1::date-1,$1::date+1,interval '1 day') d),
    spec AS (SELECT d.d,c.opens,c.closes FROM days d JOIN rest_calendar c ON c.day=d.d WHERE NOT c.closed
      UNION ALL SELECT d.d,h.opens,h.closes FROM days d JOIN rest_hours h ON h.weekday=extract(dow FROM d.d)::int
        WHERE NOT EXISTS(SELECT 1 FROM rest_calendar c WHERE c.day=d.d))
    SELECT to_char(d,'YYYY-MM-DD') AS day,(d+opens)::timestamptz AS opens,
      (d+closes+CASE WHEN closes<=opens THEN interval '1 day' ELSE interval '0' END)::timestamptz AS closes FROM spec ORDER BY 2`, [day])
  const closed = await tx.get('SELECT reason FROM rest_calendar WHERE day=$1 AND closed', [day])
  return {intervals:rows.map(r => ({day:r.day, opens:ms(r.opens), closes:ms(r.closes)})), closed:closed?.reason ?? null}
}

async function inventory(tx:Db, from:number, to:number, ignore?:number):Promise<Inventory> {
  const pol = await bookingPolicy(tx)
  const [{now}] = await tx.all('SELECT now() AS now')
  const layouts = await tx.get('SELECT EXISTS(SELECT 1 FROM rest_layout_versions) AS present')
  const tables = await tx.all(`SELECT t.id,t.name,t.capacity,t.active,t.accessible,t.zone_id AS "zoneId",t.kind,t.readiness,
      (NOT $1::boolean OR EXISTS(SELECT 1 FROM rest_layout_tables p JOIN rest_layout_versions v ON v.id=p.version_id
        WHERE p.table_id=t.id AND v.version=(SELECT max(version) FROM rest_layout_versions x WHERE x.floor_id=v.floor_id))) AS placed,
      s.opened_at AS "openedAt",s.guests
    FROM rest_tables t LEFT JOIN rest_assignments a ON a.table_id=t.id AND a.ended_at IS NULL LEFT JOIN rest_sessions s ON s.id=a.session_id
    ORDER BY t.id LIMIT 2000`, [layouts!.present])
  const byId = new Map<number,Table>(tables.map(t => [t.id, t as Table]))
  const combos = await tx.all(`SELECT c.id,c.name,c.capacity,c.setup_minutes AS setup,array_agg(m.table_id ORDER BY m.table_id) AS members
    FROM rest_combinations c JOIN rest_combination_tables m ON m.combination_id=c.id WHERE c.active GROUP BY c.tenant_id,c.branch_id,c.id ORDER BY c.id LIMIT 2000`)
  const claims = await tx.all(`SELECT c.table_id AS "tableId",c.reservation_id AS "reservationId",c.kind,lower(c.during) AS "from",
      upper(c.during) AS "to",coalesce(r.state='seated',false) AS seated
    FROM rest_claims c LEFT JOIN rest_reservations r ON r.id=c.reservation_id
    WHERE c.active AND (r.id IS NULL OR r.state<>'held' OR r.hold_expires_at>now())
      AND (c.during && tstzrange($1,$2,'[)') OR r.state='seated') AND ($3::int IS NULL OR c.reservation_id IS DISTINCT FROM $3::int)`,
    [new Date(from), new Date(to), ignore ?? null])
  const resources:Resource[] = tables.map(t => ({tables:[t as Table], combinationId:null, name:t.name, capacity:t.capacity, setup:0}))
  for (const c of combos) {
    const members = (c.members as number[]).map(id => byId.get(id))
    if (members.every(Boolean)) resources.push({tables:members as Table[], combinationId:c.id, name:c.name, capacity:c.capacity, setup:c.setup})
  }
  return {now:ms(now), policy:pol, tables:byId, resources,
    claims:claims.map(c => ({...c, from:ms(c.from), to:ms(c.to)}) as Claim)}
}

// Hard constraints. Returns the first failing reason, or null when the resource may be claimed for [start, end+buffer).
function blocked(inv:Inventory, r:Resource, start:number, end:number, want:Want):string|null {
  const pol = inv.policy, busyEnd = end + pol.bufferMinutes * MIN, protect = inv.now + pol.protectMinutes * MIN
  if (r.capacity < want.party) return 'capacity'
  if (want.accessible && !r.tables.every(t => t.accessible)) return 'accessibility'
  for (const t of r.tables) {
    if (!t.active) return 'out of service'
    if (!t.placed) return 'not on the published floor plan'
    // Occupied now: never promised on a forecast. Blocked for the protected horizon and at least the policy duration.
    if (t.openedAt) {
      const estimate = ms(t.openedAt) + (duration(pol, t.guests ?? 1) + pol.bufferMinutes) * MIN
      if (start < Math.max(protect, estimate)) return 'occupied'
    }
    if (t.readiness !== 'ready' && start < inv.now + pol.bufferMinutes * MIN) return 'not ready'
    for (const c of inv.claims) if (c.tableId === t.id) {
      const until = c.seated ? Math.max(c.to, protect) : c.to
      if (c.from < busyEnd && start < until) return c.kind === 'block' ? 'blocked' : 'booked'
    }
  }
  return null
}
function rank(inv:Inventory, r:Resource, want:Want):Option {
  const w = inv.policy.weights, waste = r.capacity - want.party
  const reasons = [waste === 0 ? 'Exact fit' : `${waste} spare seat${waste > 1 ? 's' : ''}`]
  let score = waste * w.waste
  if (r.tables.length > 1) {
    score += (r.tables.length - 1) * w.tables + r.setup * w.setup
    reasons.push(`Approved combination ${r.name} (${r.setup} min setup)`)
  }
  if (want.zoneId) {
    const fits = r.tables.every(t => t.zoneId === want.zoneId)
    if (!fits) score += w.zone
    reasons.push(fits ? 'Preferred zone' : 'Outside preferred zone')
  }
  if (want.kind) {
    const fits = r.tables.every(t => t.kind === want.kind)
    if (!fits) score += w.kind
    reasons.push(fits ? 'Preferred table type' : 'Different table type')
  }
  if (!want.accessible && r.tables.some(t => t.accessible)) { score += w.scarce; reasons.push('Uses accessible seating') }
  if (want.accessible) reasons.push('Accessible seating')
  return {tables:r.tables.map(t => t.id), names:r.tables.map(t => t.name), combinationId:r.combinationId, capacity:r.capacity, score, reasons}
}
const order = (a:Option, b:Option) => a.score - b.score || a.tables.length - b.tables.length || a.tables.join(',').localeCompare(b.tables.join(','))
function candidates(inv:Inventory, start:number, end:number, want:Want) {
  return inv.resources.filter(r => !blocked(inv, r, start, end, want)).map(r => rank(inv, r, want)).sort(order)
}
// A manual choice still has to be one table or exactly an approved combination, and pass every hard constraint.
function manualChoice(inv:Inventory, manual:Manual, start:number, end:number, want:Want):Option {
  const wanted = [...new Set(manual.tables)].sort((a, b) => a - b)
  const r = inv.resources.find(x => x.tables.map(t => t.id).sort((a, b) => a - b).join(',') === wanted.join(','))
  if (!r) { if (wanted.length === 1) throw missing(); throw conflict('Those tables are not an approved combination.') }
  const reason = blocked(inv, r, start, end, want)
  if (reason) throw conflict(`${r.name} cannot take this booking: ${reason}.`)
  return {...rank(inv, r, want), reasons:['Manual choice: ' + manual.reason]}
}

async function alternatives(tx:Db, ctx:RestaurantContext, start:number, want:Want, minutes:number, ignore?:number, channel = false) {
  const day = (await tx.get("SELECT to_char($1::timestamptz,'YYYY-MM-DD') AS d", [new Date(start)]))!.d
  const {intervals} = await openIntervals(tx, day)
  const inv = await inventory(tx, start - 6 * 60 * MIN, start + 8 * 60 * MIN, ignore)
  const fmt = local(ctx.zone ?? 'UTC'), floor = inv.now + (channel ? inv.policy.noticeMinutes : 0) * MIN
  const found:number[] = []
  for (const i of intervals) for (let s = i.opens; s + minutes * MIN <= i.closes; s += inv.policy.slotMinutes * MIN) {
    if (s === start || s < floor || Math.abs(s - start) > 4 * 60 * MIN) continue
    if (inv.resources.some(r => !blocked(inv, r, s, s + minutes * MIN, want))) found.push(s)
  }
  return found.sort((a, b) => Math.abs(a - start) - Math.abs(b - start) || a - b).slice(0, 6).sort((a, b) => a - b)
    .map(s => ({start:new Date(s).toISOString(), local:fmt.format(s)}))
}

export async function expireHolds(tx:Db, ctx:RestaurantContext) {
  const lapsed = await tx.all(`UPDATE rest_reservations SET state='expired',version=version+1
    WHERE state='held' AND hold_expires_at<=now() RETURNING id`)
  for (const {id} of lapsed) {
    await tx.run('UPDATE rest_claims SET active=false WHERE reservation_id=$1 AND active', [id])
    await history(tx, ctx, id, 'held', 'expired', 'Hold lapsed')
    await fact(tx, ctx, 'restaurant.reservation_expired', id)
    const entry = await tx.get(`UPDATE rest_waitlist SET state='waiting',reservation_id=NULL WHERE reservation_id=$1 AND state='offered' RETURNING id`, [id])
    if (entry) await waitHistory(tx, ctx, entry.id, 'offered', 'waiting', 'Table offer expired')
  }
}
async function history(tx:Db, ctx:RestaurantContext, id:number, from:string|null, to:string, reason = '', detail:object = {}, channel = false) {
  await tx.run(`INSERT INTO rest_reservation_history(reservation_id,from_state,to_state,actor,channel,reason,detail) VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [id, from, to, ctx.actor.userId, channel, reason, JSON.stringify(detail)])
}
async function waitHistory(tx:Db, ctx:RestaurantContext, id:number, from:string|null, to:string, reason = '') {
  await tx.run('INSERT INTO rest_waitlist_history(entry_id,from_state,to_state,actor,reason) VALUES($1,$2,$3,$4,$5)', [id, from, to, ctx.actor.userId, reason])
}
async function claim(tx:Db, ctx:RestaurantContext, id:number, tables:number[], start:number, end:number, buffer:number) {
  for (const table of [...tables].sort((a, b) => a - b))
    await tx.run(`INSERT INTO rest_claims(table_id,reservation_id,kind,during,created_by) VALUES($1,$2,'booking',tstzrange($3,$4,'[)'),$5)`,
      [table, id, new Date(start), new Date(end + buffer * MIN), ctx.actor.userId])
}

type Request = {start:Date; want:Want; manual?:Manual; ignore?:number; channel:boolean; walkIn?:boolean}
type Placement = {ok:true; option:Option; options:Option[]; considered:number; elapsed:number; truncated:boolean; minutes:number; policy:Policy}
  | {ok:false; reason:string; minutes:number; policy:Policy}
// Validates the request against policy and hours, then chooses an allocation. Caller holds the branch writer lock.
async function place(tx:Db, q:Request):Promise<Placement> {
  if (q.manual && Number((await tx.get('SELECT count(*) AS n FROM rest_tables WHERE id=ANY($1::int[])', [q.manual.tables]))!.n) !== new Set(q.manual.tables).size)
    throw missing()
  const pol = await bookingPolicy(tx)
  const started = performance.now()
  const minutes = duration(pol, q.want.party, q.channel ? undefined : q.want.minutes)
  const start = +q.start, end = start + minutes * MIN
  const [{now}] = await tx.all('SELECT now() AS now')
  if (q.want.party > (q.channel ? pol.channelParty : pol.maxParty))
    return {ok:false, reason:q.channel ? 'Large groups are booked by phone with the restaurant.' : 'Party is larger than the branch maximum.', minutes, policy:pol}
  if (start < ms(now) - (q.walkIn ? 5 : 0) * MIN - (q.channel ? 0 : MIN) || (q.channel && start < ms(now) + pol.noticeMinutes * MIN))
    return {ok:false, reason:'That time has passed or is inside the booking notice period.', minutes, policy:pol}
  if (start > ms(now) + pol.horizonDays * 1440 * MIN) return {ok:false, reason:'That date is beyond the booking horizon.', minutes, policy:pol}
  const day = (await tx.get("SELECT to_char($1::timestamptz,'YYYY-MM-DD') AS d", [q.start]))!.d
  const {intervals, closed} = await openIntervals(tx, day)
  if (!q.walkIn && !intervals.some(i => i.opens <= start && end <= i.closes))
    return {ok:false, reason:closed ? 'Closed: ' + closed : 'Outside opening hours for the full booking.', minutes, policy:pol}
  const inv = await inventory(tx, start - MIN, end + pol.bufferMinutes * MIN, q.ignore)
  if (q.manual) {
    const option = manualChoice(inv, q.manual, start, end, q.want)
    return {ok:true, option, options:[option], considered:1, elapsed:performance.now() - started, truncated:false, minutes, policy:pol}
  }
  const options = candidates(inv, start, end, q.want)
  const elapsed = performance.now() - started
  if (!options.length) return {ok:false, reason:'No approved table or combination is free for the whole booking.', minutes, policy:pol}
  return {ok:true, option:options[0], options:options.slice(0, 5), considered:inv.resources.length, elapsed, truncated:elapsed > BUDGET_MS, minutes, policy:pol}
}

async function decide(tx:Db, id:number, placed:Extract<Placement,{ok:true}>, manual:boolean) {
  await tx.run(`INSERT INTO rest_allocation_decisions(reservation_id,policy_revision,mode,chosen,candidates,considered,elapsed_ms,truncated)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [id, placed.policy.revision, manual ? 'manual' : 'ranked', JSON.stringify(placed.option),
    JSON.stringify(placed.options), placed.considered, Math.round(placed.elapsed * 1000) / 1000, placed.truncated])
}

type Guest = {name:string; phone:string; email?:string}
type Book = {start:Date; want:Want; guest:Guest; notes:string; occasion:string; source:string; hold:boolean; manual?:Manual; channel:boolean; walkIn?:boolean}
async function book(tx:Db, ctx:RestaurantContext, b:Book) {
  await expireHolds(tx, ctx)
  const placed = await place(tx, b)
  if (!placed.ok) return {outcome:'unavailable' as const, reason:placed.reason,
    alternatives:await alternatives(tx, ctx, +b.start, b.want, placed.minutes, undefined, b.channel), waitlist:+b.start - Date.now() < 4 * 60 * MIN}
  const end = +b.start + placed.minutes * MIN
  const token = b.channel ? randomBytes(32).toString('base64url') : null
  const row = await tx.get(`INSERT INTO rest_reservations(code,token_hash,state,party,starts_at,ends_at,buffer_minutes,guest_name,contact_phone,contact_email,
      notes,occasion,accessible,zone_id,table_kind,source,combination_id,tables,hold_expires_at,policy_revision,created_by,confirmed_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
      CASE WHEN $3='held' THEN now()+make_interval(mins=>$19) END,$20,$21,CASE WHEN $3='confirmed' THEN now() END)
    RETURNING id,code,version,hold_expires_at AS "expiresAt"`,
    [newCode(), token ? digest(token) : null, b.hold ? 'held' : 'confirmed', b.want.party, b.start, new Date(end), placed.policy.bufferMinutes,
     b.guest.name, b.guest.phone, b.guest.email ?? '', b.notes, b.occasion, b.want.accessible, b.want.zoneId ?? null, b.want.kind ?? null, b.source,
     placed.option.combinationId, placed.option.tables, placed.policy.holdMinutes, placed.policy.revision, ctx.actor.userId])
  await claim(tx, ctx, row!.id, placed.option.tables, +b.start, end, placed.policy.bufferMinutes)
  await decide(tx, row!.id, placed, !!b.manual)
  const state = b.hold ? 'held' : 'confirmed'
  await history(tx, ctx, row!.id, null, state, b.manual?.reason ?? '', {tables:placed.option.names, start:b.start}, b.channel)
  await fact(tx, ctx, b.hold ? 'restaurant.reservation_held' : 'restaurant.reservation_confirmed', row!.id, '', b.channel ? 'guest' : 'staff')
  return {outcome:state, id:row!.id as number, code:row!.code as string, version:row!.version as number, start:b.start.toISOString(), end:new Date(end).toISOString(),
    expiresAt:iso(row!.expiresAt), tables:placed.option.tables, names:placed.option.names, token}
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Reservation = any
async function locked(tx:Db, id:number):Promise<Reservation> {
  const row = await tx.get('SELECT * FROM rest_reservations WHERE id=$1 FOR UPDATE', [id])
  if (!row) throw missing()
  return row
}
async function transition(tx:Db, ctx:RestaurantContext, row:Reservation, to:string, event:RestaurantEvent, reason = '', extra = '', channel = false) {
  await tx.run(`UPDATE rest_reservations SET state=$2,version=version+1,reason=CASE WHEN $3<>'' THEN $3 ELSE reason END${extra} WHERE id=$1`, [row.id, to, reason])
  await history(tx, ctx, row.id, row.state, to, reason, {}, channel)
  await fact(tx, ctx, event, row.id, reason, channel ? 'guest' : 'staff')
}
const release = (tx:Db, id:number) => tx.run('UPDATE rest_claims SET active=false WHERE reservation_id=$1 AND active', [id])

async function confirmHeld(tx:Db, ctx:RestaurantContext, row:any, channel:boolean) {
  if (row.state === 'confirmed') throw conflict('This reservation is already confirmed.')
  if (row.state !== 'held') throw conflict('Only a held reservation can be confirmed.')
  const live = await tx.get('SELECT hold_expires_at>now() AS live FROM rest_reservations WHERE id=$1', [row.id])
  if (!live!.live) {
    await expireHolds(tx, ctx)
    throw new Problem(409, 'HOLD_EXPIRED', 'The hold expired before confirmation. Search again.')
  }
  await transition(tx, ctx, row, 'confirmed', 'restaurant.reservation_confirmed', '', ',confirmed_at=now(),hold_expires_at=NULL', channel)
}

// Seats a confirmed or arrived reservation into a Phase 5 dining session. Claims stay active while seated.
async function seat(tx:Db, ctx:RestaurantContext, row:any, waiterId:number|null|undefined, manual?:Manual) {
  if (row.session_id) throw conflict('This reservation is already seated.')
  if (!['confirmed','arrived'].includes(row.state)) throw conflict('Only a confirmed or arrived reservation can be seated.')
  if (waiterId && !await tx.get('SELECT 1 FROM pos_restaurant_staff() WHERE id=$1', [waiterId])) throw missing()
  let tables:number[] = row.tables
  const now = Date.now()
  if (manual) {
    const want = {party:row.party, accessible:row.accessible}
    const inv = await inventory(tx, now - MIN, ms(row.ends_at) + row.buffer_minutes * MIN, row.id)
    const option = manualChoice(inv, manual, Math.min(now, ms(row.starts_at)), Math.max(ms(row.ends_at), now + MIN), want)
    await release(tx, row.id)
    await claim(tx, ctx, row.id, option.tables, Math.min(now, ms(row.starts_at)), Math.max(ms(row.ends_at), now + MIN), row.buffer_minutes)
    await tx.run('UPDATE rest_reservations SET tables=$2,combination_id=$3 WHERE id=$1', [row.id, option.tables, option.combinationId])
    await history(tx, ctx, row.id, row.state, row.state, 'Reallocated at seating: ' + manual.reason, {tables:option.names})
    tables = option.tables
  }
  const rows = await tx.all(`SELECT t.id,t.name,t.active,t.readiness,t.capacity,EXISTS(SELECT 1 FROM rest_assignments a WHERE a.table_id=t.id AND a.ended_at IS NULL) AS busy
    FROM rest_tables t WHERE t.id=ANY($1::int[]) ORDER BY t.capacity DESC,t.id`, [tables])
  const problem = rows.find(t => t.busy) ?? rows.find(t => !t.active || t.readiness !== 'ready')
  if (problem) throw conflict(`${problem.name} is ${problem.busy ? 'still occupied' : 'not ready'}. Choose another table or wait.`)
  const session = await tx.get(`INSERT INTO rest_sessions(mode,guests,waiter_id,opened_by) VALUES('dine-in',$1,$2,$3) RETURNING id`,
    [row.party, waiterId ?? null, ctx.actor.userId])
  await tx.run('INSERT INTO rest_assignments(session_id,table_id,actor) VALUES($1,$2,$3)', [session!.id, rows[0].id, ctx.actor.userId])
  await fact(tx, ctx, 'restaurant.session_opened', session!.id)
  await fact(tx, ctx, 'restaurant.table_assigned', rows[0].id, 'Reservation ' + row.code)
  if (waiterId) await fact(tx, ctx, 'restaurant.waiter_assigned', session!.id)
  await transition(tx, ctx, row, 'seated', 'restaurant.reservation_seated', '',
    `,session_id=${Number(session!.id)},seated_at=now(),arrived_at=coalesce(arrived_at,now())`)
  return {id:row.id as number, sessionId:session!.id as number}
}

// Dining hooks. Called from Phase 5 seating, transfer and departure in the same transaction.
export async function guardWalkIn(tx:Db, tableId:number, sessionId:number|null) {
  const pol = await bookingPolicy(tx)
  const own = sessionId ? (await tx.get('SELECT id FROM rest_reservations WHERE session_id=$1', [sessionId]))?.id ?? null : null
  const hit = await tx.get(`SELECT coalesce(r.code,'maintenance block') AS code,c.kind FROM rest_claims c LEFT JOIN rest_reservations r ON r.id=c.reservation_id
    WHERE c.table_id=$1 AND c.active AND c.reservation_id IS DISTINCT FROM $2::int AND (r.id IS NULL OR r.state<>'held' OR r.hold_expires_at>now())
      AND (r.state='seated' OR c.during && tstzrange(now(),now()+make_interval(mins=>$3),'[)')) LIMIT 1`, [tableId, own, pol.protectMinutes])
  if (hit) throw conflict(hit.kind === 'block' ? 'This table is blocked for maintenance now.' : `This table is protected for reservation ${hit.code}.`)
  return own as number|null
}
export async function moveSeated(tx:Db, ctx:RestaurantContext, reservationId:number, tableId:number) {
  const row = await locked(tx, reservationId)
  const now = Date.now(), end = Math.max(ms(row.ends_at), now + MIN)
  await release(tx, row.id)
  await claim(tx, ctx, row.id, [tableId], now, end, row.buffer_minutes)
  await tx.run('UPDATE rest_reservations SET tables=$2,combination_id=NULL WHERE id=$1', [row.id, [tableId]])
  await history(tx, ctx, row.id, 'seated', 'seated', 'Party moved to another table')
}
export async function completeSeated(tx:Db, ctx:RestaurantContext, sessionId:number) {
  const row:Reservation = await tx.get(`SELECT * FROM rest_reservations WHERE session_id=$1 AND state='seated' FOR UPDATE`, [sessionId])
  if (!row) return
  // Shorten claims to the actual departure; other member tables of a combination need cleaning too.
  await tx.run(`UPDATE rest_claims SET during=tstzrange(lower(during),greatest(now(),lower(during)+interval '1 minute'),'[)')
    WHERE reservation_id=$1 AND active`, [row.id])
  const others = await tx.all(`UPDATE rest_tables t SET readiness='dirty' WHERE id=ANY($1::int[]) AND readiness='ready'
    AND NOT EXISTS(SELECT 1 FROM rest_assignments a WHERE a.table_id=t.id AND a.ended_at IS NULL) RETURNING id`, [row.tables])
  for (const t of others) await fact(tx, ctx, 'restaurant.table_vacated', t.id)
  await transition(tx, ctx, row, 'completed', 'restaurant.reservation_completed', '', ',completed_at=now()')
}
// Future commitments that a configuration change would break.
export async function futureClaims(tx:Db, tableIds:number[], party?:number) {
  return tx.all(`SELECT DISTINCT r.code FROM rest_claims c JOIN rest_reservations r ON r.id=c.reservation_id
    WHERE c.active AND c.table_id=ANY($1::int[]) AND upper(c.during)>now() AND r.state IN ('held','confirmed','arrived')
      AND (r.state<>'held' OR r.hold_expires_at>now()) AND ($2::int IS NULL OR (cardinality(r.tables)=1 AND r.party>$2))
    ORDER BY 1 LIMIT 5`, [tableIds, party ?? null])
}

function wantOf(p:{party:number; accessible:boolean; zoneId?:number|null; kind?:string|null; minutes?:number}):Want {
  return {party:p.party, accessible:p.accessible, zoneId:p.zoneId ?? null, kind:p.kind ?? null, minutes:p.minutes}
}
const strip = <T extends {token?:unknown}>({token:_, ...rest}:T) => rest

export async function availability(tx:Db, ctx:RestaurantContext, p:Input<'REST_AVAILABILITY'>, channel = false) {
  const started = performance.now()
  const want = wantOf(p)
  const pol = await bookingPolicy(tx)
  const minutes = duration(pol, want.party, channel ? undefined : want.minutes)
  const {intervals, closed} = await openIntervals(tx, p.day)
  const service = intervals.filter(i => i.day === p.day)
  const base = {day:p.day, timeZone:ctx.zone ?? 'UTC', policyRevision:pol.revision, closed, considered:0, elapsedMs:0, truncated:false, slots:[] as {start:string; local:string; options:Option[]}[]}
  if (!service.length || want.party > (channel ? pol.channelParty : pol.maxParty))
    return {...base, closed:closed ?? (service.length ? 'Party is larger than this channel accepts.' : 'No opening hours on this day.')}
  const inv = await inventory(tx, Math.min(...service.map(i => i.opens)) - MIN, Math.max(...service.map(i => i.closes)) + pol.bufferMinutes * MIN)
  const fmt = local(base.timeZone), floor = inv.now + (channel ? pol.noticeMinutes : 0) * MIN, horizon = inv.now + pol.horizonDays * 1440 * MIN
  for (const i of service) for (let s = i.opens; s + minutes * MIN <= i.closes; s += pol.slotMinutes * MIN) {
    if (performance.now() - started > BUDGET_MS) { base.truncated = true; break }
    if (s < floor || s > horizon) continue
    base.considered += inv.resources.length
    const options = candidates(inv, s, s + minutes * MIN, want)
    if (options.length) base.slots.push({start:new Date(s).toISOString(), local:fmt.format(s), options:options.slice(0, 3)})
  }
  return {...base, elapsedMs:Math.round((performance.now() - started) * 1000) / 1000}
}

// A lapsed hold reads as expired even before a writer's sweep records it (a failed confirm rolls its sweep back).
const rowSql = `SELECT r.id,r.code,CASE WHEN r.state='held' AND r.hold_expires_at<=now() THEN 'expired' ELSE r.state END AS state,r.version,r.party,r.starts_at AS start,r.ends_at AS "end",to_char(r.starts_at,'HH24:MI') AS local,
  r.guest_name AS "guestName",r.contact_phone AS phone,r.contact_email AS email,r.notes,r.occasion,r.accessible,r.zone_id AS "zoneId",
  r.table_kind AS kind,r.source,r.tables,coalesce((SELECT array_agg(t.name ORDER BY u.o) FROM unnest(r.tables) WITH ORDINALITY u(id,o)
    JOIN rest_tables t ON t.id=u.id),'{}') AS names,r.combination_id AS "combinationId",r.session_id AS "sessionId",
  CASE WHEN r.state='held' THEN r.hold_expires_at END AS "holdExpiresAt",
  (r.state='confirmed' AND now()>r.starts_at+make_interval(mins=>$1)) AS late,(r.state='seated' AND now()>r.ends_at) AS overstay
  FROM rest_reservations r`
function present(ctx:RestaurantContext, r:any) {
  const contact = ctx.grants.includes('reservation.contact')
  const masked = r.phone ? '•••' + String(r.phone).replace(/\D/g, '').slice(-2) : ''
  return {...r, start:iso(r.start), end:iso(r.end), holdExpiresAt:iso(r.holdExpiresAt), phone:contact ? r.phone : masked, email:contact ? r.email : ''}
}
export async function reservations(tx:Db, ctx:RestaurantContext, day:string) {
  const pol = await bookingPolicy(tx)
  const rows = await tx.all(rowSql + ` WHERE r.starts_at>=($2::date)::timestamptz AND r.starts_at<($2::date+1)::timestamptz
    AND (r.state<>'held' OR r.hold_expires_at>now()) ORDER BY r.starts_at,r.id LIMIT 500`, [pol.lateMinutes, day])
  return {day, reservations:rows.map(r => present(ctx, r))}
}
export async function reservation(tx:Db, ctx:RestaurantContext, id:number) {
  const pol = await bookingPolicy(tx)
  const row = await tx.get(rowSql + ' WHERE r.id=$2', [pol.lateMinutes, id])
  if (!row) throw missing()
  const events = await tx.all(`SELECT from_state AS "from",to_state AS "to",at,reason,channel FROM rest_reservation_history
    WHERE reservation_id=$1 ORDER BY id LIMIT 200`, [id])
  const decision = await tx.get(`SELECT mode,chosen,candidates,considered,elapsed_ms::float AS "elapsedMs",truncated FROM rest_allocation_decisions
    WHERE reservation_id=$1 ORDER BY id DESC LIMIT 1`, [id])
  return {...present(ctx, row), history:events.map(e => ({...e, at:iso(e.at)})), decision:decision ?? null}
}
export async function setup(tx:Db, ctx:RestaurantContext) {
  return {timeZone:ctx.zone ?? 'UTC', policy:await bookingPolicy(tx),
    hours:await tx.all(`SELECT weekday,to_char(opens,'HH24:MI') AS opens,to_char(closes,'HH24:MI') AS closes FROM rest_hours ORDER BY weekday,opens`),
    calendar:await tx.all(`SELECT to_char(day,'YYYY-MM-DD') AS day,closed,to_char(opens,'HH24:MI') AS opens,to_char(closes,'HH24:MI') AS closes,reason
      FROM rest_calendar WHERE day>=current_date-1 ORDER BY day LIMIT 366`)}
}
async function quote(tx:Db, party:number, accessible:boolean, joinedBefore:Date|null) {
  const pol = await bookingPolicy(tx)
  const ahead = Number((await tx.get(`SELECT count(*) AS n FROM rest_waitlist WHERE state IN ('waiting','offered') AND ($1::timestamptz IS NULL OR joined_at<$1)`,
    [joinedBefore]))!.n)
  const inv = await inventory(tx, Date.now() - MIN, Date.now() + 12 * 60 * MIN)
  const fitting = inv.resources.filter(r => r.capacity >= party && (!accessible || r.tables.every(t => t.accessible)) && r.tables.every(t => t.active))
  const now = Date.now(), minutes = duration(pol, party)
  let soonest = Infinity
  for (const r of fitting) {
    if (!blocked(inv, r, now, now + minutes * MIN, {party, accessible})) { soonest = 0; break }
    const free = Math.max(...r.tables.map(t => t.openedAt ? ms(t.openedAt) + (duration(pol, t.guests ?? 1) + pol.bufferMinutes) * MIN : now))
    soonest = Math.min(soonest, Math.max(0, Math.round((free - now) / MIN)))
  }
  if (!Number.isFinite(soonest)) soonest = 60
  // A configured estimate, not a prediction: earliest policy-based release plus a margin per party ahead.
  return {position:ahead + 1, quoteMin:soonest, quoteMax:soonest + 15 + 10 * ahead}
}

// Per-principal guards for the booking channel (in-process; the channel principal is one service account).
const windows = new Map<number,{at:number; writes:number; failures:number}>()
export function guardChannel(userId:number, op:string) {
  const now = Date.now(), w = windows.get(userId) ?? {at:now, writes:0, failures:0}
  if (now - w.at >= 60000) Object.assign(w, {at:now, writes:0, failures:0})
  windows.set(userId, w)
  if (w.failures >= 10 || (op !== 'REST_GUEST_AVAILABILITY' && ++w.writes > 30)) throw new Problem(429, 'RATE_LIMIT', 'Too many requests.')
}
function failedLookup(userId:number) {
  const w = windows.get(userId)
  if (w) w.failures++
  return missing()
}
async function byReference(tx:Db, ctx:RestaurantContext, reference:string):Promise<Reservation> {
  const row = await tx.get('SELECT * FROM rest_reservations WHERE token_hash=$1 FOR UPDATE', [digest(reference)])
  if (!row) throw failedLookup(ctx.actor.userId)
  return row
}
const guestView = (ctx:RestaurantContext, r:any) => ({code:r.code, state:r.state, start:iso(r.starts_at)!, local:local(ctx.zone ?? 'UTC').format(ms(r.starts_at)),
  party:r.party, name:r.guest_name})

export const bookingWriters = {
  async REST_BOOKING_POLICY_SAVE(tx:Db, p:Input<'REST_BOOKING_POLICY_SAVE'>, ctx:RestaurantContext) {
    const values = [p.slotMinutes, p.defaultMinutes, p.largeParty, p.largeMinutes, p.bufferMinutes, p.holdMinutes, p.horizonDays, p.noticeMinutes,
      p.lateMinutes, p.noShowMinutes, p.protectMinutes, p.offerMinutes, p.maxParty, p.channelParty, JSON.stringify(p.weights), ctx.actor.userId]
    const cols = 'slot_minutes,default_minutes,large_party,large_minutes,buffer_minutes,hold_minutes,horizon_days,notice_minutes,late_minutes,no_show_minutes,protect_minutes,offer_minutes,max_party,channel_party,weights,updated_by'
    const current = await tx.get('SELECT revision FROM rest_booking_policy FOR UPDATE')
    if ((current?.revision ?? 1) !== p.revision) throw conflict('The booking policy changed. Reload before saving.')
    const row = current
      ? await tx.get(`UPDATE rest_booking_policy SET (${cols},revision,updated_at)=(${values.map((_, i) => '$' + (i + 1)).join(',')},revision+1,now()) RETURNING revision`, values)
      : await tx.get(`INSERT INTO rest_booking_policy(${cols},revision) VALUES(${values.map((_, i) => '$' + (i + 1)).join(',')},2) RETURNING revision`, values)
    await fact(tx, ctx, 'restaurant.booking_configured', row!.revision, 'Policy revision ' + row!.revision)
    return {revision:row!.revision}
  },
  async REST_HOURS_SAVE(tx:Db, p:Input<'REST_HOURS_SAVE'>, ctx:RestaurantContext) {
    await tx.run('DELETE FROM rest_hours')
    for (const h of p.hours) {
      if (h.opens === h.closes) throw invalid('Opening and closing times must differ.')
      await tx.run('INSERT INTO rest_hours(weekday,opens,closes) VALUES($1,$2,$3)', [h.weekday, h.opens, h.closes])
    }
    await fact(tx, ctx, 'restaurant.booking_configured', p.hours.length || 1, 'Weekly hours')
    return {count:p.hours.length}
  },
  async REST_CALENDAR_SAVE(tx:Db, p:Input<'REST_CALENDAR_SAVE'>, ctx:RestaurantContext) {
    if (p.remove) await tx.run('DELETE FROM rest_calendar WHERE day=$1', [p.day])
    else {
      if (p.closed !== (p.opens === null && p.closes === null) || (p.opens && p.opens === p.closes))
        throw invalid('A closed day has no hours; a special day needs different opening and closing times.')
      await tx.run(`INSERT INTO rest_calendar(day,closed,opens,closes,reason) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(tenant_id,branch_id,day) DO UPDATE SET closed=$2,opens=$3,closes=$4,reason=$5`, [p.day, p.closed, p.opens, p.closes, p.reason])
    }
    await fact(tx, ctx, 'restaurant.booking_configured', 1, 'Calendar ' + p.day)
    return {day:p.day}
  },
  async REST_TABLE_BLOCK(tx:Db, p:Input<'REST_TABLE_BLOCK'>, ctx:RestaurantContext) {
    if (!await tx.get('SELECT 1 FROM rest_tables WHERE id=$1', [p.id])) throw missing()
    const start = await instant(tx, p.start), end = await instant(tx, p.end)
    if (+end <= +start) throw invalid('The block must end after it starts.')
    await expireHolds(tx, ctx)
    const clash = await tx.get(`SELECT r.code FROM rest_claims c JOIN rest_reservations r ON r.id=c.reservation_id WHERE c.table_id=$1 AND c.active
      AND c.during && tstzrange($2,$3,'[)') LIMIT 1`, [p.id, start, end])
    if (clash) throw conflict(`Reservation ${clash.code} uses this table then. Move it first.`)
    const row = await tx.get(`INSERT INTO rest_claims(table_id,kind,during,reason,created_by) VALUES($1,'block',tstzrange($2,$3,'[)'),$4,$5) RETURNING id`,
      [p.id, start, end, p.reason, ctx.actor.userId])
    await fact(tx, ctx, 'restaurant.table_blocked', p.id, p.reason)
    return {id:row!.id}
  },
  async REST_RESERVATION_BOOK(tx:Db, p:Input<'REST_RESERVATION_BOOK'>, ctx:RestaurantContext) {
    const walkIn = p.source === 'walk_in'
    const result = await book(tx, ctx, {start:await instant(tx, p.start, p.offset), want:wantOf(p), guest:p.guest, notes:p.notes, occasion:p.occasion,
      source:p.source, hold:p.hold && !walkIn, manual:p.manual, channel:false, walkIn})
    return result.outcome === 'unavailable' ? result : strip(result)
  },
  async REST_RESERVATION_CONFIRM(tx:Db, p:Input<'REST_RESERVATION_CONFIRM'>, ctx:RestaurantContext) {
    const row = await locked(tx, p.id)
    if (row.version !== p.version && row.state !== 'confirmed') throw conflict('This reservation changed. Reload it.')
    await confirmHeld(tx, ctx, row, false)
    return {id:p.id}
  },
  // Rescheduling is all-or-nothing: the new allocation is found while ignoring the reservation's own claims,
  // and the original claims are released only after a valid replacement exists.
  async REST_RESERVATION_MODIFY(tx:Db, p:Input<'REST_RESERVATION_MODIFY'>, ctx:RestaurantContext) {
    await expireHolds(tx, ctx)
    const row = await locked(tx, p.id)
    if (row.version !== p.version) throw conflict('This reservation changed. Reload it.')
    if (!['held','confirmed'].includes(row.state)) throw conflict('Only held or confirmed reservations can be changed.')
    const start = await instant(tx, p.start, p.offset), want = wantOf(p)
    const placed = await place(tx, {start, want, manual:p.manual, ignore:row.id, channel:false})
    if (!placed.ok) return {outcome:'unavailable' as const, reason:placed.reason, alternatives:await alternatives(tx, ctx, +start, want, placed.minutes, row.id), waitlist:false}
    const end = +start + placed.minutes * MIN
    await release(tx, row.id)
    await claim(tx, ctx, row.id, placed.option.tables, +start, end, placed.policy.bufferMinutes)
    const updated = await tx.get(`UPDATE rest_reservations SET version=version+1,party=$2,starts_at=$3,ends_at=$4,buffer_minutes=$5,guest_name=$6,
      contact_phone=$7,contact_email=$8,notes=$9,occasion=$10,accessible=$11,zone_id=$12,table_kind=$13,combination_id=$14,tables=$15,
      policy_revision=$16,reason=$17 WHERE id=$1 RETURNING version,hold_expires_at AS "expiresAt"`,
      [row.id, want.party, start, new Date(end), placed.policy.bufferMinutes, p.guest?.name ?? row.guest_name, p.guest?.phone ?? row.contact_phone,
       p.guest ? p.guest.email ?? '' : row.contact_email, p.notes, p.occasion,
       want.accessible, want.zoneId, want.kind, placed.option.combinationId, placed.option.tables, placed.policy.revision, p.reason])
    await decide(tx, row.id, placed, !!p.manual)
    await history(tx, ctx, row.id, row.state, row.state, p.reason, {from:iso(row.starts_at), to:start.toISOString(), tables:placed.option.names})
    await fact(tx, ctx, 'restaurant.reservation_modified', row.id, p.reason)
    return {outcome:row.state as 'held'|'confirmed', id:row.id as number, code:row.code as string, version:updated!.version as number, start:start.toISOString(),
      end:new Date(end).toISOString(), expiresAt:iso(updated!.expiresAt), tables:placed.option.tables, names:placed.option.names}
  },
  async REST_RESERVATION_CANCEL(tx:Db, p:Input<'REST_RESERVATION_CANCEL'>, ctx:RestaurantContext) {
    const row = await locked(tx, p.id)
    if (row.version !== p.version) throw conflict('This reservation changed. Reload it.')
    if (!['held','confirmed','arrived'].includes(row.state)) throw conflict('This reservation can no longer be cancelled.')
    await release(tx, row.id)
    await transition(tx, ctx, row, 'cancelled', 'restaurant.reservation_cancelled', p.reason, ',cancelled_at=now()')
    return {id:p.id}
  },
  async REST_RESERVATION_ARRIVE(tx:Db, p:Input<'REST_RESERVATION_ARRIVE'>, ctx:RestaurantContext) {
    const row = await locked(tx, p.id)
    if (row.state === 'arrived' || row.state === 'seated') throw conflict('This guest has already checked in.')
    if (row.state !== 'confirmed') throw conflict('Only a confirmed reservation can check in.')
    const late = Math.max(0, Math.floor((Date.now() - ms(row.starts_at)) / MIN))
    const pol = await bookingPolicy(tx)
    await transition(tx, ctx, row, 'arrived', 'restaurant.reservation_arrived', late > pol.lateMinutes ? `Arrived ${late} min late` : '', ',arrived_at=now()')
    return {id:p.id, late:late > pol.lateMinutes, minutesLate:late}
  },
  async REST_RESERVATION_SEAT(tx:Db, p:Input<'REST_RESERVATION_SEAT'>, ctx:RestaurantContext) {
    return seat(tx, ctx, await locked(tx, p.id), p.waiterId, p.manual)
  },
  async REST_RESERVATION_NO_SHOW(tx:Db, p:Input<'REST_RESERVATION_NO_SHOW'>, ctx:RestaurantContext) {
    const row = await locked(tx, p.id)
    if (row.state !== 'confirmed') throw conflict(row.state === 'arrived' ? 'The guest has checked in; a no-show cannot be recorded.' : 'Only a confirmed reservation can be a no-show.')
    const pol = await bookingPolicy(tx)
    if (Date.now() < ms(row.starts_at) + pol.noShowMinutes * MIN) throw conflict(`A no-show can be recorded ${pol.noShowMinutes} minutes after the booked time.`)
    await release(tx, row.id)
    await transition(tx, ctx, row, 'no_show', 'restaurant.reservation_noshow', p.reason, ',no_show_at=now()')
    return {id:p.id}
  },
  async REST_WAITLIST_JOIN(tx:Db, p:Input<'REST_WAITLIST_JOIN'>, ctx:RestaurantContext, source:'staff'|'channel' = 'staff') {
    const estimate = await quote(tx, p.party, p.accessible, null)
    const row = await tx.get(`INSERT INTO rest_waitlist(party,guest_name,contact_phone,notes,accessible,zone_id,state,quote_min,quote_max,created_by,source)
      VALUES($1,$2,$3,$4,$5,$6,'waiting',$7,$8,$9,$10) RETURNING id`, [p.party, p.guest.name, p.guest.phone, p.notes, p.accessible, p.zoneId ?? null,
      estimate.quoteMin, estimate.quoteMax, ctx.actor.userId, source])
    await waitHistory(tx, ctx, row!.id, null, 'waiting', source === 'channel' ? 'Requested by guest' : '')
    await fact(tx, ctx, 'restaurant.waitlist_joined', row!.id, '', source === 'channel' ? 'guest' : 'staff')
    return {id:row!.id as number, ...estimate}
  },
  // Offers a table now as a short hold. Skipping an earlier party that also fits requires an audited reason.
  async REST_WAITLIST_OFFER(tx:Db, p:Input<'REST_WAITLIST_OFFER'>, ctx:RestaurantContext) {
    await expireHolds(tx, ctx)
    const entry = await tx.get('SELECT * FROM rest_waitlist WHERE id=$1 FOR UPDATE', [p.id])
    if (!entry) throw missing()
    if (entry.state !== 'waiting') throw conflict(entry.state === 'offered' ? 'A table is already offered to this party.' : 'This party is no longer waiting.')
    const pol = await bookingPolicy(tx)
    const now = new Date(Math.ceil(Date.now() / MIN) * MIN)
    const want = {party:entry.party, accessible:entry.accessible, zoneId:entry.zone_id}
    const placed = await place(tx, {start:now, want, manual:p.manual, channel:false, walkIn:true})
    if (!placed.ok) return {outcome:'unavailable' as const, reason:placed.reason, alternatives:[], waitlist:true}
    const earlier = await tx.all(`SELECT id,party,accessible FROM rest_waitlist WHERE state='waiting' AND (joined_at,id)<($1,$2) ORDER BY joined_at,id`,
      [entry.joined_at, entry.id])
    const skipped = earlier.find(e => e.party <= placed.option.capacity && (!e.accessible || placed.option.reasons.includes('Accessible seating')))
    if (skipped && !p.override) throw new Problem(409, 'QUEUE_ORDER', 'An earlier waiting party also fits this table. Give a reason to override the queue order.')
    const end = +now + placed.minutes * MIN
    const row = await tx.get(`INSERT INTO rest_reservations(code,state,party,starts_at,ends_at,buffer_minutes,guest_name,contact_phone,accessible,zone_id,
        source,combination_id,tables,hold_expires_at,policy_revision,created_by)
      VALUES($1,'held',$2,$3,$4,$5,$6,$7,$8,$9,'waitlist',$10,$11,now()+make_interval(mins=>$12),$13,$14) RETURNING id,code,version,hold_expires_at AS "expiresAt"`,
      [newCode(), entry.party, now, new Date(end), pol.bufferMinutes, entry.guest_name, entry.contact_phone, entry.accessible, entry.zone_id,
       placed.option.combinationId, placed.option.tables, pol.offerMinutes, pol.revision, ctx.actor.userId])
    await claim(tx, ctx, row!.id, placed.option.tables, +now, end, pol.bufferMinutes)
    await decide(tx, row!.id, placed, !!p.manual)
    await history(tx, ctx, row!.id, null, 'held', 'Waitlist offer' + (p.override ? ' (queue override: ' + p.override + ')' : ''))
    await tx.run(`UPDATE rest_waitlist SET state='offered',reservation_id=$2,offers=offers+1 WHERE id=$1`, [entry.id, row!.id])
    await waitHistory(tx, ctx, entry.id, 'waiting', 'offered', p.override ? 'Queue override: ' + p.override : placed.option.names.join(' + '))
    await fact(tx, ctx, 'restaurant.waitlist_offered', entry.id, p.override ?? '')
    return {outcome:'held' as const, id:row!.id as number, code:row!.code as string, version:row!.version as number, start:now.toISOString(),
      end:new Date(end).toISOString(), expiresAt:iso(row!.expiresAt), tables:placed.option.tables, names:placed.option.names}
  },
  async REST_WAITLIST_ACCEPT(tx:Db, p:Input<'REST_WAITLIST_ACCEPT'>, ctx:RestaurantContext) {
    await expireHolds(tx, ctx)
    const entry = await tx.get('SELECT * FROM rest_waitlist WHERE id=$1 FOR UPDATE', [p.id])
    if (!entry) throw missing()
    if (entry.state !== 'offered' || !entry.reservation_id) throw new Problem(409, 'OFFER_EXPIRED', 'There is no live table offer for this party.')
    const row = await locked(tx, entry.reservation_id)
    await confirmHeld(tx, ctx, row, false)
    const seated = await seat(tx, ctx, await locked(tx, row.id), p.waiterId)
    await tx.run(`UPDATE rest_waitlist SET state='seated',seated_at=now(),ended_at=now() WHERE id=$1`, [entry.id])
    await waitHistory(tx, ctx, entry.id, 'offered', 'seated')
    await fact(tx, ctx, 'restaurant.waitlist_accepted', entry.id)
    return seated
  },
  async REST_WAITLIST_END(tx:Db, p:Input<'REST_WAITLIST_END'>, ctx:RestaurantContext) {
    await expireHolds(tx, ctx)
    const entry = await tx.get('SELECT * FROM rest_waitlist WHERE id=$1 FOR UPDATE', [p.id])
    if (!entry) throw missing()
    if (!['waiting','offered'].includes(entry.state)) throw conflict('This party is no longer waiting.')
    if (p.outcome === 'declined' && entry.state !== 'offered') throw conflict('There is no offer to decline.')
    if (entry.reservation_id) {
      const row = await locked(tx, entry.reservation_id)
      if (row.state === 'held') { await release(tx, row.id); await transition(tx, ctx, row, 'cancelled', 'restaurant.reservation_cancelled', 'Offer ' + p.outcome, ',cancelled_at=now()') }
    }
    const next = p.outcome === 'declined' ? 'waiting' : p.outcome === 'left' ? 'left' : 'cancelled'
    await tx.run(`UPDATE rest_waitlist SET state=$2,reservation_id=NULL,ended_at=CASE WHEN $2='waiting' THEN NULL ELSE now() END WHERE id=$1`, [entry.id, next])
    await waitHistory(tx, ctx, entry.id, entry.state, next, p.reason)
    await fact(tx, ctx, p.outcome === 'declined' ? 'restaurant.waitlist_declined' : 'restaurant.waitlist_ended', entry.id, p.reason)
    return {id:p.id}
  },
  async REST_GUEST_HOLD(tx:Db, p:Input<'REST_GUEST_HOLD'>, ctx:RestaurantContext) {
    const result = await book(tx, ctx, {start:await instant(tx, p.start, p.offset), want:{party:p.party, accessible:p.accessible}, guest:p.guest,
      notes:p.notes, occasion:'', source:'channel', hold:true, channel:true})
    if (result.outcome === 'unavailable') return result
    return {outcome:'held' as const, code:result.code, reference:result.token, expiresAt:result.expiresAt!, start:result.start,
      local:local(ctx.zone ?? 'UTC').format(new Date(result.start!)), party:p.party}
  },
  async REST_GUEST_CONFIRM(tx:Db, p:Input<'REST_GUEST_CONFIRM'>, ctx:RestaurantContext) {
    const row = await byReference(tx, ctx, p.reference)
    await confirmHeld(tx, ctx, row, true)
    return guestView(ctx, {...row, state:'confirmed'})
  },
  async REST_GUEST_CANCEL(tx:Db, p:Input<'REST_GUEST_CANCEL'>, ctx:RestaurantContext) {
    const row = await byReference(tx, ctx, p.reference)
    if (!['held','confirmed'].includes(row.state) || ms(row.starts_at) <= Date.now()) throw conflict('This booking can no longer be cancelled online. Please contact the restaurant.')
    await release(tx, row.id)
    await transition(tx, ctx, row, 'cancelled', 'restaurant.reservation_cancelled', 'Cancelled by guest', ',cancelled_at=now()', true)
    return guestView(ctx, {...row, state:'cancelled'})
  },
  async REST_GUEST_WAITLIST(tx:Db, p:Input<'REST_GUEST_WAITLIST'>, ctx:RestaurantContext) {
    const pol = await bookingPolicy(tx)
    if (p.party > pol.channelParty) throw conflict('Large groups are handled by phone with the restaurant.')
    const {position, quoteMin, quoteMax} = await bookingWriters.REST_WAITLIST_JOIN(tx, {party:p.party, guest:p.guest, accessible:p.accessible, notes:''}, ctx, 'channel')
    return {position, quoteMin, quoteMax}
  }
}

export async function guestAvailability(tx:Db, ctx:RestaurantContext, p:Input<'REST_GUEST_AVAILABILITY'>) {
  const result = await availability(tx, ctx, {day:p.day, party:p.party, accessible:p.accessible}, true)
  return {day:result.day, timeZone:result.timeZone, times:result.slots.map(s => ({start:s.start, local:s.local}))}
}
export async function guestLookup(tx:Db, ctx:RestaurantContext, p:Input<'REST_GUEST_LOOKUP'>) {
  const row = await tx.get('SELECT * FROM rest_reservations WHERE token_hash=$1', [digest(p.reference)])
  if (!row) throw failedLookup(ctx.actor.userId)
  return guestView(ctx, row)
}
export async function waitlist(tx:Db, ctx:RestaurantContext) {
  const contact = ctx.grants.includes('reservation.contact')
  const rows = await tx.all(`SELECT w.id,w.party,w.guest_name AS "guestName",w.contact_phone AS phone,w.notes,w.accessible,w.zone_id AS "zoneId",CASE WHEN w.state='offered' AND r.hold_expires_at<=now() THEN 'waiting' ELSE w.state END AS state,
      w.joined_at AS "joinedAt",floor(extract(epoch FROM coalesce(w.seated_at,w.ended_at,now())-w.joined_at)/60)::int AS waited,w.quote_min AS "quoteMin",
      w.quote_max AS "quoteMax",w.offers,w.reservation_id AS "reservationId",w.source,
      CASE WHEN w.state IN ('waiting','offered') THEN row_number() OVER (PARTITION BY w.state IN ('waiting','offered') ORDER BY w.joined_at,w.id) END::int AS position,
      CASE WHEN w.state='offered' AND r.hold_expires_at>now() THEN r.hold_expires_at END AS "offerExpiresAt",
      coalesce((SELECT array_agg(t.name ORDER BY t.id) FROM rest_tables t WHERE t.id=ANY(r.tables) AND w.state='offered' AND r.hold_expires_at>now()),'{}') AS tables
    FROM rest_waitlist w LEFT JOIN rest_reservations r ON r.id=w.reservation_id
    WHERE w.state IN ('waiting','offered') OR w.joined_at>now()-interval '12 hours' ORDER BY w.state NOT IN ('waiting','offered'),w.joined_at,w.id LIMIT 300`)
  return rows.map(r => ({...r, joinedAt:iso(r.joinedAt), offerExpiresAt:iso(r.offerExpiresAt),
    phone:contact ? r.phone : r.phone ? '•••' + String(r.phone).replace(/\D/g, '').slice(-2) : ''}))
}
