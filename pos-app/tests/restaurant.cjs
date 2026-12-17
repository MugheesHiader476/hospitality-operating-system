require('./guard.cjs')()
const step=label=>console.log('STEP '+new Date().toISOString().slice(11,23)+' '+label)
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {execFileSync,spawn}=require('node:child_process')
const {once}=require('node:events')
const path=require('node:path')
const pg=require('pg')
const load=file=>require('../services/core-api/dist/'+file)
const provisioning=process.env.POS_BOOTSTRAP_SECRET
const connection=load('packages/database/database').configuration()
const testEnv={...process.env}
let server
let owner
let retail
let fixturePassword
let secondFixture

async function request(token,method,route,body,status=200,key=randomUUID()) {
  const headers={'Content-Type':'application/json','Idempotency-Key':key}
  if(token)headers.Authorization='Bearer '+token
  else headers['X-Provisioning']=provisioning
  const response=await fetch(server.base+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)})
  const result=await response.json()
  assert.equal(response.status,status,method+' '+route+' '+JSON.stringify(result))
  return {data:result.data,token:response.headers.get('x-session-token'),user:result.user}
}
const base='/v1/branches/local/'
const restaurant=base+'restaurant'
const read=(who,route)=>request(who,'GET',restaurant+route).then(x=>x.data)
const write=(who,route,body={},status=200,key,method='POST')=>request(who,method,restaurant+route,body,status,key).then(x=>x.data)
const put=(who,route,body,status=200,key)=>write(who,route,body,status,key,'PUT')
const id=async promise=>(await promise).id

async function provision(code) {
  const password=randomUUID()
  const username='owner'+code.toLowerCase()
  const created=await request(null,'POST','/v1/tenants',{code,profile:'restaurant',displayName:'Training '+code,legalName:'Fixture '+code,
    locale:'en-PK',zone:'Asia/Karachi',contact:'',config:{},owner:{username,fullName:'Training Owner '+code,plainPassword:password}},201)
  const logged=await request(null,'POST','/v1/sessions',{username,password},201)
  assert.equal(logged.user.activeScope.restaurant,true)
  return {...created.data,token:logged.token,username,password}
}
async function member(tenant,name,grants) {
  const password=randomUUID()
  const roles=(await request(tenant.token,'GET',base+'roles')).data
  await request(tenant.token,'POST',base+'members',{username:name,fullName:'Training '+name,plainPassword:password,roleId:roles.find(r=>r.roleName==='Cashier').roleId},201)
  await request(tenant.token,'PUT',base+'access-roles',{name,grants})
  await request(tenant.token,'PUT',base+'memberships',{username:name,role:name,active:true,denied:[]})
  return (await request(null,'POST','/v1/sessions',{username:name,password},201)).token
}
async function catalog(token) {
  const ingredient=await id(put(token,'/ingredients',{name:'Flour',category:'Dry store',unit:'g',purchaseUnit:'kg',purchaseFactor:1000,
    storage:'Shelf',active:true,cost:0.25,minimum:25}))
  await write(token,'/ingredient-movements',{id:ingredient,kind:'receipt',amount:1,unit:'purchase',reason:'Training delivery'})
  const menu=await id(put(token,'/menus',{name:'Dinner',active:true,starts:null,ends:null}))
  const category=await id(put(token,'/categories',{menuId:menu,name:'Mains',active:true}))
  const station=await id(put(token,'/stations',{name:'Hearth',active:true}))
  const item=await id(put(token,'/items',{categoryId:category,stationId:station,name:'Flatbread',description:'Wood-fired',
    serving:'One',dietary:'Vegetarian',allergens:'Wheat',prep:'Warm plate',available:true,price:100.03}))
  await write(token,'/recipes',{itemId:item,yieldCount:3,ingredients:[{ingredientId:ingredient,amount:750.25}]})
  const group=await id(put(token,'/modifier-groups',{itemId:item,name:'Side',min:1,max:1}))
  const option=await id(put(token,'/modifier-options',{groupId:group,name:'Crust',price:5.03,active:true,prep:'Extra crisp',
    ingredientId:ingredient,delta:25.1,exclusion:'crust'}))
  const table=await id(put(token,'/tables',{name:'Window',capacity:4,active:true}))
  const itemRow=(await read(token,'/menus')).items.find(x=>x.id===item)
  assert.equal(itemRow.orderable,true)
  return {ingredient, item, station, option, table, group, category,revision:itemRow.revision}
}
function requestLine(fixture,quantity=1) {
  return {itemId:fixture.item,revision:fixture.revision,quantity,options:[fixture.option],course:'Main',instructions:'Serve warm'}
}

