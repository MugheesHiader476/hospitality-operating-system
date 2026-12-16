const assert=require('node:assert/strict')
const {randomUUID:id,createHash}=require('node:crypto')
const {WebSocket}=require('ws')
const {once}=require('node:events')
const {Client}=require('pg')
const {execFileSync}=require('node:child_process')
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const load=name=>require('../services/core-api/dist/packages/'+name)
const db=load('database/database')
const {execution}=load('database/context')
const {authenticate}=load('authentication/sessions')
const proof=token=>createHash('sha256').update(token).digest('hex')
const key=(k=id())=>({'Idempotency-Key':k})
const product=categoryId=>({productName:'Same tea',categoryId,reorderLevel:2,purchasePrice:1,sellingPrice:10,stockQuantity:20})
const bill=(pid,paidAmount=10)=>({cartItems:[{productId:pid,quantity:1,lineDiscount:0,unitPrice:10}],paymentMethod:'Cash',
  paidAmount,customerName:'Same customer',customerFatherName:'Fixture',customerPhone:'0000000000'})
const settings=name=>({ShopName:name,ShopAddress:'Fixture',ShopPhone:'0000000',InvoicePrefix:'SAME'})
const timed=async fn=>{const start=performance.now();await fn();return Math.round((performance.now()-start)*100)/100}
const until=async check=>{
  for(let i=0;i<200;i++){if(await check())return;await wait(25)}
  throw Error('Condition timed out')
}
async function socket(base,token,topics='products,inventory,sales,settings',refused=false){
  const ws=new WebSocket(base.replace('http','ws')+'/v1/branches/local/events?topics='+topics,{headers:{Authorization:'Bearer '+token}})
  ws.on('error',()=>{})
  if(refused){await assert.rejects(once(ws,'open'),/403/);return}
  const messages=[]
  ws.on('message',v=>messages.push(JSON.parse(v.toString())))
  await until(()=>messages.length)
  return {ws,messages}
}
async function context(client,token,scope){
  await client.query("SELECT set_config('pos.proof',$1,true),set_config('pos.tenant',$2,true),set_config('pos.branch',$3,true)",
    [proof(token),String(scope.tenantId),String(scope.branchId)])
}
async function run({server,login,request,credentials,admin,fixtureEnv}){
  require('./guard.cjs')(fixtureEnv)
  const owner=new Client(db.configuration(fixtureEnv))
  await owner.connect()
  try {
    const get=async(who,path,status=200)=>(await request(who,'GET',path,undefined,{},status)).data.data
    const post=(who,path,data,status=200,k)=>request(who,'POST',path,data,key(k),status)
    const put=(who,path,data,status=200)=>request(who,'PUT',path,data,key(),status)
    const patch=(who,path,data,status=200)=>request(who,'PATCH',path,data,key(),status)
    const switchTo=async(who,scope)=> (await post(who,'/v1/sessions/current/scope',scope)).token
    const metric={}
    const a={tenantId:1,branchId:1}
    const ownerB={username:'secondadmin',fullName:'Synthetic Owner',plainPassword:id()}
    const register={owner:ownerB,displayName:'Independent cafe',legalName:'Synthetic B',code:'CAFE',profile:'cafe',locale:'en-PK',zone:'UTC',contact:'',config:{}}
    const setup={'X-Provisioning':fixtureEnv.POS_BOOTSTRAP_SECRET}
    await post(admin,'/v1/tenants',register,403)
    const results=await Promise.all([1,2].map(()=>request(null,'POST','/v1/tenants',register,setup,0)))
    assert.deepEqual(results.map(x=>x.status).sort(),[201,409])
    const b=results.find(x=>x.status===201).data.data
    const other=await login({username:ownerB.username,password:ownerB.plainPassword})
    assert.equal((await get(other,'/organization')).code,'CAFE')
    await patch(other,'/organization',{displayName:'Cafe B',legalName:'Owner B',contact:'',config:{timeFormat:'12h'}})
    const props={name:'Hotel',address:'Fixture',config:{receiptLanguage:'en-GB',retentionDays:800}}
    const propertyId=(await post(admin,'/properties',props,201)).data.data.propertyId
    const branch={propertyId,code:'LOBBY',name:'Hotel dining',zone:'Asia/Karachi',locale:'en-PK',contact:'',config:{timeFormat:'12h'}}
    await post(other,'/outlets',branch,404)
    await post(admin,'/outlets',{...branch,zone:'Not/AZone'},422)
    const c={tenantId:1,branchId:(await post(admin,'/outlets',branch,201)).data.data.branchId}
    await patch(admin,'/properties/'+propertyId,{...props,status:'active'})
    await patch(admin,'/outlets/'+c.branchId,{...branch,status:'active'})
    assert.equal((await get(admin,'/outlets')).length,2)
    assert.equal((await get(other,'/properties')).length,1)
    await post(other,'/v1/sessions/current/scope',c,403)
    await post(admin,'/v1/sessions/current/scope',b,403)
    for(const [path,fields] of [['/outlets/'+c.branchId,branch],['/properties/'+propertyId,props]]){
      const stale=await switchTo(await login(credentials),c)
      await patch(admin,path,{...fields,status:'suspended'})
      await get(stale,'/products',401)
      await patch(admin,path,{...fields,status:'active'})
      await get(stale,'/products',401)
    }
    console.log('PASS suspension and reactivation never restore old sessions')
    const starter=await login(credentials)
    let lobby
    metric.switchMs=await timed(async()=>{lobby=await switchTo(starter,c)})
    await get(starter,'/products',401)
    const config=await get(lobby,'/configuration')
    assert.equal(config.receiptLanguage,'en-GB')
    assert.equal(config.timeFormat,'12h')
    await put(lobby,'/preferences',{timeFormat:'24h'})
    assert.equal((await get(lobby,'/configuration')).timeFormat,'24h')
    const branches=[a,b,c],tokens=[admin,other,lobby]
    const roles=await get(admin,'/roles')
    const cashier=roles.find(x=>x.roleName==='Cashier').roleId
    const person={username:'crossuser',fullName:'Shared cashier',roleId:cashier,plainPassword:id()}
    await post(admin,'/members',person,201)
    const member=(role,active=true)=>({username:person.username,role,active,denied:[]})
    await put(other,'/access-roles',{name:'Clerk',grants:['products.view','settings.view','sales.view']})
    assert.ok((await get(other,'/access-roles')).some(x=>x.name==='Clerk'))
    assert.ok((await get(other,'/permissions')).includes('sales.create'))
    await put(other,'/access-roles',{name:'Clerk',grants:['tenant.manage']},403)
    await put(other,'/memberships',{...member('Clerk'),denied:['sales.view']})
    await put(admin,'/memberships',{...member('Cashier'),username:credentials.username},403)
    const memberId=(await get(other,'/memberships')).find(x=>x.username===person.username).userId
    assert.ok(!(await get(other,'/members')).some(x=>x.userId===memberId))
    await patch(other,'/members/'+memberId,{fullName:'No',roleId:cashier,status:'Inactive'},403)
    const multi=await login({username:person.username,password:person.plainPassword})
    assert.equal((await get(multi,'/v1/sessions/current/scopes')).length,2)
    const shared=await switchTo(multi,b)
    await get(multi,'/products',401)
    await put(shared,'/memberships',member('Admin'),403)
    await post(shared,'/sales',{},403)
    await post(shared,'/v1/sessions/current/scope',c,403)
    await get(shared,'/sales',403)
    await socket(server.base,shared,'sales',true)
    const watcher=await socket(server.base,shared,'products,settings')
    await put(other,'/access-roles',{name:'Clerk',grants:['settings.view']})
    await get(shared,'/products',401)
    await until(()=>watcher.ws.readyState===WebSocket.CLOSED)
    console.log('PASS competing tenant provisioning, property and branch boundaries, hierarchy, owner protection, delegated grants, rotated sessions and socket revocation')
    const reissued=await switchTo(await login({username:person.username,password:person.plainPassword}),b)
    await get(reissued,'/products',403)
    await get(reissued,'/policies/store')
    console.log('PASS individual denial on REST and socket, reduced custom role on reauthentication')
    const device=(await post(admin,'/devices',{kind:'pos',label:'Fixture till',config:{}},201)).data.data
    await post(admin,'/devices/seen',{deviceId:device.id})
    await post(other,'/devices/revoke',{deviceId:device.id},404)
    await post(lobby,'/devices/seen',{deviceId:device.id},404)
    await post(admin,'/devices/seen',{deviceId:device.id,tenantId:b.tenantId},422)
    await post(admin,'/devices/revoke',{deviceId:device.id})
    await post(admin,'/devices/seen',{deviceId:device.id},404)
    assert.ok((await get(admin,'/devices'))[0].revokedAt)
    assert.equal((await get(other,'/devices')).length,0)
    assert.deepEqual((await get(other,'/categories')).map(x=>x.categoryName),['General'])
    const category=(await post(admin,'/categories',{name:'Drinks'},201)).data.data.categoryId
    const otherCat=(await get(other,'/categories'))[0].categoryId
    await post(other,'/products',product(category),422)
    await post(admin,'/products',product(category),201)
    const catalogueId=(await get(admin,'/catalogue'))[0].catalogueId
    await post(other,'/products',{...product(otherCat),catalogueId},404)
    await post(lobby,'/products',{...product(category),catalogueId},201)
    await post(other,'/products',product(otherCat),201)
    const ids=[]
    for(const [i,token] of tokens.entries()){
      const products=await get(token,'/products')
      assert.equal(products.length,1)
      ids.push(products[0].productId)
      await put(token,'/policies/store',settings('Branch '+i))
      assert.equal((await get(token,'/policies/store')).ShopName,'Branch '+i)
      await until(async()=>!(await get(token,'/status')).pending)
    }
    assert.equal(new Set(ids).size,3)
    await post(admin,'/sales',bill(ids[1]),409)
    await get(admin,'/products/'+ids[2],404)
    await post(admin,'/stock/'+ids[1]+'/movements',{quantityChange:1,reason:'Test move'},404)
    await socket(server.base,admin,'products&branchId='+b.branchId,true)
    const sockets=await Promise.all(tokens.map(token=>socket(server.base,token)))
    metric.notificationMs=await timed(async()=>{
      await post(admin,'/stock/'+ids[0]+'/movements',{quantityChange:1,reason:'Test movement'})
      await until(()=>sockets[0].messages.some(x=>x.type==='invalidate'))
    })
    assert.equal(sockets[1].messages.length,1)
    assert.equal(sockets[2].messages.length,1)
    const same=id()
    const sales=[]
    const gate=async(sql,actions,n=actions.length)=>{
      await owner.query('BEGIN')
      let result
      try {
        await owner.query(sql)
        result=Promise.all(actions.map(f=>f()))
        await until(async()=>Number((await owner.query('SELECT count(DISTINCT pid) FROM pg_locks WHERE NOT granted')).rows[0].count)>=n)
      } finally {await owner.query('ROLLBACK')}
      return result
    }
    metric.threeBranchCheckoutMs=await timed(async()=>{
      sales.push(...(await gate('SELECT FROM products FOR UPDATE',tokens.map((token,i)=>()=>post(token,'/sales',{...bill(ids[i],4),customerFatherName:['AlphaFamily','BetaFamily','GammaFamily'][i]},201,same)))).map(r=>r.data))
    })
    for(const [i,token] of tokens.entries()){
      assert.equal((await get(token,'/commands/'+same)).outcome.saleId,sales[i].saleId)
      assert.equal((await get(token,'/accounts'))[0].amountToBePaid,6)
      assert.equal((await get(token,'/sales/'+sales[i].invoiceNumber)).saleId,sales[i].saleId)
    }
    await post(admin,'/sales/'+sales[1].saleId+'/void',{reason:'Forbidden'},409)
    await post(admin,'/accounts/'+sales[2].customerId+'/repayments',{amount:2},422)
    await gate('SELECT FROM sales FOR UPDATE',tokens.map((token,i)=>()=>post(token,'/accounts/'+sales[i].customerId+'/repayments',{amount:2})))
    await gate('SELECT FROM products FOR UPDATE',tokens.map((token,i)=>()=>post(token,'/stock/'+ids[i]+'/movements',{quantityChange:3,reason:'Replenish'})))
    const cash=await Promise.all(tokens.map((token,i)=>post(token,'/sales',bill(ids[i]),201)))
    await gate('SELECT FROM sales FOR UPDATE',tokens.map((token,i)=>()=>post(token,'/sales/'+cash[i].data.saleId+'/void',{reason:'Void once'})))
    await Promise.all(tokens.map(async(token,i)=>{
      await until(async()=>!(await get(token,'/status')).pending)
      const list=sockets[i].messages
      assert.ok(list.every(ev=>ev.branchId===branches[i].branchId&&ev.tenantId===branches[i].tenantId))
      assert.ok(list.some(ev=>ev.topic==='sales'))
      sockets[i].ws.close()
      assert.equal((await get(token,'/accounts'))[0].amountToBePaid,4)
      assert.equal((await get(token,'/products'))[0].stockQuantity,i===0?23:22)
      assert.equal((await get(token,'/reports/dashboard')).todayNetSales,10)
    }))
    console.log('PASS three concurrent branches, independent duplicate names, stock, invoices, same command UUID, payments, voids, devices and event scopes')
    await verify({owner,fixtureEnv,server,tokens,ids,branches,metric,person,member,post,get,put,request,gate,login,credentials,switchTo})
  }finally{await owner.end()}
}
module.exports=run

