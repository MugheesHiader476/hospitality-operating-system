import {useState,useEffect,useRef,useId,type ReactNode,type ButtonHTMLAttributes,type InputHTMLAttributes} from 'react'
import {Eye, EyeOff, Sun, Moon, Monitor, X, Flame, ArrowUpDown} from 'lucide-react'

export function Button({variant='primary',className='',...props}:ButtonHTMLAttributes<HTMLButtonElement>&{variant?:'primary'|'quiet'|'danger'|'icon'}){
  return <button type="button" className={'btn '+variant+' '+className} {...props}/>
}
export function Brand(){
  return <div className="brand"><Flame aria-hidden="true" strokeWidth={2.4}/><span>SecureStore<em> POS</em></span></div>
}
export function Theme(){
  const [theme,set]=useState(()=>localStorage.getItem('securestore.appearance')||'dark')
  useEffect(()=>{
    const system=matchMedia('(prefers-color-scheme: dark)')
    const apply=()=>{document.documentElement.dataset.theme=theme==='system'?(system.matches?'dark':'light'):theme}
    apply()
    localStorage.setItem('securestore.appearance',theme)
    system.addEventListener('change',apply)
    return ()=>system.removeEventListener('change',apply)
  },[theme])
  return <div role="group" aria-label="Appearance" className="themes">{([['dark',Moon],['light',Sun],['system',Monitor]] as const).map(([id,Icon])=>
    <Button key={id} variant="icon" title={id+' theme'} aria-label={id+' theme'} aria-pressed={theme===id} onClick={()=>set(id)}><Icon size={17}/></Button>)}</div>
}
export function Field({label,...props}:InputHTMLAttributes<HTMLInputElement>&{label:string}){
  const id=useId()
  const [show,toggle]=useState(false)
  const secret=props.type==='password'
  return <div className="field"><label htmlFor={id}>{label}</label><div><input id={id} {...props} type={secret&&show?'text':props.type}/>
    {secret&&<Button variant="icon" aria-label={(show?'Hide ':'Show ')+label} aria-pressed={show} onClick={()=>toggle(!show)}>{show?<EyeOff/>:<Eye/>}</Button>}</div></div>
}
export function Dialog({title,children,close,drawer=false}:{title:string;children:ReactNode;close:()=>void;drawer?:boolean}){
  const box=useRef<HTMLDialogElement>(null)
  const heading=useId()
  useEffect(()=>{const el=box.current!;el.showModal();return ()=>el.close()},[])
  return <dialog ref={box} className={drawer?'drawer':''} onCancel={close} aria-labelledby={heading}>
    <header><h2 id={heading}>{title}</h2><Button variant="icon" aria-label="Dismiss" onClick={close}><X/></Button></header>
    {children}
  </dialog>
}
export function Confirm({title,children,action,cancel,confirm}:{title:string;children:ReactNode;action:string;cancel:()=>void;confirm:()=>void}){
  return <Dialog title={title} close={cancel}><div className="confirm">{children}</div><footer><Button variant="quiet" onClick={cancel}>Cancel</Button><Button onClick={confirm}>{action}</Button></footer></Dialog>
}
export function DataGrid({headers,rows,caption}:{headers:string[];rows:(string|number)[][];caption:string}){
  const [q,search]=useState('')
  const [page,go]=useState(0)
  const [order,sort]=useState({col:-1,asc:true})
  const data=rows.filter(r=>r.join(' ').toLowerCase().includes(q.toLowerCase()))
  if(order.col>=0)data.sort((a,b)=>String(a[order.col]).localeCompare(String(b[order.col]),undefined,{numeric:true})*(order.asc?1:-1))
  const last=Math.max(0,Math.ceil(data.length/12)-1),current=Math.min(page,last)
  return <section className="panel gridview"><header><h2>{caption}</h2><input type="search" placeholder="Filter records" aria-label={'Filter '+caption} value={q} onChange={e=>{search(e.target.value);go(0)}}/></header>
  <div className="scrolltable" tabIndex={0} role="region" aria-label={caption}><table aria-label={caption}><thead><tr>{headers.map((h,i)=>
    <th key={h} scope="col" aria-sort={order.col===i?order.asc?'ascending':'descending':'none'}><button onClick={()=>{sort({col:i,asc:i!==order.col||!order.asc});go(0)}}>{h} <ArrowUpDown size={12}/></button></th>)}</tr></thead>
    <tbody>{data.slice(current*12,current*12+12).map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table>
    {!data.length&&<p className="empty">No matching records</p>}</div>
    <footer><span>{data.length} records</span><Button variant="quiet" disabled={!current} onClick={()=>go(current-1)}>Previous</Button>{current+1} / {last+1}<Button variant="quiet" disabled={current===last} onClick={()=>go(current+1)}>Next</Button></footer></section>
}
