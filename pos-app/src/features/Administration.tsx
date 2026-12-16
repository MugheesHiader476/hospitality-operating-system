import {useEffect,useState,useRef} from 'react'
import {Button,Confirm,DataGrid,Field} from '../design/primitives'
import type {User,ManagementOperation as Op} from '../../shared/types'
import {NoticeBar,type Notice} from '../pages/management/shared'

type Entry=Record<string,any>
const tabs:Record<string,string[]>={business:['Business','Properties','Branches'],access:['Memberships','Roles'],devices:['Devices'],audit:['Audit']}
const reads:Record<string,Op[]>={Business:['TENANT_INFO'],Properties:['PROPERTIES_LIST'],Branches:['BRANCH_LIST','PROPERTIES_LIST'],
  Memberships:['MEMBERSHIPS','ACCESS_ROLES','PERMISSIONS'],Roles:['ACCESS_ROLES','PERMISSIONS'],Devices:['DEVICES'],Preferences:['CONFIG'],Audit:[]}
const columns:Record<string,string[]>={Properties:['propertyId','name','address','status'],Branches:['branchId','propertyId','name','code','zone','locale','status'],
  Memberships:['username','role','active','owner','denied'],Roles:['name','grants'],Devices:['label','kind','lastSeen','revokedAt'],Audit:['createdAt','userName','action','entityName','entityId']}
