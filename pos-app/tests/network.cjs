const assert=require('node:assert/strict')
const {randomUUID:id}=require('node:crypto')
const {WebSocket}=require('ws')
const {once}=require('node:events')
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const keys=key=>({'Idempotency-Key':key||id()})
const load=name=>require('../services/core-api/dist/packages/'+name)
const db=load('database/database')
const {ApiClient}=load('api-client/client')
const {transactionTimes}=load('database/context')
const {claimAuthority}=load('database/migrations')
const {execution}=load('database/context')
const outbox=load('events/outbox')
const {consume,event}=outbox
const worker=fn=>execution.run({...execution.getStore(),control:true},fn)
const publishNext=fn=>worker(()=>outbox.publishNext(fn))
const lease=()=>worker(()=>outbox.lease())
async function begin(gate){
  const ctx=execution.getStore()
  await gate.query('BEGIN')
  await gate.query("SELECT set_config('pos.tenant',$1,true),set_config('pos.branch',$2,true),set_config('pos.proof',$3,true)",[String(ctx.tenantId),String(ctx.branchId),ctx.proof])
}
const {get,all}=db
const branch='/v1/branches/local'
const wsPath=branch+'/events?topics='
const saleBody=(pid,paidAmount=3)=>({cartItems:[{productId:pid,quantity:1,lineDiscount:0,unitPrice:3}],paidAmount,paymentMethod:'Cash'})
const fixture=(name,qty)=>({productName:name,categoryId:1,stockQuantity:qty,purchasePrice:1,sellingPrice:3,reorderLevel:2})
const statuses=results=>results.map(r=>r.status).sort()
async function eventually(check,label,timeout=6000){
  const until=Date.now()+timeout
  while (Date.now()<until){
    if (await check())return
    await wait(25)
  }
  throw Error('Timed out: '+label)
}
async function overlap(lock,...calls){
  const gate=await db.getDb().connect()
  let results
  try {
    await begin(gate)
    await gate.query(lock)
    results=Promise.all(calls.map(fn=>fn()))
    await eventually(async()=>{
      await gate.query('SELECT pg_stat_clear_snapshot()')
      return Number((await gate.query("SELECT count(DISTINCT pid) FROM pg_locks WHERE NOT granted AND pid IN (SELECT pid FROM pg_stat_activity WHERE datname=current_database())")).rows[0].count)>=2
    },'two blocked PostgreSQL backends')
  } finally {await gate.query('ROLLBACK');gate.release()}
  return results
}
async function socket(base,token,topics,success=true){
  const ws=new WebSocket(base.replace('http:','ws:')+wsPath+topics,{headers:{authorization:'Bearer '+token}})
  const messages=[]
  ws.on('message',v=>messages.push({...JSON.parse(v.toString()),at:performance.now()}))
  ws.on('error',()=>{})
  if(!success) {
    await assert.rejects(once(ws,'open'),/403/)
    return
  }
  await eventually(()=>messages.some(e=>e.type==='ready'),'WebSocket authentication')
  return {ws,messages}
}
async function reconcile(){
  for(const sql of [
    'SELECT FROM products WHERE stockquantity<0',
    'SELECT FROM sales GROUP BY invoicenumber HAVING count(*)<>1',
    'SELECT FROM products p WHERE stockquantity IS DISTINCT FROM (SELECT sum(quantitychange) FROM inventorytransactions t WHERE t.productid=p.productid)',
    'SELECT FROM sales s WHERE paidamount-changeamount<>coalesce((SELECT sum(amount) FROM payments WHERE saleid=s.saleid),0)',
    "SELECT FROM sales s WHERE NOT EXISTS (SELECT FROM pos_outbox WHERE kind='sale.finalized' AND entity_id=s.saleid::text)",
    "SELECT FROM payments p WHERE NOT EXISTS (SELECT FROM pos_outbox WHERE kind='payment.allocated' AND entity_id=p.paymentid::text)",
    'SELECT FROM branch_streams WHERE head<>(SELECT count(*) FROM pos_outbox)'
  ]) assert.equal((await all(sql)).length,0,sql)
}

