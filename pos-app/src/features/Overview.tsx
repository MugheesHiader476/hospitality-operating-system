import type {DashboardData} from '../../shared/types'
import {currency} from '../pages/Receipt'
import {DataGrid} from '../design/primitives'

export function Bars({rows,label}:{rows:{title:string;value:number}[];label:string}){
  const peak=Math.max(1,...rows.map(x=>Math.abs(x.value)))
  return <figure className="bars"><figcaption>{label}</figcaption>
    {!rows.length?<p className="empty">No sales in this period</p>:rows.map(({title,value},i)=>
      <div key={i}><span>{title}</span><meter aria-label={title} min={0} max={peak} value={Math.abs(value)}/><b>{currency.format(value)}</b></div>)}
  </figure>
}
export function Overview({data,loading}:{data:DashboardData|null;loading:boolean}){
  if(loading&&!data)return <div role="status" className="skeleton">Loading branch totals…</div>
  if(!data)return <p className="empty" role="alert">Branch totals are unavailable.</p>
  return <section className="overview">
    <div className="score"><p className="eyebrow">Net sales today</p><h2 className="display">{currency.format(data.todayNetSales)}</h2><p>{data.todayTransactions} transactions</p>
      <dl>{[['Collected',currency.format(data.todayRevenue)],['Outstanding',currency.format(data.todayOutstanding)],['Products',data.totalProducts],['Low stock',data.lowStockCount]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div>
    <div className="panel"><Bars label="Recent invoices" rows={data.recentSales.slice(0,6).map(s=>({title:s.invoiceNumber,value:s.netTotal}))}/></div>
    <DataGrid caption="Recent transactions" headers={['Invoice','Cashier','Net total']} rows={data.recentSales.map(s=>[s.invoiceNumber,s.cashierName,currency.format(s.netTotal)])}/>
    <DataGrid caption="Low stock" headers={['Product','Category','Remaining']} rows={data.lowStockItems.map(p=>[p.productName,p.categoryName,p.stockQuantity])}/>
  </section>
}
