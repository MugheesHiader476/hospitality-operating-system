import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {Brand,Button,Theme,Field,Dialog,DataGrid} from '../src/design/primitives'
import {engraving} from '../src/features/Access'
import '../src/index.css'
import '../src/design/foundation.css'
import '../src/design/shell.css'
import './studio.css'

const views=['Dining room','Kitchen','Waiter','Reservations','Components']
const samples=['Available','Occupied','Cleaning','Review','Reserved','Occupied']
const rows=Array.from({length:1000},(_,i)=>[i+1,'Study '+(i+1),samples[i%6]])
function Floor(){
  const [i,set]=useState(3)
  return <div className="two"><section className="plan panel"><div className="eyebrow">01　 /　 TERRACE</div>
    <div className="tables">{samples.map((s,n)=><button key={n} className={'seat '+s} aria-pressed={n===i} onClick={()=>set(n)}><strong>0{n+1}</strong>{s}</button>)}</div>
    <div className="bar meta">Service counter</div></section>
    <section className="panel study"><div className="eyebrow">Inspector　 /　 Sample</div><h1>Table 0{i+1}</h1>
      <h2>{samples[i]}</h2><p>{i===3?'Needs a staff check. A blocked view cannot confirm vacancy.':'Example status for layout review.'}</p>
      <hr/><div className="row">Evidence <b>Unavailable</b></div><div className="row">Last review <b>Unknown</b></div>
      <Button disabled>Request review</Button></section></div>
}
function Service({phone}:{phone:boolean}){
  const [i,set]=useState(0)
  const groups=phone?['My section','Handover']:['Queued','Preparing','Ready']
  return <section className={phone?'hand panel study':'study'}>
    <div className="row">{groups.map((s,k)=><Button key={s} aria-pressed={i===k} variant={i===k?'primary':'quiet'} onClick={()=>set(k)}>{s}</Button>)}</div>
    <div className="tickets">{[0,1,2].map(n=><article className="panel study" key={n}><div className="eyebrow">{groups[i]}　 /　 Sample {n+1}</div>
    <h1>Table 0{n+1+i}</h1><hr/><p>{phone?['Water service','Course check','Clear plates'][n]:['02　 Flatbread','01　 Roast squash','03　 Citrus salad'][n]}</p>
    <p className="hint">Timer unavailable</p><Button disabled>{phone?'Open details':'Advance ticket'}</Button></article>)}</div>
  </section>
}
function Booking(){
  const [i,set]=useState(2)
  return <section className="two booking"><div className="folio">{engraving}<div className="eyebrow">The Dining Room　 /　 Study</div><div className="folio-caption display">By the fire<span>.</span></div></div>
  <div className="panel study"><div className="eyebrow">01　 /　 Party size</div><h1>Join us</h1><div className="row">{[1,2,3,4].map(n=><Button key={n} onClick={()=>set(n)} variant={n===i?'primary':'quiet'} aria-pressed={n===i}>{n}</Button>)}</div>
  <Field label="Preferred day" type="date"/><Field label="Time" type="time"/><Button disabled>Find a table for {i}</Button><p>No availability service connected.</p></div></section>
}
function Library(){
  const [drawer,show]=useState(false)
  const [state,choose]=useState('Table')
  return <><div className="panel study">
    <div className="row"><Button onClick={()=>show(true)}>Open drawer</Button><Button variant="quiet" title="Secondary action">Secondary</Button><Button variant="danger" disabled>Delete</Button>
      <label><input type="checkbox" role="switch"/> Compact</label><Field label="Service time" type="time"/>
      <details><summary>Table options</summary><button onClick={()=>choose('Empty')}>Preview empty</button></details></div>
    <div className="row">{['Table','Loading','Empty','Error','Denied','Offline'].map(s=><label key={s}><input type="radio" name="feedback" checked={state===s} onChange={()=>choose(s)}/> {s}</label>)}</div>
    {drawer&&<Dialog drawer title="Service details" close={()=>show(false)}><Field label="Reference"/><p>Local example only</p></Dialog>}
    {state==='Table'?<DataGrid rows={rows} headers={['ID','Label','Example state']} caption="1,000 synthetic rows"/>:<div role="status" className={state==='Loading'?'skeleton':state==='Error'?'error':'empty'}>{({Loading:'Loading records…',Empty:'No matching records',Error:'Could not load records. Retry when connected.',Denied:'Access denied. Ask a manager about your role.',Offline:'Offline. Updates unavailable.'} as Record<string,string>)[state]}</div>}
  </div></>
}
function Studio(){
  const [page,open]=useState(0)
  return <main className="studio"><header className="row"><Brand/><b>Design study · Synthetic only · Actions disabled</b><Theme/></header>
    <nav aria-label="Design studies">{views.map((s,i)=><button key={s} aria-current={page===i?'page':undefined} onClick={()=>open(i)}>{s}</button>)}</nav>
    {[<Floor/>,<Service key="k" phone={false}/>,<Service key="w" phone/>,<Booking/>,<Library/>][page]}</main>
}
createRoot(document.getElementById('root')!).render(<Studio/>)