async function run({server,login,request,credentials,admin,restart}){
  const getApi=(who,path,status=200)=>request(who,'GET',path,undefined,{},status)
  const post=(who,path,data,status=200,key)=>request(who,'POST',path,data,keys(key),status)
  const second=await login(credentials)
  assert.ok(second!==admin)
  await getApi(null,'/members',401)
  await getApi(id(),'/products',401)
  await request(admin,'GET','/products',undefined,{origin:'https://example.invalid'},403)
  await request(admin,'GET','/products',undefined,{cookie:'unused=1'},403)
  await request(admin,'GET','/audit?limit=501',undefined,{},422)
  await getApi(admin,'/reports/daily?start=2025-02-30&end=2025-05-01',422)
  await post(admin,'/backup-jobs/restore',{},404)
  await post(admin,'/products',{...fixture('bad',1),userId:1},422)
  await post(admin,'/products',{...fixture('bad',1),productName:'a'.repeat(270000)},413)
  await assert.rejects(claimAuthority('legacy'),/another writer/)
  await request(second,'DELETE','/v1/sessions/current')
  await getApi(second,'/v1/sessions/current',401)
  await getApi(admin,'/v1/sessions/current')
  const role=(await getApi(admin,'/roles')).data.data.find(r=>r.roleName==='Cashier').roleId
  const people=['cashone','cashtwo'].map(username=>({username,password:id()}))
  for (const p of people) await post(admin,'/members',{username:p.username,fullName:'Test '+p.username,roleId:role,plainPassword:p.password},201)
  const [a,b]=await Promise.all(people.map(login))
  const aid=(await getApi(a,'/v1/sessions/current')).data.data.userId
  const bid=(await getApi(b,'/v1/sessions/current')).data.data.userId
  assert.notEqual(aid,bid)
  const adminB=await login(credentials)
  for (const route of ['/members','/stock','/audit','/reports/dashboard','/accounts','/snapshots','/backup-jobs','/status'])
    await getApi(a,route,403)
  for(const route of ['/members','/stock/1/movements','/sales/1/void','/accounts/1/repayments','/backup-jobs','/exports/workbook'])
    await post(a,route,{},403)
  await socket(server.base,a,'dashboard',false)
  await socket(server.base,id(),'sales',false)
  const sa=await socket(server.base,a,'products,inventory,sales')
  const sb=await socket(server.base,b,'products,inventory,sales')
  const alerts=await socket(server.base,admin,'dashboard')
  const time=performance.now()
  const k=id()
  await post(admin,'/products',fixture('Last',1),201,k)
  await post(admin,'/products',fixture('Last',1),201,k)
  await post(admin,'/products',fixture('Other',1),409,k)
  await eventually(()=>[sa,sb,alerts].every(s=>s.messages.some(m=>m.type==='invalidate')),'event fan-out')
  const wsDelay=Math.round(sa.messages.find(m=>m.type==='invalidate').at-time)
  const [listA,listB]=await Promise.all([a,b].map(who=>getApi(who,'/products')))
  assert.deepEqual(listA.data,listB.data)
  assert.equal(listA.data.data.length,1)
  assert.ok(!/purchasePrice|stockCost|password|profit/i.test(JSON.stringify(listA.data)))
  const pid=listA.data.data[0].productId
  const lock='SELECT FROM products WHERE productid='+pid+' FOR UPDATE'
  await post(a,'/sales',{...saleBody(pid),userId:1},422)
  await post(a,'/sales',{...saleBody(pid),cartItems:[{...saleBody(pid).cartItems[0],lineTotal:3}]},422)
  const last=await overlap(lock,...[a,b].map(who=>()=>post(who,'/sales',saleBody(pid),0)))
  assert.deepEqual(statuses(last),[201,409])
  const winner=last.findIndex(r=>r.status===201)
  const invoice=last[winner].data.invoiceNumber
  const loser=[a,b][1-winner]
  await getApi(loser,'/sales/'+invoice,404)
  await getApi([a,b][winner],'/sales/'+invoice)
  for (const who of [a,b]) assert.equal((await getApi(who,'/sync')).data.data.products[0].stockQuantity,0)
  await eventually(()=>[sa,sb][winner].messages.some(m=>m.topic==='sales'),'authorized sale notification')
  assert.ok(![sa,sb][1-winner].messages.some(m=>m.topic==='sales'))
  assert.ok(![...sa.messages,...sb.messages].some(e=>'actor' in e||'payload' in e||'entityId' in e))
  await reconcile()
  console.log('PASS HTTP bootstrap, roles, sessions, input limits, two live cashiers, last unit, own invoice and scoped notifications')
  const adjustment={quantityChange:10,reason:'Fixture adjustment'}
  const move='/stock/'+pid+'/movements'
  const moves=await overlap(lock,...[admin,adminB].map(who=>()=>post(who,move,adjustment)))
  assert.deepEqual(statuses(moves),[200,200])
  const key=id()
  const duplicates=await overlap(lock,...[a,a].map(who=>()=>post(who,'/sales',saleBody(pid),201,key)))
  assert.equal(duplicates[0].data.saleId,duplicates[1].data.saleId)
  await post(b,'/sales',saleBody(pid),409,key)
  await post(a,'/sales',saleBody(pid,4),409,key)
  const record=(await getApi(a,'/commands/'+key)).data.data
  assert.equal(record.outcome.saleId,duplicates[0].data.saleId)
  await getApi(b,'/commands/'+key,404)
  const saleId=record.outcome.saleId
  const lockBill=s=>'SELECT FROM sales WHERE saleid='+s+' FOR UPDATE'
  const voids=await overlap(lockBill(saleId),...[admin,adminB].map(who=>()=>post(who,'/sales/'+saleId+'/void',{reason:'Test correction'},0)))
  assert.deepEqual(statuses(voids),[200,409])
  assert.equal((await get('SELECT stockquantity FROM products WHERE productid=$1',[pid])).stockquantity,20)
  const debt=(await post(b,'/sales',{...saleBody(pid,0),customerName:'Fixture',customerFatherName:'Fixture',customerPhone:'0000000000'},201)).data
  const payment='/accounts/'+debt.customerId+'/repayments'
  const repayments=await overlap(lockBill(debt.saleId),...[admin,adminB].map(who=>()=>post(who,payment,{amount:3},0)))
  assert.deepEqual(statuses(repayments),[200,422])
  assert.equal((await getApi(admin,'/accounts')).data.data.length,0)
  await reconcile()
  console.log('PASS overlapping network stock, retries, key conflicts, void and debt repayment')

  const patch=(status,roleId=role)=>request(admin,'PATCH','/members/'+bid,{fullName:'Test two',roleId,status},keys())
  await patch('Inactive')
  await getApi(b,'/products',401)
  await request(null,'POST','/v1/sessions',people[1],{},401)
  await eventually(()=>sb.ws.readyState===WebSocket.CLOSED,'revoked socket')
  const manager=(await getApi(admin,'/roles')).data.data.find(r=>r.roleName==='Admin').roleId
  await patch('Active',manager)
  const promoted=await login(people[1])
  await getApi(promoted,'/audit')
  await patch('Active')
  await getApi(promoted,'/audit',401)
  const active=await login(people[1])
  for(let i=0;i<5;i++) await request(null,'POST','/v1/sessions',{...people[1],password:id()},{},401)
  await getApi(active,'/products',401)
  await request(null,'POST','/v1/sessions',people[1],{},429)
  assert.equal((await get('SELECT status FROM users WHERE userid=$1',[bid])).status,'Locked')
  await post(admin,'/members/'+bid+'/unlock',{})
  const [fresh,other]=await Promise.all([login(people[1]),login(people[1])])
  const next=id()
  await post(fresh,'/v1/sessions/current/password',{currentPlain:people[1].password,newPlain:next})
  people[1].password=next
  await getApi(fresh,'/products',401)
  await getApi(other,'/products',401)
  const fix=await request(admin,'POST','/v1/sessions',people[1],{},201)
  assert.ok(fix.token!==admin)
  const digest=require('node:crypto').createHash('sha256').update(fix.token).digest()
  await worker(()=>db.run("UPDATE pos_sessions SET expires_at=now()-interval '1 second' WHERE digest=$1",[digest]))
  await post(fix.token,'/sales',saleBody(pid),401)
  await getApi(admin,'/products')
  await post(admin,'/v1/provisioning',{username:'forbidden',plainPassword:id(),fullName:'Test'},403)
  console.log('PASS inactive, changed permissions, lockout, rate limiting, unlock, fixation, password revocation, expiry and WebSocket disconnect')

  // Discard the response before parsing. Also destroy a request while PostgreSQL
  // is verifiably blocked, then let the original transaction finish.
  for(const during of [false,true]){
    const key=id()
    const gate=await db.getDb().connect()
    try {
      if (during) {await begin(gate);await gate.query(lock)}
      const req=require('node:http').request(server.base+branch+'/sales',{method:'POST',headers:{
        Authorization:'Bearer '+a,'Content-Type':'application/json',...keys(key)}})
      req.on('error',()=>{})
      req.end(JSON.stringify(saleBody(pid)))
      if(during) {
        await eventually(async()=>!!await get("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'"),'in flight checkout')
        req.destroy()
      } else {
        const [reply]=await once(req,'response')
        assert.equal(reply.statusCode,201)
        reply.destroy()
      }
    } finally {if(during) await gate.query('ROLLBACK');gate.release()}
    const lookup=()=>get('SELECT outcome FROM command_receipts WHERE operation_id=$1',[key])
    await eventually(lookup,'durable command after lost connection')
    const original=(await lookup()).outcome
    assert.equal((await post(a,'/sales',saleBody(pid),201,key)).data.saleId,original.saleId)
    assert.equal((await getApi(a,'/commands/'+key)).data.data.outcome.invoiceNumber,original.invoiceNumber)
  }
  await reconcile()
  await eventually(async()=>!(await getApi(admin,'/status')).data.data.pending,'outbox drain')
  const client=new ApiClient(server.base)
  const snapshots=[]
  client.subscribe(s=>snapshots.push(s))
  try {
    await client.ready()
    await client.call('AUTH_LOGIN',people[0])
    await eventually(()=>snapshots.length>0,'client sync')
    const previous=snapshots.at(-1)
    const initialCount=snapshots.length
    process.env.POS_API_PORT=new URL(server.base).port
    server=await restart({worker:false,offline:async()=>{
      await assert.rejects(client.call('SALES_COMPLETE',saleBody(pid),id()),{status:503})
    }})
    await eventually(()=>snapshots.length>initialCount,'first snapshot on reconnect')
    await post(admin,move,{...adjustment,quantityChange:1})
    await eventually(()=>snapshots.at(-1).cursor>previous.cursor,'reconnected client full sync')
    assert.equal(snapshots.at(-1).products[0].stockQuantity,previous.products[0].stockQuantity+1)
  } finally {await client.close()}
  await getApi(a,'/products')
  console.log('PASS unavailable server, connection loss during execution and after commit, same-key recovery, restart and WebSocket reconciliation')

  const head=async()=>(await get('SELECT head FROM branch_streams')).head
  const before=await head()
  await assert.rejects(db.withTx(async tx=>{
    await tx.run("INSERT INTO auditlogs(description,action,entityname,entityid) VALUES('Test','PRODUCT_CREATED','Product','1')")
    await tx.run('SET CONSTRAINTS ALL IMMEDIATE')
    assert.equal(await head(),before+1)
    throw Error('forced rollback')
  }),/forced rollback/)
  assert.equal(await head(),before)
  const abandoned=await lease()
  assert.equal(abandoned.sequence,before)
  server=await restart({worker:false})
  assert.equal(await lease(),undefined)
  const expire=()=>worker(()=>db.run("UPDATE pos_outbox SET available_at=now()-interval '1 second' WHERE published_at IS NULL"))
  await expire()
  assert.equal(await publishNext(async()=>{throw Error('failed broadcast')}),false)
  assert.equal((await get('SELECT attempts FROM pos_outbox WHERE seq=$1',[before])).attempts,2)
  assert.equal(await lease(),undefined)
  await expire()
  let fact
  const deliver=async value=>{fact=value}
  assert.equal((await Promise.all([publishNext(deliver),publishNext(deliver)])).filter(Boolean).length,1)
  assert.equal(fact.id,abandoned.id)
  assert.equal(event.safeParse({...fact,version:0}).success,false)
  assert.equal(event.safeParse({...fact,payload:{}}).success,false)
  const consumer='test-ledger'
  const effect=tx=>tx.run("INSERT INTO auditlogs(description,action,entityname) VALUES('Test','TEST_CONSUMED','Event')")
  await assert.rejects(consume(consumer,fact,async tx=>{await effect(tx);throw Error('retry')}),/retry/)
  assert.equal(await consume(consumer,fact,effect),true)
  assert.equal(await consume(consumer,fact,effect),false)
  await assert.rejects(consume(consumer,{...fact,entityId:'altered'},effect),/mismatch/)
  assert.equal((await get("SELECT count(*) FROM auditlogs WHERE action='TEST_CONSUMED'")).count,1)
  await db.closeDb()
  await getApi(null,'/v1/ready',503)
  await post(a,'/sales',saleBody(pid),503)
  db.initDb()
  await getApi(null,'/v1/ready')
  await reconcile()
  console.log('PASS atomic rollback, leased event recovery, failed handler retry, worker race, inbox deduplication, schema validation, database pool interruption')
  server=await restart({worker:true})
  await require('./contracts.cjs')({server,a,admin,people,request,post,getApi,pid,saleBody,fixture,keys})
  const live=await socket(server.base,a,'settings')
  await request(admin,'PUT','/policies/store',{ShopName:'Verified test store',ShopAddress:'Fixture Street',ShopPhone:'0000000',InvoicePrefix:'INV'},keys())
  await eventually(()=>live.messages.some(m=>m.topic==='settings'),'settings broadcast')
  assert.equal((await getApi(a,'/sync')).data.data.settings.ShopName,'Verified test store')
  live.ws.close()
  const {cpus,totalmem}=require('node:os')
  const round=x=>Math.round(x*100)/100
  function stats(series){
    const sorted=series.slice().sort((x,y)=>x-y)
    return {n:sorted.length,...Object.fromEntries([50,95,99].map(p=>['p'+p,round(sorted[Math.ceil(sorted.length*p/100)-1])]))}
  }
  const customers=[a,admin,adminB,await login(people[1])]
  const latencies=[]
  const cpu=process.cpuUsage()
  const start=performance.now()
  await Promise.all(customers.map(async who=>{
    for(let i=0;i<25;i++){
      const begin=performance.now()
      await getApi(who,'/products')
      latencies.push(performance.now()-begin)
    }
  }))
  const elapsed=performance.now()-start
  const usage=process.cpuUsage(cpu)
  const delays=await all('SELECT extract(epoch FROM published_at-occurred_at)::float8*1000 AS ms FROM pos_outbox WHERE published_at IS NOT NULL')
  console.log('METRICS '+JSON.stringify({hardware:cpus()[0].model,logical:cpus().length,memoryBytes:totalmem(),
    clients:4,products:1,readMs:stats(latencies),errors:0,requestsPerSec:round(100000/elapsed),elapsedMs:round(elapsed),
    cpuMs:round((usage.system+usage.user)/1000),rssBytes:process.memoryUsage().rss,pool:db.getDb().totalCount,
    suiteTransactionMs:stats(transactionTimes),eventMs:stats(delays.map(r=>r.ms)),wsDelay}))
  for(let i=0;i<27;i++) await request(null,'POST','/v1/sessions',{}, {},422)
  await request(null,'POST','/v1/sessions',{}, {},429)
  server=await restart({worker:false})
  await post(admin,move,{...adjustment,quantityChange:1})
  for(let i=0;i<8;i++){
    await expire()
    assert.equal(await publishNext(async()=>{throw Error('down')}),false)
  }
  assert.equal((await getApi(admin,'/status')).data.data.failed,1)
  await expire()
  assert.equal(await lease(),undefined)
  await reconcile()
  console.log('PASS settings notification, bounded login attempts, quarantine after eight failed deliveries and final reconciliation')
}
module.exports=run
