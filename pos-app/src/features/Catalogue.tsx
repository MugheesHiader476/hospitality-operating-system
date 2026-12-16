import {useState} from 'react'
import {PackageOpen,Plus,ChevronRight,ChevronLeft} from 'lucide-react'
import {Button} from '../design/primitives'
import {currency} from '../pages/Receipt'
import type {CartLine} from '../pages/POSPage'
type Listing=Omit<CartLine,'quantity'>
export function Catalogue({products,add,loading,manage}:{products:Listing[];add:(p:Listing)=>void;loading:boolean;manage?:(()=>void)}){
  const [category,filter]=useState('')
  const [page,change]=useState(0)
  const groups=[...new Set(products.map(p=>p.category))]
  const visible=category?products.filter(p=>p.category===category):products
  const last=Math.max(0,Math.ceil(visible.length/24)-1)
  const index=Math.min(page,last)
  return <>
    <div className="segments" role="group" aria-label="Product categories">
      {['',...groups].map(group=><button key={group} aria-pressed={group===category} onClick={()=>{filter(group);change(0)}}>{group||'All products'}</button>)}
    </div>
    <div className="row"><span className="meta">{visible.length} listings</span>
      {manage&&<button className="link" onClick={manage}>Manage products <ChevronRight size={15}/></button>}</div>
    {loading&&!products.length?<div className="skeleton" role="status">Loading products…</div>:!visible.length?<div className="empty"><PackageOpen className="mx-auto mb-4" size={38}/>No products in this selection.</div>:
    <div className="listings">{visible.slice(index*24,index*24+24).map(p=>
      <button key={p.id} onClick={()=>add(p)} disabled={!p.stock}>
        <span className="meta">{p.category}</span><strong>{p.name}</strong><small>{p.brand}</small>
        <span className="price">{currency.format(p.price)}<Plus size={18}/></span><small>{p.stock?p.stock+' in stock':'Sold out'}</small>
      </button>)}</div>}
    {last>0&&<div className="row"><Button variant="icon" disabled={!index} aria-label="Previous products" onClick={()=>change(index-1)}><ChevronLeft/></Button>{index+1} / {last+1}
      <Button variant="icon" disabled={index===last} aria-label="Next products" onClick={()=>change(index+1)}><ChevronRight/></Button></div>}
  </>
}
