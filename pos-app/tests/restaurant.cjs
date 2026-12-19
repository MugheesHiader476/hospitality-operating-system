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
  // An expected status may name its code ('422:INVALID_INPUT'). A bare 422 must be a domain rejection, never a malformed request.
  const [code,named]=String(status).split(':')
  assert.equal(response.status,Number(code),method+' '+route+' '+JSON.stringify(result))
  if(named)assert.equal(result.code,named,method+' '+route+' '+JSON.stringify(result))
  else if(Number(code)===422)assert.notEqual(result.code,'INVALID_INPUT',method+' '+route+' schema rejection: '+JSON.stringify(result))
  return {data:result.data,token:response.headers.get('x-session-token'),user:result.user}
}
const base='/v1/branches/local/'
const restaurant=base+'restaurant'
const read=(who,route)=>request(who,'GET',restaurant+route).then(x=>x.data)
const write=(who,route,body={},status=200,key,method='POST')=>request(who,method,restaurant+route,body,status,key).then(x=>x.data)
const put=(who,route,body,status=200,key)=>write(who,route,body,status,key,'PUT')
const id=async promise=>(await promise).id

async function provision(code,zone='Asia/Karachi') {
  const password=randomUUID()
  const username='owner'+code.toLowerCase()
  const created=await request(null,'POST','/v1/tenants',{code,profile:'restaurant',displayName:'Training '+code,legalName:'Fixture '+code,
    locale:'en-PK',zone,contact:'',config:{},owner:{username,fullName:'Training Owner '+code,plainPassword:password}},201)
  const logged=await request(null,'POST','/v1/sessions',{username,password},201)
  assert.equal(logged.user.activeScope.restaurant,true)
  return {...created.data,token:logged.token,username,password}
}
async function member(tenant,name,grants,password=randomUUID()) {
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
    await write(waiter,'/orders',{sessionId:session,lines:[{...requestLine(fixture),price:1}]},'422:INVALID_INPUT')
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
    const moves=await race([[waiter,'/sessions/'+seated+'/seating',{tableId:terrace,guests:2,reason:'Guest preference'}],
      [waiter,'/sessions',{mode:'dine-in',guests:2,tableId:terrace}]])
    assert.deepEqual(moves.map(r=>r.status).sort(),[200,409])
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
    // Switching rotates the session, so use a second login and keep the primary session intact.
    const relogin=(await request(null,'POST','/v1/sessions',{username:primary.username,password:primary.password},201)).token
    const annex=(await request(relogin,'POST','/v1/sessions/current/scope',{tenantId:primary.tenantId,branchId:outlet})).token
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

async function exerciseTwin(primary,other) {
  const {token}=primary
  const designer=await member(primary,'Designer',['restaurant.view','layout.edit'])
  const host=await member(primary,'Host',['restaurant.view','dining.manage','bill.issue','bill.pay'])
  const {WebSocket}=require('ws')
  const ws=new WebSocket(server.base.replace('http','ws')+'/v1/branches/local/events?topics=restaurant',{headers:{Authorization:'Bearer '+designer}})
  const events=[]
  ws.on('message',m=>events.push(JSON.parse(m)))
  await once(ws,'open')
  try {
    step('twin: floors, zones, tables')
    const floor=await id(put(designer,'/floors',{name:'Ground',active:true,sort:0}))
    const upper=await id(put(designer,'/floors',{name:'Mezzanine',active:true,sort:1}))
    const zone=await id(put(designer,'/zones',{floorId:floor,name:'Window bay',kind:'dining',active:true}))
    await put(other.token,'/zones',{floorId:floor,name:'Foreign',kind:'dining',active:true},404)
    const t={}
    for(const [name,capacity] of [['T01',2],['T02',4],['T03',6],['T04',8]])
      t[name]=await id(put(token,'/tables',{name,capacity,active:true,kind:capacity>4?'rectangle':'square',accessible:name==='T03',zoneId:zone}))
    await put(designer,'/tables',{name:'T05',capacity:2,active:true},403)
    const doc=elements=>({width:2000,height:1200,unit:'cm',grid:10,scale:{source:'manual',note:'Training plan, not measured'},elements})
    const el=(id,tableId,x,y,w=80,h=80,rotation=0)=>({id,type:'table',tableId,x,y,w,h,rotation,shape:'rect',source:'manual',zoneId:zone})
    const base=[el('t01',t.T01,200,200),el('t02',t.T02,400,200,120,80),el('t03',t.T03,700,200,180,90),el('t04',t.T04,1000,400,240,100),
      {id:'c1',type:'chair',x:200,y:150,w:40,h:40,rotation:0,shape:'round',source:'manual'},
      {id:'wall-n',type:'wall',x:1000,y:5,w:2000,h:10,rotation:0,shape:'rect',source:'estimated'},
      {id:'z1',type:'zone',zoneId:zone,x:500,y:300,w:900,h:500,rotation:0,shape:'rect',source:'manual'}]

    step('twin: geometry validation and drafts')
    const first=await write(designer,'/floors/'+floor+'/draft',{revision:0,document:doc(base)},200,undefined,'PUT')
    assert.deepEqual([first.revision,first.issues.length],[1,0])
    const bad=await write(designer,'/floors/'+floor+'/draft',{revision:1,document:doc([...base,
      el('dup',t.T02,1900,1150,300,80),el('ghost',999999,100,1000),{...el('o',t.T01,210,210),id:'overlap',tableId:undefined,type:'bench'}])},200,undefined,'PUT')
    assert.deepEqual([...new Set(bad.issues.map(i=>i.code))].sort(),['OUT_OF_BOUNDS','OVERLAP','TABLE_REFERENCE','TABLE_TWICE'])
    await write(token,'/floors/'+floor+'/publish',{revision:bad.revision},422)
    // Rotation is geometric: a 90 degree turn moves T04's footprint into T03.
    const rotated=await write(designer,'/floors/'+floor+'/draft',{revision:bad.revision,document:doc(base.map(e=>e.id==='t04'?{...e,x:820,y:260,rotation:90}:e))},200,undefined,'PUT')
    assert.ok(rotated.issues.some(i=>i.code==='OVERLAP'))
    // Concurrent editors with the same base revision: exactly one save wins.
    const moved=doc(base.map(e=>e.id==='t02'?{...e,x:450,y:240,w:140,rotation:15}:e))
    const editors=await Promise.all([designer,token].map(who=>fetch(server.base+restaurant+'/floors/'+floor+'/draft',{method:'PUT',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+who,'Idempotency-Key':randomUUID()},
      body:JSON.stringify({revision:rotated.revision,document:moved}),signal:AbortSignal.timeout(15000)})))
    assert.deepEqual(editors.map(r=>r.status).sort(),[200,409])
    const draft=(await read(designer,'/twin')).layouts.find(l=>l.floorId===floor)
    assert.equal(draft.draft.elements.find(e=>e.id==='t02').rotation,15)
    await write(designer,'/floors/'+floor+'/publish',{revision:draft.revision},403)

    step('twin: publication, history, rollback')
    await write(token,'/floors/'+floor+'/publish',{revision:draft.revision-1},409)
    const v1=await write(token,'/floors/'+floor+'/publish',{revision:draft.revision})
    assert.equal(v1.version,1)
    const changed=await write(designer,'/floors/'+floor+'/draft',{revision:draft.revision,document:doc(base.filter(e=>e.id!=='t04'))},200,undefined,'PUT')
    assert.equal((await write(token,'/floors/'+floor+'/publish',{revision:changed.revision})).version,2)
    const restored=await write(token,'/floors/'+floor+'/restore',{version:1,revision:changed.revision,reason:'Back to four tables'})
    assert.equal(restored.version,3)
    const history=await read(designer,'/floors/'+floor+'/versions')
    assert.deepEqual(history.map(v=>[v.version,v.restoredFrom]),[[3,1],[2,null],[1,null]])
    assert.equal(history[0].digest,history[2].digest)
    const immutable=await owner.query("SELECT has_table_privilege('runtime_'||$1,'rest_layout_versions','UPDATE') AS u, has_table_privilege('runtime_'||$1,'rest_layout_versions','DELETE') AS d",[process.env.POS_TEST_ID])
    assert.deepEqual(immutable.rows[0],{u:false,d:false})
    // One physical table, one floor: T01 cannot also be published upstairs.
    const up=await write(designer,'/floors/'+upper+'/draft',{revision:0,document:doc([{...el('t01b',t.T01,300,300),zoneId:undefined}])},200,undefined,'PUT')
    await write(token,'/floors/'+upper+'/publish',{revision:up.revision},409)

    step('twin: combinations, adjacency, isolation')
    const combo=await id(put(token,'/combinations',{name:'T01+T02',capacity:6,active:true,setupMinutes:10,notes:'Push together along the window',tables:[t.T01,t.T02]}))
    await put(token,'/combinations',{name:'T02+T03',capacity:10,active:true,setupMinutes:15,notes:'',tables:[t.T02,t.T03]})
    await put(token,'/combinations',{name:'Solo',capacity:4,active:true,setupMinutes:0,notes:'',tables:[t.T01]},'422:INVALID_INPUT')
    await put(token,'/combinations',{name:'Twice',capacity:4,active:true,setupMinutes:0,notes:'',tables:[t.T01,t.T01]},422)
    await put(designer,'/combinations',{name:'Nope',capacity:4,active:true,setupMinutes:0,notes:'',tables:[t.T01,t.T02]},403)
    await put(other.token,'/combinations',{name:'Foreign',capacity:4,active:true,setupMinutes:0,notes:'',tables:[t.T01,t.T02]},404)
    await put(token,'/adjacency',{a:t.T02,b:t.T01,adjacent:true})
    let state=await read(designer,'/twin')
    assert.deepEqual(state.combinations.find(c=>c.id===combo).tables,[t.T01,t.T02].sort((a,b)=>a-b))
    assert.deepEqual(state.adjacency,[{a:Math.min(t.T01,t.T02),b:Math.max(t.T01,t.T02)}])
    assert.equal(state.combinations.filter(c=>c.tables.includes(t.T02)).length,2)
    await request(other.token,'GET',restaurant+'/floors/'+floor+'/versions',undefined,404)
    await write(other.token,'/floors/'+floor+'/draft',{revision:3,document:doc([])},404,undefined,'PUT')
    const hostView=await read(host,'/twin')
    assert.ok(hostView.layouts.every(l=>l.draft===null))
    assert.equal(hostView.layouts.find(l=>l.floorId===floor).published.version,3)

    step('twin: live operational state')
    const party=await id(write(host,'/sessions',{mode:'dine-in',guests:5,tableId:t.T03}))
    await put(token,'/tables',{id:t.T03,name:'T03',capacity:4,active:true},409)
    await put(token,'/tables',{id:t.T03,name:'T03',capacity:6,active:false},'409:RESTAURANT_CONFLICT')
    await write(host,'/tables/'+t.T03+'/service',{active:false,reason:'Wobbly leg'},409)
    const removeBusy=await write(designer,'/floors/'+floor+'/draft',{revision:restored.version===3?(await read(designer,'/twin')).layouts.find(l=>l.floorId===floor).revision:0,
      document:doc(base.filter(e=>e.id!=='t03'))},200,undefined,'PUT')
    await write(token,'/floors/'+floor+'/publish',{revision:removeBusy.revision},409)
    state=await read(host,'/twin')
    const live=state.tables.find(x=>x.id===t.T03)
    assert.deepEqual([live.occupancy,live.guests,live.sessionId,live.source,live.verification],['occupied',5,party,'staff','staff-recorded'])
    assert.ok(Date.parse(state.asOf)>0)
    await write(host,'/sessions/'+party+'/departure')
    state=await read(host,'/twin')
    const after=state.tables.find(x=>x.id===t.T03)
    assert.deepEqual([after.occupancy,after.readiness],['vacant','dirty'])
    await write(host,'/tables/'+t.T04+'/service',{active:false,reason:'Reserved for repair'})
    assert.equal((await read(host,'/twin')).tables.find(x=>x.id===t.T04).active,false)
    await write(host,'/sessions',{mode:'dine-in',guests:2,tableId:t.T04},409)
    await write(host,'/tables/'+t.T04+'/service',{active:true,reason:'Repaired'})
    for(let i=0;i<50&&events.length<5;i++)await new Promise(r=>setTimeout(r,100))
    const notices=events.filter(e=>e.type!=='ready')
    assert.ok(notices.length>=5 && notices.every(e=>e.type==='invalidate'&&e.topic==='restaurant'&&e.tenantId===primary.tenantId&&e.branchId===primary.branchId),
      JSON.stringify(notices.slice(0,3)))
    const kinds=(await owner.query("SELECT DISTINCT kind FROM pos_outbox WHERE kind LIKE 'restaurant.%' AND tenant_id=$1",[primary.tenantId])).rows.map(r=>r.kind)
    for(const k of ['restaurant.floor_saved','restaurant.zone_saved','restaurant.layout_drafted','restaurant.layout_published','restaurant.layout_restored',
      'restaurant.combination_saved','restaurant.adjacency_saved','restaurant.table_unavailable','restaurant.table_returned'])assert.ok(kinds.includes(k),k)
    assert.ok(events.every(e=>e.tenantId===primary.tenantId&&!e.payload&&!e.entityId))
    console.log('PASS digital twin: geometry, concurrent drafts, immutable versions and rollback, combinations, isolation, live staff-recorded state and events')
    return t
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
    assert.equal(rows.length,72)
    for (const {tablename} of rows) {
      assert.match(tablename,/^[a-z_]+$/)
      const sql=`SELECT count(*) AS count,md5(coalesce(string_agg(j,chr(10) ORDER BY j),'')) AS hash FROM (SELECT row_to_json(t)::text j FROM ${tablename} t) records`
      assert.deepEqual((await restored.query(sql)).rows,(await owner.query(sql)).rows,tablename)
    }
    assert.equal(Number((await owner.query("SELECT count(*) FROM pg_class WHERE relrowsecurity AND relnamespace='public'::regnamespace")).rows[0].count),61)
    // The booking exclusion constraint and its extension must survive an ownerless restore.
    assert.deepEqual((await restored.query("SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid='rest_claims'::regclass AND contype='x'")).rows,[{n:1}])
    assert.deepEqual((await restored.query("SELECT count(*)::int AS n FROM pg_extension WHERE extname='btree_gist'")).rows,[{n:1}])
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
  if(['ui','web'].includes(process.argv[2])) {
    let webFixture={}
    if(process.argv[2]==='web'){
      await put(primary.token,'/booking/hours',{hours:[0,1,2,3,4,5,6].map(weekday=>({weekday,opens:'11:00',closes:'23:00'}))})
      const categories=(await request(primary.token,'GET',base+'categories')).data
      await request(primary.token,'POST',base+'products',{productName:'Training Retail Item',categoryId:categories[0].categoryId,barcode:'BROWSER-ITEM',brand:'Fixture',purchasePrice:20,sellingPrice:50,stockQuantity:10,reorderLevel:1},201)
      const properties=(await request(primary.token,'GET',base+'properties')).data
      const branch=(await request(primary.token,'POST',base+'outlets',{propertyId:properties[0].propertyId,code:'ANNEX',name:'Training Annex',zone:'Asia/Karachi',locale:'en-PK',contact:'',config:{}},201)).data
      const password=randomUUID()
      await member(primary,'BrowserChannel',['booking.channel'],password)
      webFixture={POS_TEST_CHANNEL_USER:'BrowserChannel',POS_TEST_CHANNEL_PASSWORD:password,POS_TEST_FOREIGN_TENANT:String(other.tenantId),POS_TEST_FOREIGN_BRANCH:String(other.branchId),POS_TEST_BRANCH:String(branch.branchId),POS_TEST_MAIN_BRANCH:String(primary.branchId)}
    }
    const env={...process.env,...webFixture,POS_API_URL:server.base,POS_UI_USER:primary.username,POS_UI_PASSWORD:primary.password}
    for(const k of Object.keys(env))if(/^POS_(PG_|CONTROL_|RUNTIME_|BOOTSTRAP_|PREPARED)/.test(k))delete env[k]
    const web=process.argv[2]==='web'
    const child=spawn(web?process.execPath:'node_modules/.bin/electron',[web?'tests/web-ui.cjs':'tests/restaurant-ui.cjs'],{env,stdio:web?['inherit','inherit','inherit','ipc']:'inherit',timeout:120000})
    if(web)child.on('message',async message=>{
      try{
        if(message==='restart'){
          const port=new URL(server.base).port
          await server.close()
          process.env.POS_API_PORT=port
          server=await load('services/core-api/main').start({quiet:true})
        }else if(message==='expire'){
          await owner.query("UPDATE pos_sessions SET expires_at=now()-interval '1 second' WHERE device='web' AND tenant_id=$1 AND userid=(SELECT userid FROM users WHERE username=$2)",[primary.tenantId,primary.username])
        }else throw new Error('Unknown test command')
        child.send({ok:true,message})
      }catch{child.send({ok:false,message})}
    })
    assert.equal((await once(child,'exit'))[0],0)
  } else {
    await exercise(primary,other,fixture)
    await exerciseTwin(primary,other)
    const harness={request,read,write,put,id,provision,member,owner,step,restaurant,base,other,connection,
      server:()=>server,restart:async()=>{await server.close();server=await load('services/core-api/main').start({quiet:true})}}
    const booked=await require('./bookings.cjs')(harness)
    await require('./hardening.cjs')(harness,booked)
    await server.close()
    server=undefined
    await reconcileRestore()
  }
}
void run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await server?.close();await owner?.end()})
