// Phase 7 reservation, allocation and waitlist verification. Driven through the real HTTP API on the guarded
// disposable cluster. Concurrency uses simultaneous HTTP requests; invariants are checked on an owner connection.
// "Time travel" (moving a reservation's start or a hold's expiry into the past) is done on the owner connection
// and is labelled where used; it stands in for waiting real minutes and never bypasses the API for the action under test.
const assert=require('node:assert/strict')
const {randomUUID,randomBytes}=require('node:crypto')
const {once}=require('node:events')
const {WebSocket}=require('ws')

module.exports=async function exerciseBookings(h) {
  const {request,read,write,put,id,provision,member,owner,step,restaurant,base,other}=h
  const scenarios=new Map()
  const pass=(n,label)=>{assert.ok(!scenarios.has(n),'scenario '+n+' twice');scenarios.set(n,label)}
  const race=calls=>Promise.all(calls.map(([who,method,route,body])=>fetch(h.server().base+restaurant+route,{method,
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+who,'Idempotency-Key':randomUUID()},body:JSON.stringify(body),
    signal:AbortSignal.timeout(15000)}).then(async r=>({status:r.status,body:await r.json()}))))
  const statuses=results=>results.map(r=>r.status).sort()
  const invariant=async()=>{
    const q=async sql=>(await owner.query(sql)).rows[0].n
    assert.equal(await q(`SELECT count(*)::int n FROM rest_claims a JOIN rest_claims b ON a.tenant_id=b.tenant_id AND a.branch_id=b.branch_id
      AND a.table_id=b.table_id AND a.id<b.id WHERE a.active AND b.active AND a.during && b.during`),0,'overlapping active claims')
    assert.equal(await q(`SELECT count(*)::int n FROM rest_reservations r WHERE r.state IN ('held','confirmed','arrived','seated')
      AND (SELECT coalesce(array_agg(x ORDER BY x),'{}') FROM unnest(r.tables) x)<>
          (SELECT coalesce(array_agg(c.table_id ORDER BY c.table_id),'{}') FROM rest_claims c WHERE c.reservation_id=r.id AND c.active)`),0,'claims drift')
    assert.equal(await q(`SELECT count(*)::int n FROM rest_reservations r WHERE r.state IN ('cancelled','expired','no_show')
      AND EXISTS(SELECT 1 FROM rest_claims c WHERE c.reservation_id=r.id AND c.active)`),0,'released claims')
  }
  const travel=(sql,args)=>owner.query(sql,args)

  const diner=await provision('DINER')
  const token=diner.token
  const host=await member(diner,'BookHost',['restaurant.view','reservation.view','reservation.manage','dining.manage','dining.clean'])
  const viewer=await member(diner,'BookViewer',['restaurant.view','reservation.view'])
  const channel=await member(diner,'BookChannel',['booking.channel'])
  const abuser=await member(diner,'BookChannel2',['booking.channel'])
  const flooder=await member(diner,'BookChannel3',['booking.channel'])
  const sockets=[]
  const listen=async who=>{
    const ws=new WebSocket(h.server().base.replace('http','ws')+'/v1/branches/local/events?topics=restaurant',{headers:{Authorization:'Bearer '+who}})
    const got=[]
    ws.on('message',m=>{const e=JSON.parse(m);if(e.type==='invalidate')got.push(e)})
    await once(ws,'open')
    sockets.push(ws)
    return got
  }
  const shared={diner}
  try {
    step('bookings: fixture floor, hours and policy')
    const T={}
    for (const [name,capacity,accessible,active] of [['T01',2],['T02',4],['T03',6],['T04',8],['A1',4,true],['Z5',4,false,false],['X9',4]])
      T[name]=await id(put(token,'/tables',{name,capacity,active:active!==false,accessible:!!accessible}))
    const pairA=await id(put(token,'/combinations',{name:'T01+T02',capacity:6,active:true,setupMinutes:0,notes:'Window pair',tables:[T.T01,T.T02]}))
    await put(token,'/combinations',{name:'T02+T03',capacity:10,active:true,setupMinutes:10,notes:'Long table',tables:[T.T02,T.T03]})
    const floor=await id(put(token,'/floors',{name:'Main',active:true,sort:0}))
    const placed=['T01','T02','T03','T04','A1','Z5']
    const doc={width:3000,height:1200,unit:'cm',grid:10,scale:{source:'manual',note:'Training plan'},
      elements:placed.map((n,i)=>({id:'e'+i,type:'table',tableId:T[n],x:200+i*400,y:400,w:200,h:100,rotation:0,shape:'rect',source:'manual'}))}
    const draft=await write(token,'/floors/'+floor+'/draft',{revision:0,document:doc},200,undefined,'PUT')
    await write(token,'/floors/'+floor+'/publish',{revision:draft.revision})
    await put(token,'/booking/hours',{hours:[0,1,2,3,4,5,6].map(weekday=>({weekday,opens:'11:00',closes:'23:00'}))})
    const setup=await read(token,'/booking')
    assert.equal(setup.timeZone,'Asia/Karachi')
    assert.equal(setup.hours.length,7)
    const day=async n=>(await owner.query("SELECT to_char((now() AT TIME ZONE 'Asia/Karachi')::date+$1::int,'YYYY-MM-DD') AS d",[n])).rows[0].d
    const D=await day(3), D2=await day(4), D6=await day(6), D7=await day(7), D10=await day(10)
    const guest={name:'Guest Alpha',phone:'+92 300 0000001',email:'alpha@example.invalid'}
    const book=(who,body,status=200,key)=>write(who,'/reservations',{notes:'',occasion:'',source:'staff',hold:false,accessible:false,guest,...body},status,key)
    const at=(date,hhmm)=>date+'T'+hhmm
    const dinerSocket=await listen(token), otherSocket=await listen(other.token)

    step('bookings: allocation quality')
    const r1=await book(token,{start:at(D,'19:00'),party:2})
    assert.deepEqual([r1.outcome,r1.names],['confirmed',['T01']]); pass(1,'two-person reservation → T01')
    assert.equal(r1.start,D+'T14:00:00.000Z'); pass(24,'branch-local 19:00 Asia/Karachi stored as 14:00Z')
    const r2=await book(token,{start:at(D,'13:00'),party:5})
    assert.deepEqual(r2.names,['T03']); pass(2,'party of five → six-seat T03, not the eight-top')
    const r2b=await book(token,{start:at(D,'13:00'),party:5})
    assert.deepEqual(r2b.names,['T01','T02']); pass(6,'approved T01+T02 combination preferred over the eight-top by policy score')
    const r3=await book(token,{start:at(D,'15:00'),party:10})
    assert.deepEqual(r3.names,['T02','T03'])
    assert.equal(Date.parse(r3.end)-Date.parse(r3.start),120*60000); pass(3,'large group of ten → approved T02+T03, 120-minute large-party duration')
    const r4=await book(token,{start:at(D,'18:00'),party:4})
    assert.deepEqual(r4.names,['T02']); pass(4,'exact-capacity T02 chosen; accessible A1 preserved')
    const r5=await book(token,{start:at(D,'11:00'),party:3})
    assert.deepEqual(r5.names,['T02']); pass(5,'party of three → T02 (one spare seat) over T03/T04')
    const detail=await read(token,'/reservations/'+r5.id)
    assert.equal(detail.decision.mode,'ranked')
    assert.ok(detail.decision.candidates.length>1 && detail.decision.elapsedMs>=0)
    await book(token,{start:at(D,'21:00'),party:12,manual:{tables:[T.T03,T.T04],reason:'Guest asked to join them'}},'409:RESTAURANT_CONFLICT')
    pass(7,'manual T03+T04 refused: not an approved combination')
    await book(token,{start:at(D,'15:30'),party:2,manual:{tables:[T.T02],reason:'Window'}},'409:RESTAURANT_CONFLICT')
    const claim=(await owner.query('SELECT tenant_id,branch_id,created_by,during FROM rest_claims WHERE reservation_id=$1 AND table_id=$2',[r3.id,T.T03])).rows[0]
    await assert.rejects(owner.query(`INSERT INTO rest_claims(tenant_id,branch_id,table_id,kind,during,created_by) VALUES($1,$2,$3,'block',$4,$5)`,
      [claim.tenant_id,claim.branch_id,T.T03,claim.during,claim.created_by]),e=>e.code==='23P01')
    await owner.query(`INSERT INTO rest_claims(tenant_id,branch_id,table_id,kind,during,created_by,active) VALUES($1,$2,$3,'block',$4,$5,false)`,
      [claim.tenant_id,claim.branch_id,T.T03,claim.during,claim.created_by])
    pass(8,'T02 inside a booked T02+T03 combination refused; direct owner insert of an overlapping active claim rejected by the exclusion constraint (23P01)')

    step('bookings: concurrency')
    let res=await race([[token,'POST','/reservations',{start:at(D2,'19:00'),party:6,hold:false,accessible:false,notes:'',occasion:'',source:'staff',guest,manual:{tables:[T.T04],reason:'Booth'}}],
      [host,'POST','/reservations',{start:at(D2,'19:00'),party:6,hold:false,accessible:false,notes:'',occasion:'',source:'phone',guest,manual:{tables:[T.T04],reason:'Booth'}}]])
    assert.deepEqual(statuses(res),[200,409]); pass(9,'two simultaneous bookings of T04: one 200, one 409')
    res=await race([[token,'POST','/reservations',{start:at(D2,'13:00'),party:5,hold:false,accessible:false,notes:'',occasion:'',source:'staff',guest,manual:{tables:[T.T01,T.T02],reason:'Pair'}}],
      [host,'POST','/reservations',{start:at(D2,'13:00'),party:8,hold:false,accessible:false,notes:'',occasion:'',source:'staff',guest,manual:{tables:[T.T02,T.T03],reason:'Long'}}]])
    assert.deepEqual(statuses(res),[200,409]); pass(10,'simultaneous overlapping combinations sharing T02: one 200, one 409')
    res=await race(Array.from({length:8},(_,i)=>[i%2?host:token,'POST','/reservations',{start:at(D2,'16:00'),party:4,hold:false,accessible:false,notes:'',
      occasion:'',source:'staff',guest:{...guest,name:'Race '+i}}]))
    assert.ok(res.every(r=>r.status===200))
    const won=res.filter(r=>r.body.data.outcome==='confirmed')
    assert.equal(won.length,4,'four physical tables can seat four at 16:00')
    assert.equal(new Set(won.flatMap(r=>r.body.data.tables)).size,won.flatMap(r=>r.body.data.tables).length)
    res=await race([0,1].map(()=>[token,'POST','/reservations',{start:at(D2,'19:30'),party:6,hold:true,accessible:false,notes:'',occasion:'',source:'phone',guest,manual:{tables:[T.T03],reason:'Hold'}}]))
    assert.deepEqual(statuses(res),[200,409]); pass(11,'simultaneous holds on T03: one held, one 409')
    await invariant()

    step('bookings: holds, expiry and confirmation')
    const hold=await book(token,{start:at(D2,'21:00'),party:6,hold:true,manual:{tables:[T.T04],reason:'Hold'}})
    assert.equal(hold.outcome,'held'); assert.ok(Date.parse(hold.expiresAt)>Date.now())
    await travel("UPDATE rest_reservations SET hold_expires_at=now()-interval '1 second' WHERE id=$1",[hold.id]) // time travel: hold lapsed
    const free=await write(token,'/availability',{day:D2,party:6,accessible:false})
    assert.ok(free.slots.find(s=>s.local==='21:00').options.some(o=>o.names.join()==='T04'))
    const taker=await book(token,{start:at(D2,'21:00'),party:6,manual:{tables:[T.T04],reason:'After hold'}})
    assert.equal(taker.outcome,'confirmed')
    assert.equal((await read(token,'/reservations/'+hold.id)).state,'expired'); pass(12,'expired hold stops blocking; next writer expires it and books T04')
    const late=await book(token,{start:at(D2,'11:30'),party:2,hold:true})
    await travel("UPDATE rest_reservations SET hold_expires_at=now()-interval '1 second' WHERE id=$1",[late.id])
    await write(token,'/reservations/'+late.id+'/confirm',{version:late.version},'409:HOLD_EXPIRED')
    assert.equal((await read(token,'/reservations/'+late.id)).state,'expired')
    const live=await book(token,{start:at(D2,'11:30'),party:2,hold:true})
    const key=randomUUID()
    await write(token,'/reservations/'+live.id+'/confirm',{version:live.version},200,key)
    await write(token,'/reservations/'+live.id+'/confirm',{version:live.version},200,key)
    await write(token,'/reservations/'+live.id+'/confirm',{version:live.version},'409:RESTAURANT_CONFLICT'); pass(15,'duplicate confirmation: same key replays, new key 409')
    await book(token,{start:at(D2,'22:00'),party:1}) // any later write runs the expiry sweep
    const kept=await read(token,'/reservations/'+live.id)
    assert.deepEqual([kept.state,kept.tables.length],['confirmed',1]); pass(13,'confirm after lapse → HOLD_EXPIRED; confirmed booking survives later expiry sweeps')
    const once1=randomUUID()
    const first=await book(token,{start:at(D2,'12:00'),party:2,guest:{...guest,name:'Idempotent'}},200,once1)
    const again=await book(token,{start:at(D2,'12:00'),party:2,guest:{...guest,name:'Idempotent'}},200,once1)
    assert.equal(again.id,first.id)
    await book(token,{start:at(D2,'12:15'),party:2,guest:{...guest,name:'Idempotent'}},'409:KEY_CONFLICT',once1)
    assert.equal((await owner.query("SELECT count(*)::int n FROM rest_reservations WHERE guest_name='Idempotent'")).rows[0].n,1); pass(14,'duplicate submission returns the original booking; changed payload with the same key 409')

    step('bookings: cancel, reschedule, rollback, adjacency and buffers')
    await write(token,'/reservations/'+r5.id+'/cancel',{version:1,reason:'Guest called'})
    assert.equal(Number((await owner.query('SELECT count(*) n FROM rest_claims WHERE reservation_id=$1 AND active',[r5.id])).rows[0].n),0)
    assert.equal((await write(token,'/availability',{day:D,party:3,accessible:false})).slots.find(s=>s.local==='11:00').options[0].names.join(),'T02'); pass(16,'cancellation releases claims; T02 offered again')
    const moved=await write(token,'/reservations/'+r4.id,{version:1,start:at(D,'18:30'),party:4,accessible:false,guest,notes:'',occasion:'',reason:'Running late'},200,undefined,'PUT')
    assert.deepEqual([moved.outcome,moved.version,moved.start],['confirmed',2,D+'T13:30:00.000Z']); pass(17,'reschedule moves claims atomically and bumps version')
    const before=(await owner.query('SELECT starts_at,tables,version FROM rest_reservations WHERE id=$1',[r1.id])).rows[0]
    await write(token,'/reservations/'+r1.id,{version:1,start:at(D,'13:00'),party:2,accessible:false,guest,notes:'',occasion:'',manual:{tables:[T.T03],reason:'Try'},reason:'Earlier'},'409:RESTAURANT_CONFLICT',undefined,'PUT')
    const none=await write(token,'/reservations/'+r1.id,{version:1,start:at(D,'13:00'),party:12,accessible:false,guest,notes:'',occasion:'',reason:'Bigger'},200,undefined,'PUT')
    assert.equal(none.outcome,'unavailable')
    assert.deepEqual((await owner.query('SELECT starts_at,tables,version FROM rest_reservations WHERE id=$1',[r1.id])).rows[0],before)
    assert.equal(Number((await owner.query('SELECT count(*) n FROM rest_claims WHERE reservation_id=$1 AND active',[r1.id])).rows[0].n),1); pass(18,'failed reschedules leave the original time, tables, version and claim intact')
    await book(token,{start:at(D,'19:00'),party:6,manual:{tables:[T.T04],reason:'Booth'}})
    const adjacent=await book(token,{start:at(D,'20:45'),party:6,manual:{tables:[T.T04],reason:'Second sitting'}})
    assert.equal(adjacent.outcome,'confirmed'); pass(19,'adjacent [19:00,20:45) and [20:45,…) on T04 both confirmed (half-open)')
    await book(token,{start:at(D,'20:00'),party:6,manual:{tables:[T.T04],reason:'Overlap'}},'409:RESTAURANT_CONFLICT'); pass(20,'overlapping T04 booking refused')
    await book(token,{start:at(D,'20:35'),party:6,manual:{tables:[T.T04],reason:'Inside buffer'}},'409:RESTAURANT_CONFLICT'); pass(21,'start inside the 15-minute turnaround buffer refused')

    step('bookings: calendar, overnight and inventory states')
    await put(token,'/booking/calendar',{day:D7,closed:true,opens:null,closes:null,reason:'Private event',remove:false})
    const shut=await write(token,'/availability',{day:D7,party:2,accessible:false})
    assert.deepEqual([shut.closed,shut.slots.length],['Private event',0])
    const closedBook=await book(token,{start:at(D7,'13:00'),party:2})
    assert.deepEqual([closedBook.outcome,closedBook.reason],['unavailable','Closed: Private event']); pass(22,'branch closure: no slots, booking unavailable with reason')
    await put(token,'/booking/calendar',{day:D10,closed:false,opens:'18:00',closes:'02:00',reason:'Late service',remove:false})
    const D11=await day(11)
    const night=await book(token,{start:at(D11,'00:30'),party:2})
    assert.equal(night.outcome,'confirmed')
    assert.equal((await book(token,{start:at(D11,'01:00'),party:2})).outcome,'unavailable')
    const nightSlots=await write(token,'/availability',{day:D10,party:2,accessible:false})
    assert.ok(nightSlots.slots.some(s=>s.local==='00:30') && !nightSlots.slots.some(s=>s.local==='01:00')); pass(23,'overnight 18:00–02:00 service: 00:30 bookable on the next date, 01:00 (ends after close) refused')
    const optionsAt=async(date,hhmm,party,accessible=false)=>(await write(token,'/availability',{day:date,party,accessible})).slots.find(s=>s.local===hhmm)?.options??[]
    assert.ok(!(await optionsAt(D6,'13:00',4)).some(o=>o.names.includes('Z5')))
    await book(token,{start:at(D6,'13:00'),party:4,manual:{tables:[T.Z5],reason:'Try'}},'409:RESTAURANT_CONFLICT'); pass(26,'out-of-service table Z5 never offered; manual choice refused')
    assert.ok(!(await optionsAt(D6,'13:00',4)).some(o=>o.names.includes('X9')))
    await book(token,{start:at(D6,'13:00'),party:4,manual:{tables:[T.X9],reason:'Try'}},'409:RESTAURANT_CONFLICT'); pass(29,'table not on the published floor plan (unknown physical state) is not bookable')
    await write(token,'/tables/'+T.T03+'/blocks',{start:at(D6,'10:00'),end:at(D6,'23:30'),reason:'Leg repair'})
    assert.ok(!(await optionsAt(D6,'13:00',6)).some(o=>o.names.includes('T03')))
    await write(token,'/tables/'+T.T04+'/blocks',{start:at(D,'18:00'),end:at(D,'20:00'),reason:'Overlaps booking'},'409:RESTAURANT_CONFLICT')
    await write(token,'/tables/'+T.T03+'/service',{active:false,reason:'Broken'},'409:RESTAURANT_CONFLICT'); pass(30,'maintenance block removes T03 from availability; blocks over bookings and deactivation with future bookings refused')
    assert.deepEqual((await optionsAt(D6,'14:00',4,true)).map(o=>o.names.join()),['A1'])
    const access=await book(token,{start:at(D6,'14:00'),party:4,accessible:true})
    assert.deepEqual(access.names,['A1'])
    const noAccess=await book(token,{start:at(D6,'14:00'),party:4,accessible:true})
    assert.equal(noAccess.outcome,'unavailable'); pass(31,'accessible request only gets A1; when A1 is taken the request is unavailable, never downgraded')

    step('bookings: arrival, lateness, no-show and seating')
    const rL=await book(token,{start:at(D6,'18:00'),party:2,guest:{...guest,name:'Late Guest'}})
    await travel("UPDATE rest_reservations SET starts_at=now()-interval '20 minutes',ends_at=now()+interval '70 minutes' WHERE id=$1",[rL.id]) // time travel
    const arrived=await write(token,'/reservations/'+rL.id+'/arrive',{})
    assert.ok(arrived.late && arrived.minutesLate>=19); pass(36,'arrival 20 minutes after the booked time is flagged late')
    await write(token,'/reservations/'+rL.id+'/arrive',{},'409:RESTAURANT_CONFLICT'); pass(38,'repeated check-in refused')
    await write(token,'/reservations/'+rL.id+'/no-show',{reason:'Test'},'409:RESTAURANT_CONFLICT')
    const rN=await book(token,{start:at(D6,'19:00'),party:2,guest:{...guest,name:'Missing Guest'}})
    await write(token,'/reservations/'+rN.id+'/no-show',{reason:'Too early'},'409:RESTAURANT_CONFLICT')
    await travel("UPDATE rest_reservations SET starts_at=now()-interval '40 minutes',ends_at=now()+interval '50 minutes' WHERE id=$1",[rN.id])
    await write(token,'/reservations/'+rN.id+'/no-show',{reason:'No contact'})
    assert.equal((await read(token,'/reservations/'+rN.id)).state,'no_show'); pass(37,'no-show only after the policy delay; refused for a checked-in guest; claims released')
    res=await race([0,1].map(()=>[token,'POST','/reservations/'+rL.id+'/seat',{}]))
    assert.deepEqual(statuses(res),[200,409])
    const seatedL=res.find(r=>r.status===200).body.data
    assert.equal(Number((await owner.query('SELECT count(*) n FROM rest_reservations WHERE id=$1 AND session_id=$2',[rL.id,seatedL.sessionId])).rows[0].n),1)
    await write(token,'/reservations/'+rL.id+'/seat',{},'409:RESTAURANT_CONFLICT'); pass(39,'simultaneous seating creates exactly one dining session')
    const lTable=(await read(token,'/reservations/'+rL.id)).tables[0]
    const rO=await book(token,{start:at(D6,'20:00'),party:2,guest:{...guest,name:'Overstay Victim'},manual:{tables:[lTable],reason:'Regular table'}})
    await travel("UPDATE rest_reservations SET starts_at=now(),ends_at=now()+interval '90 minutes' WHERE id=$1",[rO.id])
    await write(token,'/reservations/'+rO.id+'/arrive',{})
    await write(token,'/reservations/'+rO.id+'/seat',{},'409:RESTAURANT_CONFLICT')
    const reseated=await write(token,'/reservations/'+rO.id+'/seat',{manual:{tables:[T.T02],reason:'Previous party overstaying'}})
    pass(40,'reserved table still occupied at arrival → 409; staff reallocates to T02 with a reason')
    await write(token,'/sessions/'+reseated.sessionId+'/seating',{tableId:T.A1,guests:2,reason:'Guest preference'})
    const claimsO=(await owner.query('SELECT table_id FROM rest_claims WHERE reservation_id=$1 AND active',[rO.id])).rows.map(r=>r.table_id)
    assert.deepEqual(claimsO,[T.A1]); pass(41,'transfer of a seated reservation moves its protecting claim to the new table')
    await write(token,'/sessions/'+seatedL.sessionId+'/departure')
    const done=await read(token,'/reservations/'+rL.id)
    assert.equal(done.state,'completed')
    await invariant()

    step('bookings: live floor and walk-in protection')
    const twin=await read(token,'/twin')
    const liveA1=twin.tables.find(t=>t.id===T.A1)
    assert.deepEqual([liveA1.occupancy,liveA1.claimedNow],['occupied',true])
    assert.ok(twin.tables.find(t=>t.id===T.T04).next===null||twin.tables.find(t=>t.id===T.T04).next.state)
    // Free T01 for the walk-in check: close the departed session and clean the table.
    await write(token,'/sessions/'+seatedL.sessionId+'/close')
    await write(token,'/tables/'+T.T01+'/cleaning',{stage:'cleaning'})
    await write(token,'/tables/'+T.T01+'/cleaning',{stage:'ready'})
    const soon=await book(token,{start:at(D6,'21:30'),party:2,manual:{tables:[T.T01],reason:'Keep'}})
    assert.equal(soon.outcome,'confirmed')
    await travel("UPDATE rest_claims SET during=tstzrange(now()+interval '30 minutes',now()+interval '135 minutes','[)') WHERE reservation_id=$1",[soon.id])
    await travel("UPDATE rest_reservations SET starts_at=now()+interval '30 minutes',ends_at=now()+interval '120 minutes' WHERE id=$1",[soon.id])
    const guarded=await fetch(h.server().base+restaurant+'/sessions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+host,
      'Idempotency-Key':randomUUID()},body:JSON.stringify({mode:'dine-in',guests:2,tableId:T.T01}),signal:AbortSignal.timeout(15000)})
    const refusal=await guarded.json()
    assert.equal(guarded.status,409)
    assert.match(refusal.detail,/protected for reservation R-/)
    const walkIn=await id(write(host,'/sessions',{mode:'dine-in',guests:6,tableId:T.T04}))
    step('bookings: waitlist')
    const w1=await write(host,'/waitlist',{party:2,guest:{name:'Wait One',phone:'+92 300 0000002'},accessible:false,notes:''})
    const w2=await write(host,'/waitlist',{party:6,guest:{name:'Wait Two',phone:''},accessible:false,notes:'Birthday'})
    assert.deepEqual([w1.position,w2.position],[1,2])
    assert.ok(w2.quoteMax>=w2.quoteMin); pass(32,'waitlist entries get a position and a configured wait range')
    await write(host,'/waitlist/'+w2.id+'/offer',{manual:{tables:[T.T04],reason:'Big table'}},'409:RESTAURANT_CONFLICT')
    pass(27,'walk-in refused at T01 inside a booking\'s protected horizon; occupied T04 cannot be offered or booked for now')
    await write(host,'/waitlist/'+w2.id+'/offer',{},'409:QUEUE_ORDER')
    const o2=await write(host,'/waitlist/'+w2.id+'/offer',{override:'Party of two prefers to wait for the window'})
    assert.equal(o2.outcome,'held')
    await write(host,'/waitlist/'+w2.id+'/end',{outcome:'declined',reason:'Wants outdoor'})
    const o1=await write(host,'/waitlist/'+w1.id+'/offer',{})
    assert.equal(o1.outcome,'held'); pass(33,'table offer creates a short hold for the waiting party')
    await travel("UPDATE rest_reservations SET hold_expires_at=now()-interval '1 second' WHERE id=$1",[o1.id])
    await write(host,'/waitlist/'+w1.id+'/accept',{},'409:OFFER_EXPIRED')
    assert.equal((await read(host,'/waitlist')).find(w=>w.id===w1.id).state,'waiting'); pass(34,'expired offer cannot be accepted; party returns to waiting')
    await write(host,'/waitlist/'+w1.id+'/offer',{})
    const sat=await write(host,'/waitlist/'+w1.id+'/accept',{})
    assert.ok(sat.sessionId)
    const entry=(await read(token,'/waitlist')).find(w=>w.id===w1.id)
    assert.deepEqual([entry.state,entry.offers],['seated',2])
    assert.ok(entry.waited>=0); pass(35,'offer accepted: dining session created, waited minutes recorded')
    await write(host,'/waitlist/'+w2.id+'/end',{outcome:'left',reason:'Left before a table'})
    await write(host,'/sessions/'+walkIn+'/departure')
    const w3=await write(host,'/waitlist',{party:6,guest:{name:'Wait Three',phone:''},accessible:false,notes:''})
    await write(host,'/waitlist/'+w3.id+'/offer',{manual:{tables:[T.T04],reason:'Big table'}},'409:RESTAURANT_CONFLICT')
    assert.ok((await write(token,'/availability',{day:D2,party:8,accessible:false})).slots.some(s=>s.local==='11:00'&&s.options.some(o=>o.names.join()==='T04')))
    await write(host,'/waitlist/'+w3.id+'/end',{outcome:'cancelled',reason:'Went elsewhere'})
    pass(28,'table awaiting cleaning cannot be offered for immediate seating but stays bookable later')
    await invariant()

    step('bookings: configuration changes and isolation')
    const shrink=await write(token,'/floors/'+floor+'/draft',{revision:draft.revision,document:{...doc,elements:doc.elements.filter(e=>e.tableId!==T.T04)}},200,undefined,'PUT')
    await write(token,'/floors/'+floor+'/publish',{revision:shrink.revision},'409:RESTAURANT_CONFLICT'); pass(42,'layout that removes T04 with upcoming bookings refused')
    await put(token,'/tables',{id:T.T04,name:'T04',capacity:4,active:true},'409:RESTAURANT_CONFLICT')
    await put(token,'/tables',{id:T.T04,name:'T04',capacity:8,active:false},'409:RESTAURANT_CONFLICT'); pass(43,'capacity reduction below a booked party and deactivation refused')
    await request(other.token,'GET',restaurant+'/reservations/'+r1.id,undefined,404)
    await write(other.token,'/reservations/'+r1.id+'/cancel',{version:1,reason:'Not mine'},404)
    await book(other.token,{start:at(D,'13:00'),party:2,manual:{tables:[T.T01],reason:'Foreign'}},404); pass(44,'another tenant cannot read, cancel or allocate this tenant\'s records')
    const propertyId=(await request(token,'GET',base+'properties')).data[0].propertyId
    const outlet=(await request(token,'POST',base+'outlets',{propertyId,code:'DINER2',name:'Diner Two',zone:'Asia/Karachi',locale:'en-PK',contact:'',config:{}},201)).data.branchId
    const relogin=(await request(null,'POST','/v1/sessions',{username:diner.username,password:diner.password},201)).token
    const second=(await request(relogin,'POST','/v1/sessions/current/scope',{tenantId:diner.tenantId,branchId:outlet})).token
    assert.equal((await request(second,'GET',restaurant+'/reservations?day='+D)).data.reservations.length,0)
    await request(second,'GET',restaurant+'/reservations/'+r1.id,undefined,404)
    await book(second,{start:at(D,'13:00'),party:2,manual:{tables:[T.T01],reason:'Other branch'}},404); pass(45,'second branch sees no reservations and cannot allocate branch-one tables')
    await write(viewer,'/reservations/'+r1.id,{version:1,start:at(D,'19:30'),party:2,accessible:false,guest,notes:'',occasion:'',reason:'Try'},403,undefined,'PUT')
    await book(viewer,{start:at(D,'12:00'),party:2},403)
    await request(channel,'GET',restaurant+'/reservations?day='+D,undefined,403)
    await write(host,'/guest/holds',{start:at(D6,'12:00'),party:2,accessible:false,guest,notes:''},403)
    const masked=(await request(host,'GET',restaurant+'/reservations?day='+D)).data.reservations.find(r=>r.id===r1.id)
    assert.deepEqual([masked.phone,masked.email],['•••01',''])
    assert.equal((await request(token,'GET',restaurant+'/reservations?day='+D)).data.reservations.find(r=>r.id===r1.id).phone,guest.phone)
    pass(46,'view-only, channel and host principals refused outside their grants; contact details masked without reservation.contact')

    step('bookings: customer channel')
    const times=await write(channel,'/guest/availability',{day:D6,party:2,accessible:false})
    assert.ok(times.times.length>0 && Object.keys(times.times[0]).sort().join()==='local,start')
    const gkey=randomUUID()
    const gh=await write(channel,'/guest/holds',{start:at(D6,times.times[0].local),party:2,accessible:false,guest:{name:'Web Guest',phone:'+92 300 0000009',email:''},notes:''},200,gkey)
    assert.equal(gh.outcome,'held'); assert.match(gh.reference,/^[A-Za-z0-9_-]{43}$/)
    Object.assign(shared,{reference:gh.reference,code:gh.code,day:D6})
    assert.deepEqual(Object.keys(gh).sort(),['code','expiresAt','local','outcome','party','reference','start'])
    const replay=await write(channel,'/guest/holds',{start:at(D6,times.times[0].local),party:2,accessible:false,guest:{name:'Web Guest',phone:'+92 300 0000009',email:''},notes:''},200,gkey)
    assert.deepEqual([replay.code,replay.reference],[gh.code,null])
    assert.equal(Number((await owner.query('SELECT count(*) n FROM command_receipts WHERE outcome::text LIKE $1',['%'+gh.reference+'%'])).rows[0].n),0)
    assert.equal(Number((await owner.query('SELECT count(*) n FROM rest_reservations WHERE token_hash IS NOT NULL AND code=$1',[gh.code])).rows[0].n),1)
    const confirmed=await write(channel,'/guest/confirm',{reference:gh.reference})
    assert.deepEqual([confirmed.state,confirmed.name],['confirmed','Web Guest'])
    assert.equal((await write(channel,'/guest/lookup',{reference:gh.reference})).state,'confirmed')
    assert.equal((await write(channel,'/guest/cancel',{reference:gh.reference})).state,'cancelled')
    assert.equal((await write(channel,'/guest/holds',{start:at(D6,'13:00'),party:9,accessible:false,guest,notes:''})).outcome,'unavailable')
    const gw=await write(channel,'/guest/waitlist',{party:2,accessible:false,guest:{name:'Remote Wait',phone:'+92 300 0000010'}})
    assert.ok(gw.position>=1)
    for (let i=0;i<10;i++) await write(abuser,'/guest/lookup',{reference:randomBytes(32).toString('base64url')},404)
    await write(abuser,'/guest/lookup',{reference:randomBytes(32).toString('base64url')},'429:RATE_LIMIT')
    // A 256-bit reference cannot be guessed, so misses are throttled but a matching reference is always honoured:
    // a third party's failures can never lock a guest out of their own booking.
    assert.equal((await write(abuser,'/guest/lookup',{reference:gh.reference})).state,'cancelled')
    pass(47,'forged references get 404; after ten misses further misses get 429, while a valid reference still succeeds')
    let limited=0
    for (let i=0;i<32;i++) {
      const r=await fetch(h.server().base+restaurant+'/guest/waitlist',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+flooder,
        'Idempotency-Key':randomUUID()},body:JSON.stringify({party:2,accessible:false,guest:{name:'Flood '+i,phone:'+92 300 0000011'}}),signal:AbortSignal.timeout(15000)})
      if (r.status===429) limited++
    }
    assert.equal(limited,2); pass(48,'channel writes capped at 30 per minute per principal; guest responses never include tables or staff data; oversized party refused')

    step('bookings: events, retry and time zones')
    for (let i=0;i<50&&!dinerSocket.length;i++) await new Promise(r=>setTimeout(r,100))
    assert.ok(dinerSocket.length>0 && dinerSocket.every(e=>e.tenantId===diner.tenantId))
    assert.equal(otherSocket.filter(e=>e.tenantId===diner.tenantId).length,0)
    const kinds=(await owner.query("SELECT DISTINCT kind FROM pos_outbox WHERE tenant_id=$1 AND (kind LIKE 'restaurant.reservation_%' OR kind LIKE 'restaurant.waitlist_%')",[diner.tenantId])).rows.map(r=>r.kind)
    for (const k of ['held','confirmed','modified','cancelled','expired','arrived','seated','completed','noshow'].map(x=>'restaurant.reservation_'+x)
      .concat(['joined','offered','accepted','declined','ended'].map(x=>'restaurant.waitlist_'+x))) assert.ok(kinds.includes(k),k)
    const guestEvents=(await owner.query("SELECT count(*)::int n FROM pos_outbox WHERE tenant_id=$1 AND payload->>'provenance'='guest'",[diner.tenantId])).rows[0].n
    assert.ok(guestEvents>=3)
    assert.equal((await owner.query("SELECT count(*)::int n FROM pos_outbox WHERE tenant_id=$1 AND payload::text ~ '(Alpha|\\+92|example\\.invalid)'",[diner.tenantId])).rows[0].n,0)
    pass(49,'invalidations reach only the owning tenant socket; durable events carry no guest contact data')
    const lost=randomUUID()
    const body={notes:'',occasion:'',source:'phone',hold:false,accessible:false,guest:{...guest,name:'Lost Response'},start:at(D6,'12:30'),party:2}
    await fetch(h.server().base+restaurant+'/reservations',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'Idempotency-Key':lost},
      body:JSON.stringify(body),signal:AbortSignal.timeout(1)}).catch(()=>{})
    await h.restart()
    const retried=await book(token,body,200,lost)
    assert.equal(retried.outcome,'confirmed')
    assert.equal(Number((await owner.query("SELECT count(*) n FROM rest_reservations WHERE guest_name='Lost Response'")).rows[0].n),1)
    const heldAcross=await book(token,{start:at(D6,'12:45'),party:2,hold:true,guest:{...guest,name:'Across Restart'}})
    await h.restart()
    assert.equal((await write(token,'/reservations/'+heldAcross.id+'/confirm',{version:heldAcross.version})).id,heldAcross.id)
    pass(50,'abandoned request then API restart: same-key retry yields exactly one booking; a hold survives restart and confirms')
    const london=await provision('LONDON','Europe/London')
    const lt=london.token
    const L1=await id(put(lt,'/tables',{name:'L1',capacity:4,active:true}))
    await put(lt,'/tables',{name:'L2',capacity:4,active:true})
    const lp=(await read(lt,'/booking')).policy
    await put(lt,'/booking/policy',{...lp,horizonDays:365})
    const lastSunday=(y,m)=>{const d=new Date(Date.UTC(y,m+1,0));d.setUTCDate(d.getUTCDate()-d.getUTCDay());return d.toISOString().slice(0,10)}
    const year=new Date().getUTCFullYear(), ahead=d=>Date.parse(d)>Date.now()+2*86400000
    const spring=[year,year+1].map(y=>lastSunday(y,2)).find(ahead), autumn=[year,year+1].map(y=>lastSunday(y,9)).find(ahead)
    for (const d of [spring,autumn]) await put(lt,'/booking/calendar',{day:d,closed:false,opens:'00:00',closes:'23:00',reason:'Clock change service',remove:false})
    const lbook=(body,status=200)=>write(lt,'/reservations',{notes:'',occasion:'',source:'staff',hold:false,accessible:false,guest,party:2,...body},status)
    await lbook({start:spring+'T01:30'},422)
    assert.equal((await lbook({start:spring+'T03:00'})).start,spring+'T02:00:00.000Z')
    await lbook({start:autumn+'T01:30'},422)
    await lbook({start:autumn+'T01:30',offset:'+05:00'},422)
    const earlier=await lbook({start:autumn+'T01:30',offset:'+01:00',manual:{tables:[L1],reason:'First'}})
    const later=await lbook({start:autumn+'T01:30',offset:'+00:00'})
    assert.deepEqual([earlier.start,later.start],[autumn+'T00:30:00.000Z',autumn+'T01:30:00.000Z'])
    assert.notDeepEqual(later.tables,[L1]); pass(25,'Europe/London: skipped 01:30 rejected, repeated 01:30 needs an offset, both occurrences stored as distinct UTC instants')
    await invariant()

    step('bookings: allocation timing')
    const big=await provision('SCALE')
    const bigIds=[]
    for (let i=0;i<80;i++) bigIds.push(await id(put(big.token,'/tables',{name:'S'+String(i).padStart(2,'0'),capacity:2+(i%4)*2,active:true,accessible:i%10===0})))
    for (let i=0;i<30;i++) await put(big.token,'/combinations',{name:'C'+i,capacity:(2+(i%4)*2)*2,active:true,setupMinutes:5,notes:'',tables:[bigIds[i*2],bigIds[i*2+1]]})
    await put(big.token,'/booking/hours',{hours:[0,1,2,3,4,5,6].map(weekday=>({weekday,opens:'11:00',closes:'23:00'}))})
    const timings=[]
    for (const party of [2,5,9]) timings.push((await write(big.token,'/availability',{day:D,party,accessible:false})).elapsedMs)
    const bookTimes=[]
    for (let i=0;i<20;i++) {
      const r=await write(big.token,'/reservations',{notes:'',occasion:'',source:'staff',hold:false,accessible:false,guest,start:at(D,'19:00'),party:4})
      if (r.outcome==='confirmed') bookTimes.push((await read(big.token,'/reservations/'+r.id)).decision.elapsedMs)
    }
    console.log('BOOKING_METRICS '+JSON.stringify({tables:80,combinations:30,availabilityDayMs:timings,bookingDecisionMsMax:Math.max(...bookTimes),
      bookingDecisionMsMedian:bookTimes.sort((a,b)=>a-b)[Math.floor(bookTimes.length/2)],bookings:bookTimes.length}))
    await invariant()
    const missingScenarios=Array.from({length:50},(_,i)=>i+1).filter(n=>!scenarios.has(n))
    assert.deepEqual(missingScenarios,[])
    console.log('BOOKING_SCENARIOS '+JSON.stringify(Object.fromEntries([...scenarios].sort((a,b)=>a[0]-b[0]))))
    console.log('PASS reservations: '+scenarios.size+' handover scenarios, exclusion-constraint invariants, holds, waitlist, channel, DST and restart retry')
    return shared
  } finally {for (const ws of sockets) ws.terminate()}
}
