import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { AccessScope } from '../../../shared/types'
import type { RestaurantOperation } from '../../../shared/restaurant'
import { Button, Dialog, Field } from '../../design/primitives'
import { currency } from '../../pages/management/shared'

export const cash = (value:number) => currency.format(value)
export const clock = (value:string,timeZone?:string) => new Date(value).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',timeZone})

export async function call<T>(op:RestaurantOperation, params:Record<string,unknown> = {}, key?:string) {
  const result=await window.api?.workspace(op,params,key)
  if (!result?.success) throw Error(result?.message || 'Restaurant service is unavailable.')
  return result.data as T
}

export function useResource<T>(op:RestaurantOperation, revision:number, id?:number|null) {
  const [data,setData]=useState<T>()
  const [error,setError]=useState('')
  const [loadedId,setId]=useState(id)
  useEffect(()=>{
    if(id===null)return
    let active=true
    call<T>(op,id===undefined?{}:{id}).then(value=>{
      if (active) {setId(id);setData(value);setError('')}
    },cause=>{
      if (active) {setId(id);setData(undefined);setError((cause as Error).message)}
    })
    return ()=>{active=false}
  },[op,id,revision])
  return {data:loadedId===id?data:undefined,error:loadedId===id?error:''}
}

// Read with arbitrary parameters (null skips the request). Results are dropped if parameters change mid-flight.
export function useQuery<T>(op:RestaurantOperation, revision:number, params:Record<string,unknown>|null) {
  const [state,setState]=useState<{key:string;data?:T;error:string}>({key:'',error:''})
  const key=params===null?'':JSON.stringify(params)
  useEffect(()=>{
    if(params===null)return
    let active=true
    call<T>(op,params).then(data=>{if(active)setState({key,data,error:''})},cause=>{if(active)setState({key,error:(cause as Error).message})})
    return ()=>{active=false}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[op,key,revision])
  return {data:state.key===key?state.data:undefined,error:state.key===key?state.error:''}
}

export type Commands = {
  run:<T = {id:number}>(op:RestaurantOperation, input?:Record<string,unknown>, refresh?:boolean)=>Promise<T | undefined>
  busy:boolean
}

export function useCommands(changed:()=>void) {
  const [busy,lock]=useState(false)
  const [error,setError]=useState('')
  const active=useRef(false)
  const keys=useRef(new Map<string,string>())
  const run:Commands['run']=async <T,>(op:RestaurantOperation,input:Record<string,unknown>={},refresh=true)=>{
    if(active.current)return
    active.current=true
    lock(true)
    setError('')
    const signature=JSON.stringify([op,input])
    const key=keys.current.get(signature)??crypto.randomUUID()
    keys.current.set(signature,key)
    try {
      const result=await call<T>(op,input,key)
      keys.current.delete(signature)
      if (refresh) {
        window.dispatchEvent(new Event('pos:form-saved'))
        changed()
      }
      return result
    }catch(cause){
      setError((cause as Error).message)
    }finally{
      active.current=false
      lock(false)
    }
  }
  return {run,busy,error}
}

export function useRevision(scope:AccessScope|undefined) {
  const [revision,increment]=useState(0)
  const changed=()=>increment(r=>r+1)
  const tenant=scope?.tenantId,branch=scope?.branchId
  useEffect(()=>{
    let frame:number|undefined
    function refresh(event:Event) {
      const data=(event as CustomEvent).detail
      if (data?.tenantId!==tenant || data?.branchId!==branch || frame!==undefined) return
      frame=window.setTimeout(()=>{frame=undefined;increment(r=>r+1)},150)
    }
    window.addEventListener('pos:restaurant-refresh',refresh)
    return ()=>{window.removeEventListener('pos:restaurant-refresh',refresh);clearTimeout(frame)}
  },[tenant,branch])
  return {revision,changed}
}

export function Resource({error,loading,retry,children}:{error:string;loading:boolean;retry:()=>void;children:ReactNode}) {
  if (error) return <div className="panel" role="alert">{error} <Button variant="quiet" onClick={retry}>Refresh</Button></div>
  if (loading) return <div className="skeleton" role="status">Loading branch records…</div>
  return <>{children}</>
}

export function Choose({label,value,options,change,empty,required=false}:{label:string;value:string|number;options:{value:string|number;name:string}[];
  change:(value:string)=>void;empty?:string;required?:boolean}) {
  const id=useId()
  return <div className="rest-field"><label htmlFor={id}>{label}</label><select id={id} value={value} required={required} onChange={e=>change(e.target.value)}>
    {empty!==undefined&&<option value="">{empty}</option>}
    {options.map(o=><option key={o.value} value={o.value}>{o.name}</option>)}
  </select></div>
}

export const choices = (records:{id:number;name:string}[])=>records.map(r=>({value:r.id,name:r.name}))
export type Column = {key:string;label:string;kind?:'number'|'toggle'|'select'|'time';min?:number;max?:number;step?:number;options?:{value:string|number;name:string}[];
  optional?:boolean;empty?:string;readOnly?:boolean}
type FormValue = string|number|boolean|null
export function EditorDialog({title,columns,record,close,save,busy,error}:{title:string;columns:Column[];
  record:Record<string,FormValue>;close:()=>void;save:(values:Record<string,unknown>)=>void;busy:boolean;error?:string}) {
  const [draft,edit]=useState(record)
  const set=(key:string,value:FormValue)=>edit(prev=>({...prev,[key]:value}))
  return <Dialog title={title} close={()=>{if(!busy)close()}}>
    <form className="rest-editor" onSubmit={event=>{
      event.preventDefault()
      const payload:Record<string,unknown>={}
      if (draft.id) payload.id=draft.id
      for (const f of columns) {
        const value=draft[f.key]
        if (f.kind==='toggle') payload[f.key]=!!value
        else if(f.kind==='select'&&f.optional&&(value===''||value===null||value===undefined))payload[f.key]=null
        else if(f.kind==='number'||f.kind==='select'&&f.options?.some(o=>typeof o.value==='number'))
          payload[f.key]=value===''||value===undefined||value===null?null:Number(value)
        else if(f.kind==='time') payload[f.key]=value||null
        else payload[f.key]=value??''
      }
      save(payload)
    }}>
      {columns.map(f=>f.kind==='toggle'?<label key={f.key} className="rest-check"><input type="checkbox" checked={!!draft[f.key]}
        onChange={e=>set(f.key,e.target.checked)}/>{f.label}</label>:f.kind==='select'?
        <Choose key={f.key} label={f.label} value={String(draft[f.key]??'')} options={f.options??[]} empty={f.empty} required={!f.optional}
          change={value=>set(f.key,value)}/>:
        <Field key={f.key} label={f.label} type={f.kind==='number'?'number':f.kind==='time'?'time':'text'} required={!f.optional}
          min={f.min} max={f.max} step={f.step} readOnly={f.readOnly} value={String(draft[f.key]??'')} onChange={e=>set(f.key,e.target.value)}/>)}
      {error&&<p role="alert" className="rest-error">{error}</p>}
      <footer><Button variant="quiet" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" disabled={busy}>{busy?'Saving…':'Save'}</Button></footer>
    </form>
  </Dialog>
}
