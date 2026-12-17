import type { Db } from '../database/database'
import { PublicError } from '../utils/safeErrors'

export async function nextInvoice(tx:Db, series:string, branchScoped:boolean) {
  if (!/^[A-Za-z0-9-]{1,12}$/.test(series)) throw new PublicError('Invalid invoice series.')
  const day=await tx.get("SELECT to_char(current_date,'YYYYMMDD') AS stamp")
  const prefix=series+'-'+day!.stamp+'-'
  const scope=branchScoped?'tenant_id,branch_id,':''
  const counter=await tx.get('UPDATE invoice_counters SET last_number=last_number+1 WHERE prefix=$1 RETURNING last_number',[prefix]) ??
    await tx.get(`INSERT INTO invoice_counters(prefix,last_number)
      SELECT $1,coalesce(max(substring(invoicenumber FROM length($1)+1)::bigint),0)+1
      FROM sales WHERE starts_with(invoicenumber,$1) AND substring(invoicenumber FROM length($1)+1) ~ '^[0-9]+$'
      ON CONFLICT(${scope}prefix) DO UPDATE SET last_number=invoice_counters.last_number+1 RETURNING last_number`,[prefix])
  return prefix+String(counter!.last_number).padStart(6,'0')
}
