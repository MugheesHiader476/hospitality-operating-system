import {useState} from 'react'
import type {RestaurantTwin,RestaurantOperation} from '../../../shared/restaurant'
import {Button,Dialog,Field} from '../../design/primitives'
import {Choose,EditorDialog,useCommands,type Column} from './shared'

type RecordFields=Record<string,string|number|boolean|null>
type Edit={operation:RestaurantOperation;title:string;columns:Column[];record:RecordFields;extra?:Record<string,unknown>}
type Combination=RestaurantTwin['combinations'][number]
const zoneKinds=['dining','bar','outdoor','private','waiting','service','kitchen','restricted','entrance']
const tableKinds=['square','rectangle','round','booth','bar','counter','bench']
const options=(values:string[])=>values.map(value=>({value,name:value}))

export function LayoutSettings({twin,floorId,grants,changed}:{twin:RestaurantTwin;floorId?:number;grants:string[];changed:()=>void}){
  const commands=useCommands(changed)
  const [edit,setEdit]=useState<Edit>()
  const [combination,setCombination]=useState<Combination>()
  const [pair,setPair]=useState({a:'',b:''})
  const layout=grants.includes('layout.edit')
  const publish=grants.includes('layout.publish')
  const configure=grants.includes('restaurant.configure')
  if(!layout&&!publish&&!configure)return null
  const zones=twin.zones.filter(z=>z.floorId===floorId)
  const tables=twin.tables.map(t=>({value:t.id,name:t.name}))
  const tableName=(id:number)=>twin.tables.find(t=>t.id===id)?.name??'Unknown table'
  const floorColumns:Column[]=[{key:'name',label:'Floor name'},{key:'sort',label:'Display order',kind:'number',min:0,max:1000},{key:'active',label:'Active',kind:'toggle'}]
  const zoneColumns:Column[]=[{key:'name',label:'Zone name'},{key:'kind',label:'Zone type',kind:'select',options:options(zoneKinds)},{key:'active',label:'Active',kind:'toggle'}]
  const tableColumns:Column[]=[{key:'name',label:'Table name'},{key:'capacity',label:'Approved seats',kind:'number',min:1,max:100},{key:'kind',label:'Table type',kind:'select',options:options(tableKinds)},{key:'accessible',label:'Accessible seating',kind:'toggle'},{key:'zoneId',label:'Zone',kind:'select',optional:true,empty:'No zone',options:twin.zones.map(z=>({value:z.id,name:z.name+' · '+(twin.floors.find(f=>f.id===z.floorId)?.name??'Floor')}))},{key:'active',label:'In service',kind:'toggle'}]
  if(!twin.zones.length)tableColumns.splice(tableColumns.findIndex(c=>c.key==='zoneId'),1)
  const adjacency=async(a:number,b:number,adjacent:boolean)=>{
    if(await commands.run('REST_ADJACENCY_SAVE',{a,b,adjacent}))setPair({a:'',b:''})
  }
  return <details className="panel">
    <summary>Configure floors, zones, tables and combinations</summary>
    {commands.error&&<p role="alert" className="rest-error">{commands.error}</p>}
    {layout&&<section className="rest-stack">
      <h3 className="rest-sub">Floors</h3>
      <div className="rest-actions"><Button onClick={()=>setEdit({operation:'REST_FLOOR_SAVE',title:'Add floor',columns:floorColumns,record:{name:'',sort:0,active:true}})}>Add floor</Button></div>
      <ul className="rest-list">{twin.floors.map(f=><li key={f.id}><span>{f.name} · {f.active?'Active':'Inactive'}</span><Button variant="quiet" onClick={()=>setEdit({operation:'REST_FLOOR_SAVE',title:'Edit floor '+f.name,columns:floorColumns,record:f})}>Edit floor {f.name}</Button></li>)}</ul>
      {floorId!==undefined&&<>
        <h3 className="rest-sub">Zones on the selected floor</h3>
        <div className="rest-actions"><Button onClick={()=>setEdit({operation:'REST_ZONE_SAVE',title:'Add zone',columns:zoneColumns,record:{name:'',kind:'dining',active:true},extra:{floorId}})}>Add zone</Button></div>
        <ul className="rest-list">{zones.map(z=><li key={z.id}><span>{z.name} · {z.kind} · {z.active?'Active':'Inactive'}</span><Button variant="quiet" onClick={()=>setEdit({operation:'REST_ZONE_SAVE',title:'Edit zone '+z.name,columns:zoneColumns,record:z,extra:{floorId}})}>Edit zone {z.name}</Button></li>)}</ul>
      </>}
    </section>}
    {configure&&<section className="rest-stack">
      <h3 className="rest-sub">Physical tables</h3>
      <div className="rest-actions"><Button onClick={()=>setEdit({operation:'REST_TABLE_SAVE',title:'Add physical table',columns:tableColumns,record:{name:'',capacity:4,kind:'rectangle',accessible:false,zoneId:null,active:true}})}>Add physical table</Button></div>
      <ul className="rest-list">{twin.tables.map(t=><li key={t.id}><span>{t.name} · {t.capacity} seats · {t.kind}{t.accessible?' · accessible':''}</span><Button variant="quiet" onClick={()=>setEdit({operation:'REST_TABLE_SAVE',title:'Edit physical table '+t.name,columns:tableColumns,record:{id:t.id,name:t.name,capacity:t.capacity,kind:t.kind,accessible:t.accessible,zoneId:t.zoneId,active:t.active}})}>Edit table {t.name}</Button></li>)}</ul>
    </section>}
    {publish&&<section className="rest-stack">
      <h3 className="rest-sub">Approved table combinations</h3>
      <p className="rest-meta">Set the approved combined capacity and setup time. The reservation engine validates capacity, availability and claims when allocating a party.</p>
      <div className="rest-actions"><Button disabled={twin.tables.length<2} onClick={()=>setCombination({id:0,name:'',capacity:4,active:true,setupMinutes:0,notes:'',tables:[]})}>Add combination</Button></div>
      <ul className="rest-list">{twin.combinations.map(c=><li key={c.id}><span>{c.name} · {c.tables.map(tableName).join(' + ')} · {c.capacity} seats · {c.active?'Active':'Inactive'}</span><Button variant="quiet" onClick={()=>setCombination(c)}>Edit combination {c.name}</Button></li>)}</ul>
      <h3 className="rest-sub">Adjacent physical tables</h3>
      <form className="rest-actions" onSubmit={e=>{e.preventDefault();void adjacency(Number(pair.a),Number(pair.b),true)}}>
        <Choose label="First table" value={pair.a} change={a=>setPair(p=>({...p,a}))} empty="Choose table" options={tables} required/>
        <Choose label="Adjacent table" value={pair.b} change={b=>setPair(p=>({...p,b}))} empty="Choose table" options={tables.filter(t=>String(t.value)!==pair.a)} required/>
        <Button type="submit" disabled={commands.busy||!pair.a||!pair.b||pair.a===pair.b}>Save adjacency</Button>
      </form>
      <ul className="rest-list">{twin.adjacency.map(p=><li key={p.a+':'+p.b}><span>{tableName(p.a)} and {tableName(p.b)}</span><Button variant="quiet" disabled={commands.busy} onClick={()=>adjacency(p.a,p.b,false)}>Remove adjacency</Button></li>)}</ul>
    </section>}
    {edit&&<EditorDialog title={edit.title} columns={edit.columns} record={edit.record} busy={commands.busy} error={commands.error} close={()=>setEdit(undefined)}
      save={async values=>{if(await commands.run(edit.operation,{...values,...edit.extra}))setEdit(undefined)}}/>}
    {combination&&<CombinationEditor record={combination} tables={twin.tables} busy={commands.busy} error={commands.error} close={()=>setCombination(undefined)}
      save={async record=>{const {id,...values}=record;if(await commands.run('REST_COMBINATION_SAVE',{...values,...(id?{id}:{})}))setCombination(undefined)}}/>}
  </details>
}

