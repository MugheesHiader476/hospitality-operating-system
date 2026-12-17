import { cents, maxCents, rate, totals } from '../../shared/money'
import type { Db } from '../database/database'
import type { RestaurantInput as Input } from '../contracts/restaurant'
import { nextInvoice } from '../pos-core/invoice'
import { session } from './dining'
import { conflict, fact, invalid, missing, money, requireGrant, type RestaurantContext } from './support'

// Largest remainder apportions whole minor units while preserving the total.
export function allocate(amount:number,weights:number[]) {
  const total=weights.reduce((sum,value)=>sum+BigInt(value),0n)
  if (!amount || !total) return weights.map(()=>0)
  const shares=weights.map((weight,index)=>{
    const numerator=BigInt(amount)*BigInt(weight)
    return {index,minor:Number(numerator/total),remainder:numerator%total}
  })
  const left=amount-shares.reduce((sum,share)=>sum+share.minor,0)
  const sorted=[...shares].sort((a,b)=>a.remainder===b.remainder?a.index-b.index:a.remainder>b.remainder?-1:1)
  for (const share of sorted.slice(0,left)) share.minor++
  return shares.map(share=>share.minor)
}

async function billDetail(tx:Db,id:number) {
  const bill=await tx.get(`SELECT b.id,b.session_id AS "sessionId",b.sale_id AS "saleId",s.invoicenumber AS invoice,
    s.subtotal,s.discountamount AS discount,s.taxamount AS tax,s.nettotal AS total,
    s.paidamount-s.changeamount AS paid,s.changeamount AS change,s.nettotal-s.paidamount+s.changeamount AS due
    FROM rest_bills b JOIN sales s ON s.saleid=b.sale_id WHERE b.id=$1 AND NOT s.isvoided`,[id])
  if (!bill) throw missing()
  return {...bill,saleId:Number(bill.saleId),
    items:await tx.all(`SELECT l.id,l.name,l.unit_price/100.0 AS price,bl.discount/100.0 AS discount,bl.tax/100.0 AS tax,bl.total/100.0 AS total
      FROM rest_bill_lines bl JOIN rest_order_lines l ON l.id=bl.line_id WHERE bl.bill_id=$1 ORDER BY l.id`,[id]),
    payments:await tx.all('SELECT amount,paymentdate AS at FROM payments WHERE saleid=$1 ORDER BY paymentid',[bill.saleId])}
}
export async function bills(tx:Db,ctx:RestaurantContext,id:number) {
  if (!ctx.grants.includes('bill.issue')) requireGrant(ctx,'bill.pay')
  await session(tx,ctx,id)
  const records=await tx.all('SELECT id FROM rest_bills WHERE session_id=$1 ORDER BY id LIMIT 200',[id])
  return Promise.all(records.map(row=>billDetail(tx,row.id)))
}

async function quotation(tx:Db,ctx:RestaurantContext,p:Input<'REST_BILL_ISSUE'>, lock=true) {
  const visit=await session(tx,ctx,p.id)
  if (visit.closed_at) throw conflict('Session is closed.')
  if (p.lines) {
    requireGrant(ctx,'bill.split')
    if (new Set(p.lines).size!==p.lines.length) throw invalid('Select each item only once.')
  }
  const lines=await tx.all(`SELECT l.id,l.name,l.unit_price,l.unit_cost FROM rest_order_lines l JOIN rest_orders o ON o.id=l.order_id
    WHERE o.session_id=$1 AND l.status='served' AND ($2::int[] IS NULL OR l.id=ANY($2))
      AND NOT EXISTS (SELECT 1 FROM rest_bill_lines WHERE line_id=l.id) ORDER BY l.id LIMIT 201`,[p.id,p.lines??null])
  if (!lines.length || (p.lines && lines.length!==p.lines.length)) throw conflict('Select unbilled, served items.')
  if (lines.length>200) throw conflict('Use item splits for more than 200 served items.')
  const subtotal=lines.reduce((total,l)=>total+l.unit_price,0)
  const settings=await tx.all('SELECT settingkey,settingvalue FROM settings ORDER BY settingkey'+(lock?' FOR SHARE':''))
  const config:Record<string,string>=Object.fromEntries(settings.map(row=>[row.settingkey,row.settingvalue]))
  const discount=rate(p.discount??0)
  const limit=rate(Number(config[ctx.grants.includes('discount.override')?'AdminMaxDiscountPercent':'CashierMaxDiscountPercent']))
  if (discount>limit) throw invalid('Discount exceeds your configured limit.')
  const tax=rate(Number(config.TaxPercent))
  if (subtotal>maxCents) throw invalid('Bill total exceeds the supported amount.')
  const amounts=totals(subtotal,discount,tax)
  const shares=allocate(amounts.discount,lines.map(l=>l.unit_price))
  const taxes=allocate(amounts.tax,lines.map((l,i)=>l.unit_price-shares[i]))
  return {lines,subtotal,rate:discount,series:config.InvoicePrefix,amounts,shares,taxes}
}

export async function billQuote(tx:Db,ctx:RestaurantContext,p:Input<'REST_BILL_QUOTE'>) {
  const q=await quotation(tx,ctx,p,false)
  return {subtotal:money(q.subtotal),discount:money(q.amounts.discount),tax:money(q.amounts.tax),total:money(q.amounts.net),
    items:q.lines.map((l,i)=>({id:l.id,name:l.name,price:money(l.unit_price),discount:money(q.shares[i]),
      tax:money(q.taxes[i]),total:money(l.unit_price-q.shares[i]+q.taxes[i])}))}
}

