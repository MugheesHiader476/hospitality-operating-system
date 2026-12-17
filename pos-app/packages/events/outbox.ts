import {createHash,randomUUID} from 'node:crypto'
import {z} from 'zod'
import {restaurantEventTypes} from '../restaurant/support'
import {execution} from '../database/context'
import {get,run,withTx,all,control,type Db} from '../database/database'

const id=z.number().int().positive()
const money=z.string().regex(/^\d+$/)
const envelope=z.strictObject({
  id:z.uuid(),version:z.literal(1),scope:z.literal('local'),tenantId:id,branchId:id,sequence:id,entity:z.string().max(32),
  entityId:z.string().min(1).max(64),actor:id.nullable(),correlation:z.uuid(),source:z.enum(['api','legacy','internal']),
  occurredAt:z.iso.datetime()
})
export const event=z.union([
  envelope.extend({type:z.enum(restaurantEventTypes),payload:z.strictObject({zone:z.string().max(64),provenance:z.enum(['staff','guest'])})}),
  envelope.extend({type:z.enum(['product.created','product.updated','product.activated','product.deactivated',
    'settings.updated','user.created','user.updated','device.registered','device.revoked','access.changed','customer.repayment_recorded']),payload:z.strictObject({auditId:id})}),
  envelope.extend({type:z.enum(['sale.finalized','sale.voided']),payload:z.strictObject({auditId:id,currency:z.literal('PKR'),netMinor:money})}),
  envelope.extend({type:z.literal('payment.allocated'),payload:z.strictObject({saleId:id,minor:money,currency:z.literal('PKR')})}),
  envelope.extend({type:z.literal('stock.moved'),payload:z.strictObject({movementId:id,delta:z.number().int(),remaining:z.number().int().nonnegative()})})
])
export type Fact=z.infer<typeof event>
export async function consume(consumer:string,input:unknown,apply:(tx:Db,value:Fact)=>Promise<void>){
  const fact=event.parse(input)
  const ctx=execution.getStore()
  if(fact.branchId!==ctx?.branchId||fact.tenantId!==ctx?.tenantId)throw Error('Event scope mismatch')
  const hash=createHash('sha256').update(JSON.stringify(fact)).digest('hex')
  return withTx(async tx=>{
    const inserted=await tx.run('INSERT INTO pos_inbox(consumer,event_id,digest) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[consumer,fact.id,hash])
    if (!inserted.rowCount) {
      const prior=await tx.get('SELECT digest FROM pos_inbox WHERE consumer=$1 AND event_id=$2',[consumer,fact.id])
      if (prior?.digest!==hash) throw new Error('Event content mismatch')
      return false
    }
    await apply(tx,fact)
    return true
  })
}

// Only the first unresolved sequence may be leased. A dead letter stalls the stream
// for review. Delivery occurs outside the database transaction and may repeat.
export async function lease(){
  const key=randomUUID()
  return get(`UPDATE pos_outbox SET lease=$1,available_at=clock_timestamp()+interval '15 seconds',
    attempts=attempts+1 WHERE seq=(SELECT min(seq) FROM pos_outbox WHERE published_at IS NULL)
    AND published_at IS NULL AND failed_at IS NULL AND available_at<=clock_timestamp()
    RETURNING lease,attempts,event_id AS id,kind AS type,schema_version AS version,'local' AS scope,
      tenant_id AS "tenantId",branch_id AS "branchId",seq AS sequence,entity,entity_id AS "entityId",actor,correlation,origin AS source,occurred_at AS "occurredAt",payload`,[key])
}
export async function publishNext(deliver:(value:Fact)=>Promise<void>) {
  const row=await lease()
  if (!row) return false
  const {lease:key,attempts,...body}=row
  try {
    const fact=event.parse(body)
    await deliver(fact)
    await run('UPDATE pos_outbox SET published_at=clock_timestamp(),lease=NULL WHERE seq=$1 AND lease=$2',[row.sequence,key])
    return true
  } catch {
    const delay=Math.min(60,2**Math.min(6,attempts-1)) + Math.random()
    await run(`UPDATE pos_outbox SET lease=NULL,available_at=now()+$3*interval '1 second',
      failed_at=CASE WHEN attempts>=8 THEN now() END WHERE seq=$1 AND lease=$2`,[row.sequence,key,delay])
    return false
  }
}
export function startWorker(deliver:(value:Fact)=>Promise<void>,error:()=>void) {
  let stopped=false
  let timer:NodeJS.Timeout
  let active:Promise<void>
  const tick=async()=>{
    try {
      const branches=await control(()=>all('SELECT tenant_id,branch_id FROM branches ORDER BY branch_id'))
      for(const row of branches){
        if(stopped)break
        await execution.run({scope:'local',control:true,source:'api',correlation:randomUUID(),grants:[],
          tenantId:row.tenant_id,branchId:row.branch_id},async()=>{
          for(let i=0;i<50 && !stopped;i++) if (!await publishNext(deliver))break
        })
      }
    } catch {error()}
    if (!stopped) timer=setTimeout(()=>{active=tick()},100)
  }
  active=tick()
  return async()=>{stopped=true;clearTimeout(timer);await active}
}
