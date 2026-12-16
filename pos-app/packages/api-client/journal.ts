import {createHash,randomUUID} from 'node:crypto'
import {open,readFile,rename,unlink} from 'node:fs/promises'
import path from 'node:path'
import {z} from 'zod'
import type {Transport} from './client'
import {routes,type Operation,type Input,type Output} from '../contracts/routes'
import {Problem,invalid} from '../contracts/problems'

const marker=z.strictObject({key:z.uuid(),digest:z.string().regex(/^[a-f0-9]{64}$/)})
// One serialized IPC queue per desktop profile. Never persist credentials or a bill.
export async function recorded<K extends Operation>(directory:string,client:Transport,op:K,body:Input<K>,key:string):Promise<Output<K>>{
  const parsed=routes[op].input.safeParse(body)
  if (!parsed.success || !z.uuid().safeParse(key).success) throw invalid()
  const {data:user}=await client.call('AUTH_SESSION_STATUS',{})
  const file=path.join(directory,'pending-'+(user.activeScope?.branchId??'legacy')+'-'+user.userId+'-'+op+'.json')
  const digest=createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex')
  const raw=await readFile(file,'utf8').catch(error=>{
    if(error.code==='ENOENT') return undefined
    throw error
  })
  if (raw!==undefined) {
    const pending=marker.parse(JSON.parse(raw))
    const {data:prior}=await client.call('RECONCILE',{key:pending.key})
    if (prior.state==='committed') {
      if (pending.digest!==digest) {
        await unlink(file)
        throw new Problem(409,'PREVIOUS_COMMIT','Previous operation completed'+
          (prior.invoiceNumber?' on invoice '+prior.invoiceNumber:'')+'. Review it before continuing.')
      }
      key=pending.key
    } else if (pending.key===key) key=randomUUID()
  }
  const tmp=file+'.'+randomUUID()
  const handle=await open(tmp,'wx',0o600)
  try {
    await handle.writeFile(JSON.stringify({key,digest}))
    await handle.sync()
  } finally {await handle.close()}
  await rename(tmp,file)
  const result=await client.call(op,body,key).catch(async error=>{
    // Leave an ambiguous outcome for reconciliation, even across a restart.
    if (error instanceof Problem && [400,403,404,409,412,413,415,422].includes(error.status))
      await unlink(file)
    throw error
  })
  await unlink(file)
  return result
}
