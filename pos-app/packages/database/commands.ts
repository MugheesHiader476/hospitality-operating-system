import { createHash } from 'node:crypto'
import { withTx, type Db } from './database'
import {execution} from './context'
import { PublicError } from '../utils/safeErrors'

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key,v]) => [key,canonical(v)]))
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new PublicError('Invalid number.')
  return value
}

// A transaction-scoped lock makes a lost-response retry wait for the original receipt.
export async function command<T>(kind: string, actor: number, key: string, payload: unknown,
  work: (tx: Db) => Promise<T>): Promise<T> {
  if (typeof key !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(key))
    throw new PublicError('A valid operation ID is required.')
  const digest = createHash('sha256').update(JSON.stringify(canonical(payload))).digest('hex')
  return withTx(async tx => {
    const ctx=execution.getStore()
    if(ctx?.branchId){
      const permission:Record<string,string>={sale:'sales.create',void:'sales.void',repay:'accounts.repay',stock:'stock.adjust'}
      if(ctx.actor?.userId!==actor||!ctx.grants.includes(permission[kind])) throw new PublicError('Permission denied.')
    } else {
    const user = await tx.get(`SELECT r.rolename FROM users u JOIN roles r USING(roleid)
      WHERE u.userid=$1 AND u.status='Active' FOR SHARE OF u`,[actor])
    if (!user || (user.rolename !== 'Admin' && !(kind==='sale' && user.rolename==='Cashier')))
      throw new PublicError('Permission denied.')
    }
    await tx.get('SELECT pg_advisory_xact_lock(hashtextextended($1,1))',[ctx?.branchId?ctx.branchId+':'+key:key])
    const prior = await tx.get('SELECT * FROM command_receipts WHERE operation_id=$1',[key])
    if (prior) {
      if (prior.kind !== kind || prior.actor !== actor || prior.digest !== digest)
        throw new PublicError('Operation ID already used with different details.')
      return prior.outcome as T
    }
    const outcome = await work(tx)
    const stored = await tx.get('INSERT INTO command_receipts(operation_id,kind,actor,digest,outcome) VALUES($1,$2,$3,$4,$5) RETURNING outcome',
      [key,kind,actor,digest,JSON.stringify(outcome ?? null)])
    return stored!.outcome as T
  })
}