async function exercise(primary,other,fixture) {
  const {token}=primary
  const waiter=await member(primary,'Waiter',['restaurant.view','dining.manage','order.write','order.cancel','delivery.confirm','delivery.correct'])
  const kitchen=await member(primary,'Cook',['restaurant.view','kitchen.work'])
  const cashier=await member(primary,'Till',['restaurant.view','bill.issue','bill.split','bill.pay'])
  await write(other.token,'/recipes',{itemId:fixture.item,yieldCount:1,ingredients:[{ingredientId:fixture.ingredient,amount:1}]},404)
  await request(other.token,'GET',restaurant+'/sessions/999/orders',undefined,404)
  await request(retail,'GET',restaurant+'/menus',undefined,403)
  await write(waiter,'/sessions/1/bills',{},403)
  const {WebSocket}=require('ws')
  const ws=new WebSocket(server.base.replace('http','ws')+'/v1/branches/local/events?topics=restaurant',{headers:{Authorization:'Bearer '+kitchen}})
  let events=[]
  ws.on('message',message=>events.push(JSON.parse(message)))
  await once(ws,'open')
  try {
    const start=performance.now()
    const {table,ingredient}=fixture
    const [a,b]=await Promise.all([0,1].map(()=>fetch(server.base+restaurant+'/sessions',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+waiter,'Idempotency-Key':randomUUID()},
      body:JSON.stringify({mode:'dine-in',guests:4,tableId:table}),signal:AbortSignal.timeout(15000)
    })))
    assert.deepEqual([a.status,b.status].sort(),[200,409])
    const session=(await (a.ok?a:b).json()).data.id
    step('concurrent seating resolved')
    await request(other.token,'GET',restaurant+'/sessions/'+session+'/orders',undefined,404)
    await write(waiter,'/orders',{sessionId:session,lines:[{...requestLine(fixture),options:[]}]},422)
    await write(waiter,'/orders',{sessionId:session,lines:[{...requestLine(fixture),price:1}]},422)
    const body={sessionId:session,lines:[requestLine(fixture,2)]}
    const orderKey=randomUUID()
    const order=await id(write(waiter,'/orders',body,200,orderKey))
    assert.equal(await id(write(waiter,'/orders',body,200,orderKey)),order)
    await write(waiter,'/orders',{...body,lines:[requestLine(fixture)]},409,orderKey)
    const submitKey=randomUUID()
    const submitted=await Promise.all([1,2].map(()=>write(waiter,'/orders/'+order+'/submit',{},200,submitKey)))
    assert.equal(submitted[0].id,submitted[1].id)
    const tickets=await read(kitchen,'/kitchen')
    step('duplicate submission checked')
    assert.equal(tickets.length,1)
    assert.equal(tickets[0].lines.length,2)
    assert.equal(tickets[0].lines[0].options[0].name,'Crust')
    assert.ok(!Object.hasOwn(tickets[0].lines[0],'price'))
    const [first,second]=tickets[0].lines.map(l=>l.id)
    const stock=async()=> (await read(token,'/ingredients')).ingredients.find(x=>x.id===ingredient)
    assert.equal((await stock()).reserved,550.366668)
    const kitchenStep=(line,stage)=>write(kitchen,'/kitchen/items/'+line+'/state',{stage})
    const delivery=(line,stage)=>write(waiter,'/order-items/'+line+'/delivery',{stage})
    const fulfill=async line=>{
      for(const stage of ['accepted','preparing','ready'])await kitchenStep(line,stage)
      await delivery(line,'collected');await delivery(line,'served')
    }
    await fulfill(first)
    step('first line fulfilled')
    assert.equal((await stock()).onHand,724.816666)
    assert.equal((await stock()).reserved,275.183334)
    assert.equal((await read(waiter,'/sessions/'+session+'/orders'))[0].lines[0].status,'served')
    await write(waiter,'/order-items/'+second+'/cancel',{reason:'Changed selection'})
    assert.equal((await stock()).reserved,0)
    assert.equal((await stock()).onHand,724.816666)
    const add=await id(write(waiter,'/orders',{sessionId:session,lines:[requestLine(fixture,2)]}))
    await write(waiter,'/orders/'+add+'/submit')
    const [third,fourth]=(await read(kitchen,'/kitchen')).find(t=>t.orderId===add).lines.map(l=>l.id)
    await fulfill(third)
    await kitchenStep(fourth,'accepted');await kitchenStep(fourth,'preparing')
    await write(waiter,'/order-items/'+fourth+'/cancel',{reason:'Food discarded'})
    assert.equal((await stock()).onHand,174.449998)
    assert.ok((await read(token,'/ingredients')).movements.some(m=>m.kind==='prepared_waste'))
    const tooMuch=await id(write(waiter,'/orders',{sessionId:session,lines:[requestLine(fixture)]}))
    await write(waiter,'/orders/'+tooMuch+'/submit',{},409)
    const draft=(await read(waiter,'/sessions/'+session+'/orders')).find(o=>o.id===tooMuch)
    await write(waiter,'/order-items/'+draft.lines[0].id+'/cancel',{reason:'Shortage'})
    await request(token,'PUT',base+'policies/store',{...(await request(token,'GET',base+'policies/store')).data,TaxPercent:'10',ShopAddress:'Training address',ShopPhone:'0000000'})
    step('split billing')
    const firstBill=await id(write(cashier,'/sessions/'+session+'/bills',{lines:[first]}))
    const secondBill=await id(write(cashier,'/sessions/'+session+'/bills',{}))
    await write(cashier,'/sessions/'+session+'/bills',{lines:[first]},409)
    const before=await read(cashier,'/sessions/'+session+'/bills')
    assert.equal(before.length,2)
    assert.deepEqual(before.map(b=>[b.subtotal,b.tax,b.total,b.due]),[[105.06,10.51,115.57,115.57],[105.06,10.51,115.57,115.57]])
    const paymentKey=randomUUID()
    const partial=await write(cashier,'/bills/'+firstBill+'/payments',{tender:50,expectedDue:115.57},200,paymentKey)
    assert.equal(partial.due,65.57)
    assert.deepEqual(await write(cashier,'/bills/'+firstBill+'/payments',{tender:50,expectedDue:115.57},200,paymentKey),partial)
    const finish=await write(cashier,'/bills/'+firstBill+'/payments',{tender:70,expectedDue:65.57})
    assert.deepEqual([finish.due,finish.paid,finish.change,finish.payments.length],[0,115.57,4.43,2])
    step('concurrent settlement')
    const concurrent=await Promise.all([0,1].map(()=>fetch(server.base+restaurant+'/bills/'+secondBill+'/payments',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+cashier,'Idempotency-Key':randomUUID()},
      body:JSON.stringify({tender:115.57,expectedDue:115.57}),signal:AbortSignal.timeout(15000)
    })))
    assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409])
    const settled=await read(token,'/report')
    assert.equal(settled.dineIn,231.14)
    assert.equal(settled.collected,231.14)
    const ledger=(await owner.query(`SELECT
      (SELECT count(*) FROM sales WHERE NOT isvoided AND paymentstatus='Pending' AND paidamount-changeamount>=nettotal)::int AS overpaid,
      (SELECT count(*) FROM sales s WHERE paymentstatus='Completed' AND paidamount-changeamount<>nettotal)::int AS unbalanced,
      (SELECT count(*) FROM sales s WHERE (SELECT coalesce(sum(amount),0) FROM payments p WHERE p.saleid=s.saleid)<>s.paidamount-s.changeamount)::int AS unmatched,
      (SELECT count(*) FROM rest_bill_lines GROUP BY line_id HAVING count(*)>1 LIMIT 1)::int AS doubled`)).rows[0]
    assert.deepEqual(ledger,{overpaid:0,unbalanced:0,unmatched:0,doubled:null})
    assert.equal((await read(waiter,'/room')).tables[0].sessionId,session)
    await write(waiter,'/sessions/'+session+'/departure')
    await write(token,'/tables/'+table+'/cleaning',{stage:'cleaning'})
    await write(token,'/tables/'+table+'/cleaning',{stage:'ready'},409)
    await write(waiter,'/sessions/'+session+'/close')
    await write(token,'/tables/'+table+'/cleaning',{stage:'ready'})
    assert.equal((await read(waiter,'/room')).tables[0].readiness,'ready')
    console.log('PASS concurrent seating, dine-in, stock reservation and consumption, staged service, split bills and idempotent cash')
    await write(token,'/ingredient-movements',{id:ingredient,kind:'receipt',unit:'stock',amount:1000,reason:'Replenishment'})
    step('takeaway lifecycle')
    const takeaway=await id(write(waiter,'/sessions',{mode:'takeaway',guests:1}))
    const old=await id(write(waiter,'/orders',{sessionId:takeaway,lines:[requestLine(fixture)]}))
    await write(waiter,'/orders/'+old+'/submit')
    await write(token,'/recipes',{itemId:fixture.item,yieldCount:1,ingredients:[{ingredientId:ingredient,amount:90}]})
    const oldLine=(await read(kitchen,'/kitchen')).find(k=>k.orderId===old).lines[0].id
    await fulfill(oldLine)
    assert.equal((await stock()).onHand,899.266664)
    const bill=await id(write(cashier,'/sessions/'+takeaway+'/bills'))
    await write(cashier,'/bills/'+bill+'/payments',{tender:115.57,expectedDue:115.57})
    await write(waiter,'/sessions/'+takeaway+'/departure')
    await write(waiter,'/sessions/'+takeaway+'/close')
    assert.equal((await read(token,'/report')).takeaway,115.57)
    step('contention scenarios')
    const race=calls=>Promise.all(calls.map(([who,route,body])=>fetch(server.base+restaurant+route,{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+who,'Idempotency-Key':randomUUID()},
      body:JSON.stringify(body),signal:AbortSignal.timeout(15000)}).then(async r=>({status:r.status,body:await r.json()}))))
    // Scarce ingredients: two submissions that each fit alone but not together.
    const current={...fixture,revision:(await read(token,'/menus')).items.find(x=>x.id===fixture.item).revision}
    const perUnit=115.1
    const available=(await stock()).onHand-(await stock()).reserved
    const units=Math.floor(available/perUnit/2)+1
    assert.ok(units*perUnit<=available && 2*units*perUnit>available)
    const scarce=[]
    for(const _ of [0,1]){
      const visit=await id(write(waiter,'/sessions',{mode:'takeaway',guests:1}))
      scarce.push({visit,order:await id(write(waiter,'/orders',{sessionId:visit,lines:[requestLine(current,units)]}))})
    }
    const submits=await race(scarce.map(x=>[waiter,'/orders/'+x.order+'/submit',{}]))
    assert.deepEqual(submits.map(r=>r.status).sort(),[200,409])
    assert.equal(submits.find(r=>r.status===409).body.code,'INSUFFICIENT_STOCK')
    assert.equal((await stock()).reserved,Math.round(units*perUnit*1e6)/1e6)
    const winner=scarce[submits.findIndex(r=>r.status===200)]
    for(const line of (await read(waiter,'/sessions/'+winner.visit+'/orders'))[0].lines)
      await write(waiter,'/order-items/'+line.id+'/cancel',{reason:'Contention cleanup'})
    assert.equal((await stock()).reserved,0)
    // Concurrent bill creation over the same served line.
    const contested=await id(write(waiter,'/orders',{sessionId:scarce[0].visit,lines:[requestLine(current)]}))
    await write(waiter,'/orders/'+contested+'/submit')
    const contestedLine=(await read(kitchen,'/kitchen')).find(k=>k.orderId===contested).lines[0].id
    await fulfill(contestedLine)
    const issues=await race([0,1].map(()=>[cashier,'/sessions/'+scarce[0].visit+'/bills',{}]))
    assert.deepEqual(issues.map(r=>r.status).sort(),[200,409])
    // Departure versus a new order for the same party: exactly one wins.
    const versus=await race([[waiter,'/sessions/'+scarce[1].visit+'/departure',{}],[waiter,'/orders',{sessionId:scarce[1].visit,lines:[requestLine(current)]}]])
    assert.equal(versus.filter(r=>r.status===200).length,1)
    // Table transfer versus a new party seating at the same table.
    const terrace=await id(put(token,'/tables',{name:'Terrace',capacity:4,active:true}))
    const seated=await id(write(waiter,'/sessions',{mode:'dine-in',guests:2,tableId:table}))
    const moves=await race([[waiter,'/sessions/'+seated+'/seating',{id:seated,tableId:terrace,guests:2,reason:'Guest preference'}],
      [waiter,'/sessions',{mode:'dine-in',guests:2,tableId:terrace}]])
    assert.equal(moves.filter(r=>r.status===200).length,1)
    const doubled=(await owner.query(`SELECT count(*)::int AS n FROM (SELECT table_id FROM rest_assignments WHERE ended_at IS NULL
      GROUP BY tenant_id,branch_id,table_id HAVING count(*)>1) x`)).rows[0].n
    assert.equal(doubled,0)
    const stockCheck=(await owner.query(`SELECT count(*)::int AS n FROM rest_ingredients i WHERE i.reserved<>coalesce((SELECT sum(r.amount)
      FROM rest_requirements r WHERE r.ingredient_id=i.id AND r.tenant_id=i.tenant_id AND r.branch_id=i.branch_id AND r.state='reserved'),0)`)).rows[0].n
    assert.equal(stockCheck,0)
    console.log('PASS concurrent scarce-stock submission, bill creation, departure versus order and transfer versus seating')
    step('stations, historical price, waste and branch isolation')
    // Multi-station routing: one order spanning two stations yields one ticket per station.
    const bar=await id(put(token,'/stations',{name:'Bar',active:true}))
    const drink=await id(put(token,'/items',{categoryId:fixture.category,stationId:bar,name:'Lemonade',description:'',serving:'Glass',
      dietary:'',allergens:'',prep:'',available:true,price:40}))
    await write(token,'/recipes',{itemId:drink,yieldCount:1,ingredients:[{ingredientId:ingredient,amount:1}]})
    const fresh=(await read(token,'/menus')).items
    const rev=x=>fresh.find(i=>i.id===x).revision
    const routed=await id(write(waiter,'/sessions',{mode:'takeaway',guests:1}))
    const both=await id(write(waiter,'/orders',{sessionId:routed,lines:[{...requestLine(current),revision:rev(fixture.item)},
      {itemId:drink,revision:rev(drink),quantity:1,options:[],course:'Drinks',instructions:''}]}))
    await write(waiter,'/orders/'+both+'/submit')
    const routedTickets=(await read(kitchen,'/kitchen')).filter(t=>t.orderId===both)
    assert.deepEqual(routedTickets.map(t=>t.station).sort(),['Bar','Hearth'])
    assert.ok(routedTickets.every(t=>t.lines.length===1))
    // Historical price: a price change after submission must not alter the line or its bill.
    const flat=fresh.find(i=>i.id===fixture.item)
    await put(token,'/items',{id:flat.id,categoryId:flat.categoryId,stationId:flat.stationId,name:flat.name,description:flat.description,
      serving:flat.serving,dietary:flat.dietary,allergens:flat.allergens,prep:flat.prep,available:true,price:250})
    for(const t of routedTickets)await fulfill(t.lines[0].id)
    const priced=await id(write(cashier,'/sessions/'+routed+'/bills'))
    const pricedBill=(await read(cashier,'/sessions/'+routed+'/bills')).find(b=>b.id===priced)
    assert.equal(pricedBill.subtotal,145.06)
    // Manual waste is recorded separately and reduces on-hand stock.
    const beforeWaste=(await stock()).onHand
    await write(token,'/waste',{id:ingredient,amount:2.5,reason:'Dropped tray'})
    assert.equal((await stock()).onHand,Math.round((beforeWaste-2.5)*1e6)/1e6)
    assert.ok((await read(token,'/ingredients')).movements.some(m=>m.kind==='waste'&&m.amount===-2.5))
    // Branch isolation inside one tenant: a second outlet sees none of the first outlet's records.
    const propertyId=(await request(token,'GET',base+'properties')).data[0].propertyId
    const outlet=(await request(token,'POST',base+'outlets',{propertyId,code:'ANNEX',name:'Annex',zone:'Asia/Karachi',locale:'en-PK',contact:'',config:{}},201)).data.branchId
    const annex=(await request(token,'POST','/v1/sessions/current/scope',{tenantId:primary.tenantId,branchId:outlet})).token
    const annexMenu=await read(annex,'/menus')
    assert.equal(annexMenu.items.length,0)
    await request(annex,'GET',restaurant+'/sessions/'+routed+'/orders',undefined,404)
    await write(annex,'/recipes',{itemId:fixture.item,yieldCount:1,ingredients:[{ingredientId:ingredient,amount:1}]},404)
    await write(annex,'/order-items/'+routedTickets[0].lines[0].id+'/delivery',{stage:'served'},404)
    assert.equal((await read(annex,'/room')).tables.length,0)
    console.log('PASS multi-station routing, historical price snapshot, manual waste and same-tenant branch isolation')
    for(let tries=0;tries<90 && !events.some(e=>e.topic==='restaurant');tries++)await new Promise(r=>setTimeout(r,100))
    assert.ok(events.some(e=>e.topic==='restaurant'))
    assert.ok(events.every(e=>e.branchId===primary.branchId && e.tenantId===primary.tenantId && !e.payload && !e.entityId))
    console.log('PASS takeaway, immutable recipe snapshots, branch topic and projected event payload')
    console.log('RESTAURANT_METRICS '+JSON.stringify({workflowMs:Math.round(performance.now()-start),events:events.length,inventoryRows:1,tenants:2}))
  } finally {ws.terminate()}
}