export const billWriters = {
  async REST_BILL_ISSUE(tx:Db,p:Input<'REST_BILL_ISSUE'>,ctx:RestaurantContext) {
    const q=await quotation(tx,ctx,p)
    if (p.expectedTotal!==undefined && cents(p.expectedTotal)!==q.amounts.net) throw conflict('Bill changed. Review the new total.')
    const invoice=await nextInvoice(tx,q.series,true)
    const sale=await tx.get(`INSERT INTO sales(invoicenumber,userid,subtotal,discountamount,discountpercent,taxamount,nettotal,paidamount,
      changeamount,paymentstatus) VALUES($1,$2,$3,$4,$5,$6,$7,0,0,$8) RETURNING saleid`,[
      invoice,ctx.actor.userId,money(q.subtotal),money(q.amounts.discount),money(q.rate),money(q.amounts.tax),money(q.amounts.net),
      q.amounts.net?'Pending':'Completed'])
    const saleId=sale!.saleid
    const bill=await tx.get('INSERT INTO rest_bills(session_id,sale_id) VALUES($1,$2) RETURNING id',[p.id,saleId])
    const id=bill!.id
    for (const [i,line] of q.lines.entries()) {
      const net=line.unit_price-q.shares[i]
      await tx.run('INSERT INTO rest_bill_lines(bill_id,line_id,discount,tax,total) VALUES($1,$2,$3,$4,$5)',
        [id,line.id,q.shares[i],q.taxes[i],net+q.taxes[i]])
      await tx.run(`INSERT INTO saleitems(saleid,restaurant_line_id,productname,quantity,unitprice,unitcost,linediscount,linetotal)
        VALUES($1,$2,$3,1,$4,$5,$6,$7)`,[saleId,line.id,line.name,money(line.unit_price),money(line.unit_cost),money(q.shares[i]),money(net)])
    }
    await fact(tx,ctx,p.lines?'restaurant.bill_split':'restaurant.bill_issued',id)
    if (!q.amounts.net) {
      await fact(tx,ctx,'restaurant.bill_settled',id)
    }
    return {id}
  },
  async REST_PAYMENT(tx:Db,p:Input<'REST_PAYMENT'>,ctx:RestaurantContext) {
    const bill=await billDetail(tx,p.id)
    const row=await tx.get("SELECT paidamount,nettotal FROM sales WHERE saleid=$1 AND paymentstatus='Pending' AND NOT isvoided FOR UPDATE",[bill.saleId])
    if (!row) throw conflict('This bill is already settled.')
    const previous=cents(row.paidamount)
    const remaining=cents(row.nettotal)-previous
    if (remaining!==cents(p.expectedDue)) throw conflict('Balance changed. Review the bill before accepting cash.')
    const tender=cents(p.tender)
    const collected=Math.min(remaining,tender)
    const change=tender-collected
    if (previous+tender>maxCents) throw invalid('Tender exceeds the supported amount.')
    await tx.run("INSERT INTO payments(saleid,paymentmethod,amount) VALUES($1,'Cash',$2)",[bill.saleId,money(collected)])
    await tx.run('UPDATE sales SET paidamount=$2,changeamount=$3,paymentstatus=$4 WHERE saleid=$1',
      [bill.saleId,money(previous+tender),money(change),collected===remaining?'Completed':'Pending'])
    await fact(tx,ctx,'restaurant.payment_recorded',p.id)
    if (collected===remaining) await fact(tx,ctx,'restaurant.bill_settled',p.id)
    return billDetail(tx,p.id)
  }
}

export async function report(tx:Db) {
  const stats=await tx.get(`SELECT
    (SELECT count(*) FROM rest_sessions WHERE closed_at IS NULL) AS "activeSessions",
    (SELECT count(*) FROM rest_orders WHERE submitted_at IS NOT NULL) AS orders,
    (SELECT count(*) FROM rest_bills b JOIN sales s ON s.saleid=b.sale_id WHERE s.paymentstatus='Pending') AS "unpaidBills",
    (SELECT coalesce(sum(p.amount),0) FROM rest_bills b JOIN payments p ON p.saleid=b.sale_id) AS collected,
    coalesce(sum(s.nettotal) FILTER (WHERE d.mode='dine-in' AND s.paymentstatus='Completed'),0) AS "dineIn",
    coalesce(sum(s.nettotal) FILTER (WHERE d.mode='takeaway' AND s.paymentstatus='Completed'),0) AS takeaway,
    (SELECT count(*) FROM rest_ingredients WHERE active AND on_hand-reserved<=minimum) AS "lowStock",
    (SELECT round(avg(extract(epoch FROM (departed_at-opened_at)))/60,2) FROM rest_sessions WHERE mode='dine-in' AND departed_at IS NOT NULL) AS "diningMinutes",
    (SELECT round(avg(extract(epoch FROM (ready_at-started_at)))/60,2) FROM rest_order_lines WHERE ready_at IS NOT NULL) AS "prepMinutes",
    (SELECT round(avg(extract(epoch FROM (served_at-collected_at)))/60,2) FROM rest_order_lines WHERE served_at IS NOT NULL) AS "servedMinutes",
    (SELECT count(*) FROM rest_movements WHERE kind IN ('waste','prepared_waste')) AS waste
    FROM rest_bills b JOIN rest_sessions d ON d.id=b.session_id JOIN sales s ON s.saleid=b.sale_id WHERE NOT s.isvoided`)
  return {...stats,items:await tx.all(`SELECT l.name,count(*) AS units,sum(bl.total)/100.0 AS sales FROM rest_bill_lines bl
    JOIN rest_order_lines l ON l.id=bl.line_id JOIN rest_bills b ON b.id=bl.bill_id JOIN sales s ON s.saleid=b.sale_id
    WHERE NOT s.isvoided AND s.paymentstatus='Completed' GROUP BY l.item_id,l.name ORDER BY units DESC,l.name LIMIT 30`)}
}
