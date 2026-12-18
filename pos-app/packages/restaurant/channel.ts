import { createHash } from 'node:crypto'
import { Problem } from '../contracts/problems'
import { withTx } from '../database/database'
import type { RestaurantContext } from './support'

// Durable booking-channel protection (SF-P7-03). 60-second windows in rest_channel_guard, updated with a
// single atomic upsert per request in its own short transaction, so a rejected or rolled-back command still counts,
// the counters survive an API restart, and every API instance sharing the database sees the same counts.
//
// Two scopes per window:
//  - client: the principal plus a sha256 of the session's device name (set by X-Device at sign-in). Each kiosk or
//    gateway node signs in with its own device name and gets its own budget. No raw name, IP or reference is stored.
//  - principal: a ceiling across all clients of the one channel service account.
//
// Lockout resistance: a booking reference carries 256 random bits, so guessing it is infeasible and the miss budget
// only limits load. A matching reference is therefore always honoured; only further misses become 429.
// Write budgets reset with the window, so abuse can slow the channel for at most one minute, never lock a guest out.
export const channelLimits = {windowSeconds:60, clientWrites:30, principalWrites:120, clientMisses:10, retainWindows:10}
const principalKey = Buffer.alloc(32)
const clientKey = (ctx:RestaurantContext) => createHash('sha256').update('booking-client\0'+(ctx.device ?? 'local')).digest()
const limited = () => new Problem(429, 'RATE_LIMIT', 'Too many requests.')

// One row per (principal, client). A window starts at its first request and lasts windowSeconds; the first request
// after it ends starts a new window. The upsert is atomic, so concurrent requests on any instance count exactly.
const bump = `INSERT INTO rest_channel_guard(principal,client,window_start,writes,failures) VALUES($1,$2,now(),$3,$4)
  ON CONFLICT(tenant_id,branch_id,principal,client) DO UPDATE SET
    window_start=CASE WHEN rest_channel_guard.window_start<=now()-make_interval(secs=>$5) THEN now() ELSE rest_channel_guard.window_start END,
    writes=CASE WHEN rest_channel_guard.window_start<=now()-make_interval(secs=>$5) THEN 0 ELSE rest_channel_guard.writes END+EXCLUDED.writes,
    failures=CASE WHEN rest_channel_guard.window_start<=now()-make_interval(secs=>$5) THEN 0 ELSE rest_channel_guard.failures END+EXCLUDED.failures
  RETURNING writes,failures`

// Counts a request before it runs. Availability searches are reads, limited only by the HTTP limiter.
export async function admitChannel(ctx:RestaurantContext, op:string) {
  if (op === 'REST_GUEST_AVAILABILITY') return
  const {windowSeconds:w, clientWrites, principalWrites, retainWindows} = channelLimits
  const over = await withTx(async tx => {
    const client = await tx.get(bump, [ctx.actor.userId, clientKey(ctx), 1, 0, w])
    const all = await tx.get(bump, [ctx.actor.userId, principalKey, 1, 0, w])
    // Bounded storage: expired windows are removed by ordinary traffic.
    await tx.run('DELETE FROM rest_channel_guard WHERE window_start < now() - make_interval(secs => $1)', [w * retainWindows])
    return client!.writes > clientWrites || all!.writes > principalWrites
  }, 'query')
  if (over) throw limited()
}

// Records a reference miss after its transaction rolled back. Returns the problem the client should see.
export async function recordMiss(ctx:RestaurantContext, miss:Problem) {
  const row = await withTx(tx => tx.get(bump, [ctx.actor.userId, clientKey(ctx), 0, 1, channelLimits.windowSeconds]), 'query')
  return row!.failures > channelLimits.clientMisses ? limited() : miss
}