async function reconcileRestore() {
  const bin=execFileSync('pg_config',['--bindir'],{encoding:'utf8'}).trim()
  const archive=path.join(testEnv.POS_PG_HOST,'restaurant.dump')
  const dumpEnv={...process.env,PGPASSWORD:connection.password}
  const target={...connection,host:connection.host+'/recovery',database:testEnv.POS_RECOVERY_DB}
  step('backup and isolated restore')
  execFileSync(bin+'/pg_dump',['-h',connection.host,'-U',connection.user,'-d',connection.database,'-Fc','-f',archive],{env:dumpEnv,timeout:20000,stdio:'pipe'})
  execFileSync(bin+'/pg_restore',['--no-owner','--no-privileges','--exit-on-error','-h',target.host,'-U',target.user,'-d',target.database,archive],
    {env:dumpEnv,timeout:20000,stdio:'pipe'})
  const restored=new pg.Client(target)
  await restored.connect()
  try {
    const {rows}=await owner.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")
    assert.equal(rows.length,52)
    for (const {tablename} of rows) {
      assert.match(tablename,/^[a-z_]+$/)
      const sql=`SELECT count(*) AS count,md5(coalesce(string_agg(j,chr(10) ORDER BY j),'')) AS hash FROM (SELECT row_to_json(t)::text j FROM ${tablename} t) records`
      assert.deepEqual((await restored.query(sql)).rows,(await owner.query(sql)).rows,tablename)
    }
    assert.equal(Number((await owner.query("SELECT count(*) FROM pg_class WHERE relrowsecurity AND relnamespace='public'::regnamespace")).rows[0].count),41)
    console.log('PASS isolated restore of all '+rows.length+' relations with independent row fingerprints')
  } finally {await restored.end()}
}

