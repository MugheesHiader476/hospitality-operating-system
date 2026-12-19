import {useState, useEffect,type ReactNode} from 'react'
import {ArrowUp,ArrowDown,PanelLeft,MapPin,Menu,LogOut,ShieldCheck,WifiOff,Check,ChevronDown, X, type LucideIcon} from 'lucide-react'
import type {User} from '../../shared/types'
import {Brand,Button,Theme} from '../design/primitives'

type Destination={id:string;label:string;icon:LucideIcon}
export function Shell({user,nav,active,onSelect,onLogout,onSwitch,locked,scroll,clock,children,browser=false}:{
  browser?:boolean;user:User;nav:Destination[];active:string;onSelect:(id:string)=>void;onLogout:()=>void
  onSwitch:(branch:number)=>void;locked:boolean;scroll:(dir:'up'|'down')=>void;clock:Date;children:ReactNode
}){
  const [compact,toggle]=useState(false)
  const [open,menu]=useState(false)
  const [online,status]=useState<boolean|null>(null)
  const [events,setEvents]=useState('checking')
  useEffect(()=>{
    if(!browser)return
    setEvents(document.documentElement.dataset.posEvents??'checking')
    const update=(e:Event)=>setEvents((e as CustomEvent<string>).detail)
    window.addEventListener('pos:connection',update)
    return ()=>window.removeEventListener('pos:connection',update)
  },[browser])
  useEffect(()=>{
    let live=true
    const check=async()=>{try{const result=await window.api?.getSessionStatus?.();if(live)status(!!result?.success)}catch{if(live)status(false)}}
    void check()
    const timer=window.setInterval(check,15000)
    return ()=>{live=false;clearInterval(timer)}
  },[])
  const scope=user.activeScope
  const label=nav.find(x=>x.id===active)?.label??'Workspace'
  function select(id:string){menu(false);onSelect(id)}
  return <>
    {open&&<button aria-label="Close menu" className="veil" onClick={()=>menu(false)}/>}
    <aside className={'side no-print'+(compact?' compact':'')+(open?' expanded':'')} onKeyDown={e=>{if(e.key==='Escape')menu(false)}}>
      <Brand/>
      <nav aria-label="Workspace">{nav.map(({icon:Icon,id,label:link})=><button key={id} title={link} aria-label={link} aria-current={active===id?'page':undefined} onClick={()=>select(id)}><Icon size={19}/><span>{link}</span></button>)}</nav>
      <button className="collapse" aria-label="Collapse sidebar" aria-pressed={compact} onClick={()=>toggle(!compact)}><PanelLeft size={19}/><span>Collapse</span></button>
      <button aria-label="Sign out" title="Sign out" onClick={onLogout} disabled={locked}><LogOut size={19}/><span>Sign out</span></button>
    </aside>
    <main className="work">
      <header className="topline no-print">
        <Button variant="icon" className="mobile" aria-label="Navigation" aria-expanded={open} onClick={()=>menu(!open)}>{open?<X/>:<Menu/>}</Button>
        <div className="place"><MapPin size={17}/>{user.scopes&&user.scopes.length>1?
          <select aria-label="Business and branch" disabled={locked} value={scope?.branchId} onChange={e=>onSwitch(Number(e.target.value))}>
            {user.scopes.map(s=><option key={s.branchId} value={s.branchId}>{s.business} · {s.branch}</option>)}
          </select>:<span>{scope?scope.business+' · '+scope.branch:'Local installation'}</span>}
        </div>
        <span role="status" className={'network '+(online===false?'error':'')}>{online===false?<><WifiOff size={16}/>Offline</>:online?<><Check size={16}/>{scope?(browser&&events==='live'?'Live':'Connected'):'Local'}</>:'Checking…'}</span>
        <Theme/>
        <details className="person" onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.open=false}} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}}>
          <summary title="Account menu"><b>{user.fullName.split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase()}</b>
            <span>{user.fullName}<small>{scope?.role??user.roleName}</small></span><ChevronDown size={14}/></summary>
          <div className="panel"><button onClick={e=>{e.currentTarget.closest('details')!.open=false;select('account')}}><ShieldCheck/>Account settings</button><button onClick={onLogout} disabled={locked}><LogOut/>Sign out</button></div>
        </details>
      </header>
      <div className="titlebar no-print"><h1>{label}</h1><span className="meta">{clock.toLocaleString('en-GB',{timeZone:scope?.zone,weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</span>
        <Button variant="icon" title="Scroll up" aria-label="Scroll up" onClick={()=>scroll('up')}><ArrowUp/></Button>
        <Button variant="icon" title="Scroll down" aria-label="Scroll down" onClick={()=>scroll('down')}><ArrowDown/></Button></div>
      {online===false&&<p className="offline" role="alert">Connection lost. Data may be stale. Check the original invoice before retrying a sale.</p>}
      {browser&&online!==false&&events==='reconnecting'&&<p className="offline" role="status">Live updates reconnecting. Refresh the active screen before acting on changes.</p>}
      {children}
    </main></>
}