async function verify({server,owner,fixtureEnv,tokens,ids,branches,metric,person,member,post,get,put,request,gate,login,credentials,switchTo}){
  const [a,b,c]=branches
  const [admin,other,lobby]=tokens
  const {routes}=load('contracts/routes')
  let denied=0
  for(const route of Object.values(routes)){
    if(!route.path.startsWith('/v1/branches/local/'))continue
    const path=route.path.replace(/:\w+/g,'1')
    await request(admin,route.method,path,route.method==='GET'?undefined:{},{'X-Branch-Id':String(b.branchId),'X-Tenant-Id':String(b.tenantId)},403)
    denied++
  }
  await get(admin,'/v1/branches/'+b.branchId+'/products',404)
  await post(admin,'/products',{...product(1),tenantId:b.tenantId},422)
  await post(admin,'/sales',{...bill(ids[0]),branchId:c.branchId},422)
  const client=await db.getDb().connect()
  try{
    for(const name of ['sales','products','customers','payments','auditlogs','users','pos_outbox','settings','devices','categories','command_receipts'])
      assert.equal((await client.query('SELECT 1 FROM '+name)).rowCount,0)
    await assert.rejects(client.query('DELETE FROM auditlogs WHERE false'),{code:'42501'})
    await assert.rejects(client.query('UPDATE auditlogs SET action=action WHERE false'),{code:'42501'})
    await assert.rejects(client.query('SELECT digest FROM pos_sessions'),{code:'42501'})
    await assert.rejects(client.query('SELECT * FROM branch_members'),{code:'42501'})
    await assert.rejects(client.query("INSERT INTO categories(categoryname) VALUES('forbidden')"),{code:'42501'})
    await client.query('BEGIN')
    await context(client,admin,b)
    assert.equal((await client.query('SELECT * FROM sales')).rowCount,0)
    await client.query('ROLLBACK')
    for(let i=0;i<12;i++){
      const n=i%3
      await client.query('BEGIN')
      await context(client,tokens[n],branches[n])
      const rows=(await client.query('SELECT productid FROM products')).rows
      assert.deepEqual(rows,[{productid:ids[n]}])
      if(!i) {
        const result=await client.query('EXPLAIN (ANALYZE,FORMAT JSON) SELECT productid FROM products WHERE productid=$1',[ids[n]])
        const plan=result.rows[0]['QUERY PLAN'][0]
        metric.productPlan={node:plan.Plan['Node Type'],index:plan.Plan['Index Name'],ms:plan['Execution Time']}
      }
      await client.query(i%2?'COMMIT':'ROLLBACK')
      assert.equal((await client.query('SELECT 1 FROM products')).rowCount,0)
    }
    await client.query('BEGIN')
    await context(client,admin,a)
    assert.equal((await client.query('UPDATE products SET stockquantity=0 WHERE productid=$1',[ids[1]])).rowCount,0)
    await assert.rejects(client.query("INSERT INTO categories(tenant_id,categoryname) VALUES($1,'Rejected')",[b.tenantId]),{code:'42501'})
    await client.query('ROLLBACK')
    const foreign=(await owner.query('SELECT saleid FROM sales WHERE branch_id=$1 LIMIT 1',[b.branchId])).rows[0].saleid
    await client.query('BEGIN')
    await context(client,admin,a)
    await assert.rejects(client.query("INSERT INTO payments(saleid,paymentmethod,amount) VALUES($1,'Cash',1)",[foreign]),{code:'23503'})
    await client.query('ROLLBACK')
    await assert.rejects(owner.query("INSERT INTO payments(tenant_id,branch_id,saleid,paymentmethod,amount) VALUES(1,1,$1,'Cash',1)",[foreign]),{code:'23503'})
    await assert.rejects(owner.query('INSERT INTO branch_members(tenant_id,branch_id,userid,role_name) VALUES(1,$1,1,\'Admin\')',[b.branchId]),{code:'23503'})
  } finally {client.release()}
  console.log('PASS '+denied+' branch endpoint override denials, missing/forged scope, reused connection after commit and rollback, same-scope composite keys')
  const adminCtx=await authenticate(admin,'api',id(),false)
  const scoped=fn=>execution.run(adminCtx,fn)
  const today=(await scoped(()=>db.get('SELECT current_date AS day'))).day
  const dates={start:today,end:today}
  const backup=(await post(admin,'/backup-jobs',{},201)).data.data
  assert.equal((await get(other,'/backup-jobs')).length,0)
  await post(other,'/backup-jobs/verify',{name:backup.backupPath},422)
  await post(other,'/backup-jobs/restore',{},404)
  const fs=require('node:fs')
  const doc=JSON.parse(fs.readFileSync(fixtureEnv.POS_DATA_DIR+'/tenant-1-branch-1/Backups/'+backup.backupPath,'utf8'))
  assert.equal(doc.format,'branch-export-v1')
  assert.ok(!doc.tables.users)
  for(const rows of Object.values(doc.tables)) for(const row of rows){
    assert.equal(row.tenant_id,1)
    if(row.branch_id)assert.equal(row.branch_id,1)
  }
  for(const [i,who] of tokens.entries()){
    const data=(await post(who,'/exports/workbook',{})).data.data.content
    const audit=await get(who,'/audit')
    assert.ok(audit.some(x=>x.action==='SALE_COMPLETED'))
    const allowed=new Set((await owner.query('SELECT auditlogid FROM auditlogs WHERE tenant_id=$1 AND branch_id=$2',[branches[i].tenantId,branches[i].branchId])).rows.map(r=>r.auditlogid))
    assert.ok(audit.every(row=>allowed.has(row.auditLogId)))
    assert.ok(data.includes('Same customer'))
    for(const [j,marker] of ['AlphaFamily','BetaFamily','GammaFamily'].entries())
      assert.equal(data.includes(marker),i===j,'workbook customer scope')
    if(i!==0)assert.ok(!data.includes('Fixture till'))
  }
  console.log('PASS each workbook contains its own customer marker and excludes both others')
  const pdf=async()=>{
    const res=await fetch(server.base+'/v1/branches/local/exports/sales',{method:'POST',headers:{Authorization:'Bearer '+admin,
      'Content-Type':'application/json',Accept:'application/pdf'},body:JSON.stringify(dates)})
    if(!res.ok)throw Error('PDF failure '+res.status+' '+(await res.json()).code)
    const text=execFileSync('pdftotext',['-','-'],{input:Buffer.from(await res.arrayBuffer()),encoding:'utf8'})
    assert.ok(text.includes('Branch 0')&&!text.includes('Branch 1')&&text.includes('10.00'))
  }
  const font=process.env.POS_REPORT_FONT
  try{
    process.env.POS_REPORT_FONT='/missing/synthetic-fixture.ttf'
    const failure=await request(admin,'POST','/exports/sales',dates,{Accept:'application/pdf'},503)
    assert.equal(failure.data.code,'UNAVAILABLE')
    assert.ok(!JSON.stringify(failure.data).includes('synthetic-fixture'))
  } finally {
    if(font===undefined)delete process.env.POS_REPORT_FONT
    else process.env.POS_REPORT_FONT=font
  }
  for(let i=0;i<3;i++)await Promise.all([pdf(),pdf(),pdf(),pdf()])
  assert.equal(db.getDb().waitingCount,0)
  console.log('PASS scoped exports, audit and history, three waves of four concurrent PDFs checked for branch and amounts')
  const cross=await login({username:person.username,password:person.plainPassword})
  const move='/stock/'+ids[0]+'/movements'
  const blocker=await owner.query('SELECT count(*) FROM products')
  assert.equal(Number(blocker.rows[0].count),3)
  await owner.query('BEGIN')
  let checkout,revoke
  try{
    await owner.query('SELECT FROM products WHERE productid=$1 FOR UPDATE',[ids[0]])
    checkout=post(cross,'/sales',bill(ids[0]),201)
    await until(async()=>(await owner.query('SELECT 1 FROM pg_locks WHERE NOT granted')).rowCount>=1)
    revoke=put(admin,'/memberships',member('Cashier',false))
    await until(async()=>(await owner.query('SELECT 1 FROM pg_locks WHERE NOT granted')).rowCount>=2)
  } finally{await owner.query('ROLLBACK')}
  await Promise.all([checkout,revoke])
  await get(cross,'/sales',401)
  await post(cross,move,{quantityChange:1,reason:'Denied'},401)
  const repeat=await login(credentials)
  const moves=await Promise.all([a,c].map(scope=>post(repeat,'/v1/sessions/current/scope',scope,0)))
  assert.equal(moves.filter(r=>r.status===200).length,1)
  assert.deepEqual(moves.map(r=>r.status).sort(),[200,401])
  await get(repeat,'/products',401)
  await gate('SELECT FROM users WHERE userid='+Number((await owner.query('SELECT userid FROM users WHERE username=$1',[person.username])).rows[0].userid)+' FOR UPDATE',
    [true,false].map(active=>()=>put(admin,'/memberships',member('Cashier',active))))
  const reauth=await login(credentials)
  const alt=await switchTo(reauth,c)
  assert.equal((await get(alt,'/products'))[0].productId,ids[2])
  console.log('PASS in-flight checkout and revocation ordering, racing switches and concurrent membership assignment')
  metric.authMs=await timed(()=>get(admin,'/v1/sessions/current'))
  metric.productsMs=await timed(()=>get(admin,'/products'))
  metric.checkoutMs=await timed(()=>post(lobby,'/sales',bill(ids[2]),201))
  metric.reportMs=await timed(()=>get(admin,'/reports/dashboard'))
  metric.poolConnections=db.getDb().totalCount
  metric.poolWaiting=db.getDb().waitingCount
  console.log('P3METRIC '+JSON.stringify(metric))
  await until(async()=>!(await owner.query('SELECT 1 FROM pos_outbox WHERE published_at IS NULL')).rowCount)
  for(const sql of [
    'SELECT FROM products p WHERE stockquantity<0 OR stockquantity<>(SELECT sum(quantitychange) FROM inventorytransactions i WHERE i.productid=p.productid AND i.branch_id=p.branch_id)',
    'SELECT FROM sales s WHERE paidamount-changeamount<>(SELECT sum(amount) FROM payments p WHERE p.saleid=s.saleid AND p.branch_id=s.branch_id)',
    'SELECT FROM sales GROUP BY tenant_id,branch_id,invoicenumber HAVING count(*)>1',
    "SELECT FROM sales s WHERE NOT EXISTS(SELECT FROM pos_outbox e WHERE e.tenant_id=s.tenant_id AND e.branch_id=s.branch_id AND e.kind='sale.finalized' AND e.entity_id=s.saleid::text)",
    'SELECT FROM branch_streams b WHERE head<>(SELECT count(*) FROM pos_outbox e WHERE e.branch_id=b.branch_id)'
  ])assert.equal((await owner.query(sql)).rowCount,0,sql)
  await restore(owner,fixtureEnv)
}
async function restore(owner,env){
  require('./guard.cjs')(env)
  const cfg=db.configuration(env)
  const target=env.POS_RECOVERY_DB
  assert.equal(target,'recovery_'+env.POS_TEST_ID)
  const host=cfg.host+'/recovery'
  const recovery=new Client({...cfg,database:target,host})
  await recovery.connect()
  try{
    const row=(await recovery.query(`SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()
      AND current_user=pg_get_userbyid(datdba) AND inet_server_addr() IS NULL AND current_setting('listen_addresses')=''
      AND NOT EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace)`)).rows[0]
    assert.equal(row?.marker,'securestore-disposable:'+target)
    const file=env.POS_DATA_DIR+'/maintenance.dump'
    const options={env:{PATH:env.PATH,PGPASSWORD:cfg.password},stdio:'pipe',timeout:30000}
    const args=['--no-password','-U',cfg.user,'-p','5432']
    execFileSync('pg_dump',[...args,'-h',cfg.host,'-d',cfg.database,'-Fc','-f',file],options)
    execFileSync('pg_restore',[...args,'-h',host,'-d',target,'--no-owner','--no-privileges','--single-transaction',file],options)
    const snapshot=async client=>{
      const tables=(await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows
      const hashes={}
      for(const {tablename} of tables){
        assert.match(tablename,/^[a-z_]+$/)
        hashes[tablename]=(await client.query(`SELECT count(*) AS records,md5(string_agg(to_jsonb(t)::text,'' ORDER BY to_jsonb(t)::text)) AS digest FROM ${tablename} t`)).rows[0]
      }
      return hashes
    }
    const before=await snapshot(owner)
    assert.deepEqual(await snapshot(recovery),before)
    await load('database/v4').verifyV4({all:async(sql,params)=>(await recovery.query(sql,params)).rows})
    console.log('PASS isolated infrastructure restore and reconciliation of '+Object.keys(before).length+' tables, including tenant, roles, devices and ledgers')
  }finally{await recovery.end()}
}
