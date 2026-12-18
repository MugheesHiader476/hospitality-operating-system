const assert=require('node:assert/strict')
const {randomUUID:id}=require('node:crypto')
const load=path=>require('../services/core-api/dist/packages/'+path)
const {operations,routes}=load('contracts/routes')
const {permissions}=load('permissions/policy')
const {recorded}=load('api-client/journal')
const {ApiClient}=load('api-client/client')
const {Problem}=load('contracts/problems')
const {get}=load('database/database')

module.exports=async({server,a,admin,people,request,post,getApi,pid,saleBody,fixture,keys})=>{
  let anonymous=0,cashier=0
  for(const op of operations){
    const {method,path,permission}=routes[op]
    if(method==='LOCAL'||['bootstrap','public'].includes(permission))continue
    const uri=path.replace(/:\w+/g,'1')
    const body=method==='GET'?undefined:{}
    await request(null,method,uri,body,{},401)
    anonymous++
    if(!permissions('Cashier').includes(permission)){
      await request(a,method,uri,body,{},403)
      cashier++
    }
  }
  for (const path of ['/v1/health','/v1/version','/v1/provisioning'])await getApi(null,path)
  for (const path of ['/sales','/stock/low','/stock/'+pid+'/movements','/categories','/products/search?term=La','/members',
    '/products/'+pid,'/audit','/snapshots?id='+pid,'/reports/dashboard','/stock','/policies/store'])
    await getApi(admin,path)
  assert.equal((await getApi(a,"/products/search?term="+encodeURIComponent("Tea's"))).data.data.length,0)
  const current=(await getApi(admin,'/products/'+pid)).data.data
  const update={...fixture('Edited & <Tea>',current.stockQuantity),expectedVersion:current.version}
  await request(admin,'PATCH','/products/'+pid,update,keys())
  await request(admin,'PATCH','/products/'+pid,update,keys(),412)
  await post(admin,'/products/'+pid+'/deactivate',{})
  assert.equal((await getApi(a,'/products')).data.data.length,0)
  await post(admin,'/products/'+pid+'/activate',{})
  const when=(await get("SELECT current_date AS today")).today
  const dates={start:when,end:when}
  for(const kind of ['sales','products','cashiers','daily'])
    assert.ok((await getApi(admin,'/reports/'+kind+'?'+new URLSearchParams(dates))).data.data.length>0)
  const backup=(await post(admin,'/backup-jobs',{},201)).data.data
  assert.ok(!backup.backupPath.includes('/'))
  await post(admin,'/backup-jobs/verify',{name:backup.backupPath})
  await post(admin,'/backup-jobs/verify',{name:'../invalid.db'},422)
  for(const [path,input] of [['sales',dates],['workbook',{}]]){
    const {content}=(await post(admin,'/exports/'+path,input)).data.data
    assert.ok(!content.includes(process.env.POS_DATA_DIR)&& !content.includes('<Tea>')&& !content.includes(process.env.POS_PG_PASSWORD))
  }
  const pdf=await fetch(server.base+'/v1/branches/local/exports/sales',{method:'POST',
    headers:{Authorization:'Bearer '+admin,'Content-Type':'application/json',Accept:'application/pdf'},body:JSON.stringify(dates)})
  if (!pdf.ok) throw Error('PDF '+pdf.status+' '+(await pdf.json()).code)
  assert.equal(pdf.headers.get('content-type'),'application/pdf')
  const text=require('node:child_process').execFileSync('pdftotext',['-','-'],{input:Buffer.from(await pdf.arrayBuffer()),encoding:'utf8'})
  assert.ok(text.includes('Sales report')&&text.includes((await get('SELECT invoicenumber FROM sales WHERE NOT isvoided LIMIT 1')).invoicenumber))
  // P3-D2 / P4-02 diagnostic (opt-in): repeated concurrent PDF exports, every status and timing recorded.
  const stress=Number(process.env.POS_PDF_STRESS||0)
  if(stress>0){
    const invoice=(await get('SELECT invoicenumber FROM sales WHERE NOT isvoided LIMIT 1')).invoicenumber
    const statuses={},times=[]
    for(let wave=0;wave<Math.ceil(stress/4);wave++)await Promise.all(Array.from({length:4},async()=>{
      const t=performance.now()
      const r=await fetch(server.base+'/v1/branches/local/exports/sales',{method:'POST',signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+admin,'Content-Type':'application/json',Accept:'application/pdf'},body:JSON.stringify(dates)})
      const key=r.status+(r.ok?'':':'+(await r.json()).code)
      statuses[key]=(statuses[key]??0)+1
      if(r.ok){
        const body=require('node:child_process').execFileSync('pdftotext',['-','-'],{input:Buffer.from(await r.arrayBuffer()),encoding:'utf8'})
        assert.ok(body.includes('Sales report')&&body.includes(invoice))
        times.push(Math.round(performance.now()-t))
      }
    }))
    times.sort((x,y)=>x-y)
    console.log('PDF_STRESS '+JSON.stringify({requests:Math.ceil(stress/4)*4,statuses,okMedianMs:times[times.length>>1],okMaxMs:times.at(-1)}))
    assert.ok(Object.keys(statuses).every(k=>k==='201'||k==='429:RATE_LIMIT'),JSON.stringify(statuses))
    // Earlier probes by other callers no longer consume this session's budget: only its own six earlier expensive
    // calls (backup, two verifications, two exports, one PDF) count against its 24 per minute.
    assert.ok((statuses['201']??0)>=Math.min(stress,24-6),JSON.stringify(statuses))
  }
  console.log('PASS HTTP contracts, stale version, report projections, archive and export boundaries, '+anonymous+' anonymous and '+cashier+' cashier denials')
  const cancelled=id()
  const settle='/commands/'+cancelled+'/reconcile'
  assert.equal((await post(a,settle,{})).data.data.state,'cancelled')
  await post(a,'/sales',saleBody(pid),409,cancelled)
  await post(admin,settle,{},404)
  const client=new ApiClient(server.base)
  const key=id()
  const input=saleBody(pid)
  const saved=process.env.POS_DATA_DIR
  try {
    await client.call('AUTH_LOGIN',people[0])
    const lost={async call(op,...args){
      const reply=await client.call(op,...args)
      if(op==='SALES_COMPLETE') throw new Problem(503,'UNAVAILABLE','Response lost')
      return reply
    }}
    await assert.rejects(recorded(saved,lost,'SALES_COMPLETE',input,key),{status:503})
    await client.close()
    await client.call('AUTH_LOGIN',people[0])
    const recovered=await recorded(saved,client,'SALES_COMPLETE',input,id())
    assert.equal(recovered.saleId,(await getApi(a,'/commands/'+key)).data.data.outcome.saleId)
    await assert.rejects(recorded(saved,lost,'SALES_COMPLETE',input,id()),{status:503})
    await assert.rejects(recorded(saved,client,'SALES_COMPLETE',saleBody(pid,4),id()),{code:'PREVIOUS_COMMIT'})
  } finally {await client.close()}
  console.log('PASS sealed absent command, journal retained through login, recovered invoice and changed bill refusal')
}