async function run() {
  owner=new pg.Client(connection)
  await owner.connect()
  Object.assign(process.env,await require('./prepare.cjs').install({restaurant:true}))
  server=await load('services/core-api/main').start({quiet:true})
  fixturePassword=randomUUID()
  await request(null,'POST','/v1/provisioning',{username:'retailowner',fullName:'Training Retail',plainPassword:fixturePassword},201)
  retail=(await request(null,'POST','/v1/sessions',{username:'retailowner',password:fixturePassword},201)).token
  const primary=await provision('BISTRO')
  const other=await provision('OTHER')
  secondFixture=await catalog(other.token)
  const fixture=await catalog(primary.token)
  assert.notEqual(fixture.item,secondFixture.item)
  if(process.argv[2]==='ui') {
    const env={...process.env,POS_API_URL:server.base,POS_UI_USER:primary.username,POS_UI_PASSWORD:primary.password}
    for(const k of Object.keys(env))if(/^POS_(PG_|CONTROL_|RUNTIME_|BOOTSTRAP_|PREPARED)/.test(k))delete env[k]
    const child=spawn('node_modules/.bin/electron',['tests/restaurant-ui.cjs'],{env,stdio:'inherit',timeout:110000})
    assert.equal((await once(child,'exit'))[0],0)
  } else {
    await exercise(primary,other,fixture)
    await server.close()
    server=undefined
    await reconcileRestore()
  }
}
void run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await server?.close();await owner?.end()})