function CombinationEditor({record,tables,busy,error,close,save}:{record:Combination;tables:RestaurantTwin['tables'];busy:boolean;error:string;close:()=>void;save:(record:Combination)=>void}){
  const [draft,setDraft]=useState(record)
  const set=<K extends keyof Combination>(key:K,value:Combination[K])=>setDraft(d=>({...d,[key]:value}))
  return <Dialog title={record.id?'Edit approved combination':'Add approved combination'} close={()=>{if(!busy)close()}}>
    <form className="rest-editor" onSubmit={e=>{e.preventDefault();save(draft)}}>
      <Field label="Combination name" required value={draft.name} maxLength={100} onChange={e=>set('name',e.target.value)}/>
      <Field label="Combined capacity" type="number" required min={2} max={200} value={draft.capacity} onChange={e=>set('capacity',Number(e.target.value))}/>
      <Field label="Setup minutes" type="number" required min={0} max={240} value={draft.setupMinutes} onChange={e=>set('setupMinutes',Number(e.target.value))}/>
      <fieldset><legend>Member tables (2–8)</legend>{tables.map(t=><label key={t.id} className="rest-check"><input type="checkbox" checked={draft.tables.includes(t.id)}
        disabled={draft.tables.length>=8&&!draft.tables.includes(t.id)} onChange={e=>set('tables',e.target.checked?[...draft.tables,t.id]:draft.tables.filter(id=>id!==t.id))}/>{t.name} ({t.capacity} seats){!t.active?' · unavailable':''}</label>)}</fieldset>
      <Field label="Notes" value={draft.notes} maxLength={500} onChange={e=>set('notes',e.target.value)}/>
      <label className="rest-check"><input type="checkbox" checked={draft.active} onChange={e=>set('active',e.target.checked)}/>Active</label>
      {error&&<p role="alert" className="rest-error">{error}</p>}
      <footer><Button variant="quiet" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" disabled={busy||draft.tables.length<2}>Save combination</Button></footer>
    </form>
  </Dialog>
}