const key:Record<string,string>={Properties:'propertyId',Branches:'branchId',Memberships:'username',Roles:'name',Devices:'id'}
async function call(op:Op,input?:Entry){
  const response=await window.api?.workspace(op,input)
  if(!response?.success)throw Error(response?.message||'Workspace unavailable.')
  return response.data
}
export function Administration({page,user,changed}:{page:string;user:User;changed:()=>Promise<void>}){
  const choices=tabs[page]
  const [tab,set]=useState(choices[0])
  return <section className="admin">
    {choices.length>1&&<div role="group" aria-label="Section" className="segments">{choices.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>{
      if(t!==tab&&(!document.querySelector('[data-modified=true]')||window.confirm('Discard unsaved edits?'))){window.dispatchEvent(new Event('pos:form-saved'));set(t)}
    }}>{t}</button>)}</div>}
    <Editor key={tab} tab={tab} changed={changed} user={user}/>
  </section>
}
export function Editor({tab,user,changed}:{tab:string;user:User;changed?:()=>Promise<void>}){
  const [rows,store]=useState<Entry[]>([])
  const [extra,options]=useState<Entry[]>([])
  const [rights,permissions]=useState<string[]>([])
  const [draft,set]=useState<Entry>({})
  const [edited,dirty]=useState(false)
  const [failed,fail]=useState(false)
  const [loading,load]=useState(true)
  const [busy,lock]=useState(false)
  const [notice,notify]=useState<Notice|null>(null)
  const [confirm,ask]=useState<Op|null>(null)
  const [current,select]=useState('')
  const sequence=useRef(0)
  const initial={zone:user.activeScope?.zone||'UTC',locale:'en-PK',active:true,status:'active',kind:'pos',role:'Cashier'}
  const refresh=async()=>{
    const id=++sequence.current
    load(true);fail(false)
    try{
      const [data,second,third]=tab==='Audit'?[await window.api?.getAuditLogs?.(250)]:await Promise.all(reads[tab].map(op=>call(op)))
      if(id!==sequence.current)return
      if(tab==='Audit'&&!data?.success)throw Error(data?.message||'Audit unavailable.')
      store(tab==='Audit'?data.data:Array.isArray(data)?data:[])
      options(second||[])
      permissions((tab==='Roles'?second:third)||[])
      set(Array.isArray(data)?initial:data||{})
      select('');dirty(false)
    }catch(e){fail(true);notify({tone:'error',text:(e as Error).message});store([]);set({})}
    finally{if(id===sequence.current)load(false)}
  }
  useEffect(()=>{void refresh();return ()=>{sequence.current++}},[])
  const field=(name:string,label:string,values?:[string,string][],optional=false,readonly=false)=>{
    const value=String(draft[name]??'')
    const update=(v:string)=>{dirty(true);set({...draft,[name]:v})}
    return values?<label key={name} className="field">{label}<select required={!optional} value={value} disabled={readonly} onChange={e=>update(e.target.value)}>
      <option value="">Choose…</option>{values.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>:
      <Field key={name} label={label} required={!optional} readOnly={readonly} value={value} onChange={e=>update(e.target.value)}/>
  }
  const choices=(...names:string[]):[string,string][]=>names.map(n=>[n,n])
  const {contact='',name='',zone,locale,code,config={},status,role,username,displayName,legalName,kind,label,grants=[],denied=[],active}=draft
  const command=():[Op,Entry]=>{
    const edit=current?{id:Number(current),status}:{}
    switch(tab){
      case 'Business':return ['TENANT_EDIT',{displayName,legalName,contact,config}]
      case 'Properties':return [current?'PROPERTY_EDIT':'PROPERTY_ADD',{...edit,name,address:draft.address||'',config}]
      case 'Branches':return [current?'BRANCH_EDIT':'BRANCH_ADD',{...edit,name,propertyId:Number(draft.propertyId),contact,zone,locale,code,config}]
      case 'Memberships':return ['MEMBERSHIP_SET',{username,role,active:String(active)==='true',denied}]
      case 'Roles':return ['ROLE_SAVE',{name,grants:grants.filter((v:string)=>rights.includes(v))}]
      case 'Devices':return current?['DEVICE_REVOKE',{deviceId:current}]:['DEVICE_ADD',{kind,label,config:{}}]
      default:return ['PREFERENCES',{...(draft.receiptLanguage?{receiptLanguage:draft.receiptLanguage}:{}),timeFormat:draft.timeFormat}]
    }
  }
  async function submit(op:Op){
    if(busy)return
    lock(true);ask(null)
    try{
      await call(op,op==='DEVICE_SEEN'?{deviceId:current}:command()[1])
      window.dispatchEvent(new Event('pos:form-saved'))
      notify({tone:'success',text:'Changes saved.'})
      await refresh()
      await changed?.()
    }catch(e){notify({tone:'error',text:(e as Error).message})}
    finally{lock(false)}
  }
  const keys=columns[tab]
  const action=tab==='Devices'?current?'Revoke device':'Register device':tab==='Roles'?'Save role':tab==='Memberships'?'Save membership':'Save changes'
  const protectedRow=tab==='Roles'&&['Admin','Cashier'].includes(current)||tab==='Memberships'&&draft.owner
  return <>
    <NoticeBar notice={notice} onClose={()=>notify(null)}/>
    {loading?<p role="status" className="skeleton">Loading {tab.toLowerCase()}…</p>:failed?<Button onClick={()=>void refresh()}>Retry</Button>:
    <div className={tab==='Audit'?'':'workspace-grid'}>
      {keys&&<DataGrid caption={tab} headers={keys.map(k=>k.replace(/([A-Z])/g,' $1'))} rows={rows.map(row=>keys.map(k=>Array.isArray(row[k])?row[k].join(', ')||'—':String(row[k]??'—')))}/>}
      {tab!=='Audit'&&<form data-modified={edited} className="panel editor" onSubmit={e=>{e.preventDefault();ask(command()[0])}}>
        <h2>{tab==='Preferences'?'Display preferences':tab==='Business'?'Business profile':current?'Manage record':'New record'}</h2>
        <p className="hint">{['Roles','Properties','Branches','Business'].includes(tab)?'Business-wide · '+user.activeScope?.business:'Current branch · '+user.activeScope?.branch}</p>
        {tab==='Business'&&<p className="eyebrow">{draft.profile} · {draft.currency} · {status}</p>}
        {key[tab]&&<label className="field">Select record<select value={current} disabled={busy} onChange={e=>{
          if(edited&&!window.confirm('Discard unsaved edits?'))return
          const id=e.target.value
          window.dispatchEvent(new Event('pos:form-saved'))
          dirty(false);select(id);set(rows.find(row=>String(row[key[tab]])===id)||initial)
        }}><option value="">New record</option>{rows.map(r=><option key={r[key[tab]]} value={r[key[tab]]}>{r.name||r.username||r.label} · {r[key[tab]]}</option>)}</select></label>}
        {protectedRow?<p>Protected assignment</p>:<>
        {tab==='Business'&&<>{field('displayName','Display name')}{field('legalName','Legal name')}{field('contact','Contact',undefined,true)}</>}
        {tab==='Properties'&&<>{field('name','Property name')}{field('address','Address',undefined,true)}</>}
        {tab==='Branches'&&<>{field('propertyId','Property',extra.map(x=>[String(x.propertyId),x.name]))}{field('name','Branch name')}{field('code','Branch code')}{field('zone','Time zone')}{field('locale','Locale')}{field('contact','Contact',undefined,true)}</>}
        {current&&['Properties','Branches'].includes(tab)&&field('status','Status',choices('active','suspended'))}
        {tab==='Preferences'&&<>{field('receiptLanguage','Receipt language code',undefined,true)}{field('timeFormat','Time format',choices('12h','24h'))}</>}
        {tab==='Devices'&&(current?<p>{draft.revokedAt?'Revoked':'Registered'} · {draft.kind}</p>:<>{field('label','Device label')}{field('kind','Type',choices('pos','manager','waiter','kitchen','edge','gateway','camera'))}</>)}
        {tab==='Memberships'&&<>{field('username','Existing username',undefined,false,!!current)}{field('role','Branch role',extra.map(x=>[x.name,x.name]))}{field('active','Membership',[['true','Active'],['false','Revoke']])}</>}
        {tab==='Roles'&&field('name','Role name',undefined,false,!!current)}
        {rights.length>0&&<fieldset><legend>{tab==='Roles'?'Grant permissions':'Deny permissions'}</legend>{rights.map(r=>{
          const list=tab==='Roles'?grants:denied
          return <label key={r}><input type="checkbox" checked={list.includes(r)} onChange={()=>{dirty(true);set({...draft,[tab==='Roles'?'grants':'denied']:list.includes(r)?list.filter((x:string)=>x!==r):[...list,r]})}}/>{r}</label>
        })}</fieldset>}
        {!draft.revokedAt&&<Button type="submit" variant={current&&tab==='Devices'?'danger':'primary'} disabled={busy}>{busy?'Saving…':action}</Button>}
        </>}
      </form>}
      {confirm&&<Confirm title={action+'?'} action="Confirm changes" cancel={()=>ask(null)} confirm={()=>void submit(confirm)}>
        {user.activeScope?.business} · {user.activeScope?.branch}<p>{name||username||label||displayName}</p>
        {['Memberships','Roles'].includes(tab)&&<p>Changes revoke affected sessions. Users will need to sign in again.</p>}
        {tab==='Devices'&&current&&<p>Revocation cannot be undone.</p>}
      </Confirm>}
    </div>}
  </>
}
