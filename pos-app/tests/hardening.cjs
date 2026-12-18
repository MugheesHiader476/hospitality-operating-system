// Phase 5–7 hardening verification (18 Dec 2026): error classification (SF-P5-01), durable booking-channel guard
// (SF-P7-02/03), least-privilege channel separation and guest-data retention (SF-P7-04).
// Runs through the real HTTP API on the guarded disposable cluster. "Time travel" (moving a window or a booking into
// the past) is done on the owner connection and labelled; it stands in for waiting and never performs the action under test.
const assert=require('node:assert/strict')
const {randomUUID,randomBytes,createHash}=require('node:crypto')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const readline=require('node:readline')
const pg=require('pg')

module.exports=async function hardening(h,booked) {
  const {request,read,write,member,owner,step,restaurant,base,other,connection}=h
  const {diner}=booked
  const runtime=process.env.POS_PG_USER
  assert.match(runtime,/^runtime_[a-f0-9]{24}$/)
  const call=async(token,method,route,body,key=randomUUID(),url=h.server().base)=>{
    const headers={'Content-Type':'application/json','Idempotency-Key':key}
    if(token)headers.Authorization='Bearer '+token
    const r=await fetch(url+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)})
    return {status:r.status,body:await r.json(),retryAfter:r.headers.get('retry-after')}
  }
  const login=async(username,password,device)=>{
    const r=await fetch(h.server().base+'/v1/sessions',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':randomUUID(),'X-Device':device},
      body:JSON.stringify({username,password}),signal:AbortSignal.timeout(15000)})
    assert.equal(r.status,201)
    return {token:r.headers.get('x-session-token'),user:(await r.json()).user}
  }
  const principal=async(tenant,name,grants)=>{
    const password=randomUUID()
    const roles=(await request(tenant.token,'GET',base+'roles')).data
    await request(tenant.token,'POST',base+'members',{username:name,fullName:'Training '+name,plainPassword:password,roleId:roles.find(r=>r.roleName==='Cashier').roleId},201)
    await request(tenant.token,'PUT',base+'access-roles',{name,grants})
    await request(tenant.token,'PUT',base+'memberships',{username:name,role:name,active:true,denied:[]})
    return {username:name,password}
  }
  const forged=()=>({reference:randomBytes(32).toString('base64url')})
  const sanitized=body=>{
    assert.deepEqual(Object.keys(body).sort(),['code','correlation','detail','status'])
    assert.doesNotMatch(body.detail+body.code,/permission|relation|rest_|SQL|terminat|constraint|duplicate|select|insert/i)
  }

  step('hardening: error classification table (SF-P5-01)')
  const {classify}=require('../services/core-api/dist/services/core-api/errors')
  const {Problem}=require('../services/core-api/dist/packages/contracts/problems')
  const pgError=(code,extra={})=>Object.assign(new Error('raw driver message select * from secret_table'),{code,detail:'Key (contact_email)=(guest@example.invalid) already exists.',
    constraint:'rest_example_key',table:'rest_example'},extra)
  const table=[
    ['23505',409,'CONFLICT',false],['23P01',409,'TABLE_TAKEN',false],['23503',422,'INVALID_REFERENCE',false],['23514',422,'INVALID_INPUT',false],
    ['23502',422,'INVALID_INPUT',false],['22P02',422,'INVALID_INPUT',false],['22003',422,'INVALID_INPUT',false],
    ['40001',503,'CONCURRENT_UPDATE',true],['40P01',503,'CONCURRENT_UPDATE',true],['55P03',503,'CONCURRENT_UPDATE',true],
    ['08006',503,'UNAVAILABLE',true],['08003',503,'UNAVAILABLE',true],['57P01',503,'UNAVAILABLE',true],['57P03',503,'UNAVAILABLE',true],
    ['53300',503,'UNAVAILABLE',true],['57014',503,'UNAVAILABLE',true],
    ['42501',500,'CONFIGURATION',false],['28P01',500,'CONFIGURATION',false],['28000',500,'CONFIGURATION',false],['3D000',500,'CONFIGURATION',false],
    ['42P01',500,'CONFIGURATION',false],['42703',500,'CONFIGURATION',false],['42601',500,'CONFIGURATION',false],['XX000',500,'CONFIGURATION',false],
    ['P0001',500,'INTERNAL',false],['25006',500,'INTERNAL',false]]
  for(const [code,status,name,retryable] of table){
    const c=classify(pgError(code))
    assert.deepEqual([c.problem.status,c.problem.code,c.retryable],[status,name,retryable],code)
    // Protected log: SQLSTATE, constraint and table only. Never the driver message or key values.
    assert.deepEqual(Object.keys(c.log).sort(),['constraint','kind','sqlstate','table'],code)
    assert.doesNotMatch(JSON.stringify(c.log)+c.problem.message,/guest@example|secret_table|raw driver/,code)
  }
  for(const [error,status,name,retryable] of [
    [Object.assign(new Error('read ECONNRESET'),{code:'ECONNRESET'}),503,'UNAVAILABLE',true],
    [Object.assign(new Error('connect ECONNREFUSED'),{code:'ECONNREFUSED'}),503,'UNAVAILABLE',true],
    [new Error('Connection terminated unexpectedly'),503,'UNAVAILABLE',true],
    [new Error('timeout exceeded when trying to connect'),503,'UNAVAILABLE',true],
    [new Error('Database unavailable'),503,'UNAVAILABLE',true],[new Error('Cannot use a pool after calling end on the pool'),503,'UNAVAILABLE',true],
    [new Error('Invalid restaurant response'),500,'INTERNAL',false],
    [new Error('database is weird'),500,'INTERNAL',false],
    [Object.assign(new Error('x'),{code:'ERR_SOMETHING'}),500,'INTERNAL',false],
    [new Problem(403,'FORBIDDEN','This operation is not permitted.'),403,'FORBIDDEN',false],
    [new Problem(401,'INVALID_CREDENTIALS','Invalid username or password.'),401,'INVALID_CREDENTIALS',false],
    [Object.assign(new Error('Please sign in again.'),{name:'PublicError'}),401,'SESSION_EXPIRED',false],
    [{status:404},404,'NOT_FOUND',false],[{status:400},400,'MALFORMED',false]]){
    const c=classify(error)
    assert.deepEqual([c.problem.status,c.problem.code,c.retryable],[status,name,retryable],String(error.message??error.status))
  }

  step('hardening: live permanent privilege defect maps to 500, not a retryable 503')
  const policy0={revision:0,enabled:false,reservationDays:null,waitlistDays:null,approval:''}
  await owner.query(`REVOKE INSERT ON rest_guest_retention FROM ${runtime}`)
  const revokedKey=randomUUID()
  let r=await call(diner.token,'PUT',restaurant+'/guest-data/retention',policy0,revokedKey)
  assert.deepEqual([r.status,r.body.code,r.retryAfter],[500,'CONFIGURATION',null],JSON.stringify(r.body))
  sanitized(r.body)
  await owner.query(`GRANT INSERT ON rest_guest_retention TO ${runtime}`)
  // Nothing was applied, so the same command ID now succeeds.
  r=await call(diner.token,'PUT',restaurant+'/guest-data/retention',policy0,revokedKey)
  assert.deepEqual([r.status,r.body.data.revision],[200,1])

  step('hardening: live connection interruption maps to a retryable 503 and the retry applies once')
  const locker=new pg.Client(connection)
  // pg_terminate_backend needs membership of the target role, so the interruption is issued from a runtime-role session.
  const peer=new pg.Client({...connection,user:runtime,password:process.env.POS_PG_PASSWORD})
  await locker.connect()
  await peer.connect()
  try {
    await locker.query('SELECT pg_advisory_lock(146009,$1)',[diner.branchId])
    const key=randomUUID()
    const pending=call(diner.token,'PUT',restaurant+'/guest-data/retention',{...policy0,revision:1},key)
    let pid
    for(let i=0;i<100&&!pid;i++){
      pid=(await peer.query(`SELECT l.pid FROM pg_locks l JOIN pg_stat_activity a USING(pid) WHERE l.locktype='advisory' AND NOT l.granted
        AND l.classid=146009 AND l.objid=$1 AND a.usename=current_user`,[diner.branchId])).rows[0]?.pid
      if(!pid)await new Promise(res=>setTimeout(res,50))
    }
    assert.ok(pid,'API writer never waited on the branch lock')
    assert.equal((await peer.query('SELECT pg_terminate_backend($1) AS ok',[pid])).rows[0].ok,true)
    r=await pending
    assert.deepEqual([r.status,r.body.code,r.retryAfter],[503,'UNAVAILABLE','5'],JSON.stringify(r.body))
    sanitized(r.body)
    await locker.query('SELECT pg_advisory_unlock(146009,$1)',[diner.branchId])
    r=await call(diner.token,'PUT',restaurant+'/guest-data/retention',{...policy0,revision:1},key)
    assert.deepEqual([r.status,r.body.data.revision],[200,2])
    assert.equal(Number((await owner.query('SELECT count(*) n FROM command_receipts WHERE operation_id=$1',[key])).rows[0].n),1)
  } finally {await locker.end();await peer.end()}
  console.log('PASS error classification: '+(table.length+14)+' classifier cases; live 42501 -> 500 CONFIGURATION, live 57P01 -> 503 UNAVAILABLE with Retry-After, sanitized bodies, single-apply retry')

  step('hardening: durable booking-channel guard')
  const guard=await principal(diner,'GuardChannel',['booking.channel'])
  const guardId=(await owner.query('SELECT userid FROM users WHERE username=$1',[guard.username])).rows[0].userid
  const a=(await login(guard.username,guard.password,'kiosk-a')).token
  const b=(await login(guard.username,guard.password,'kiosk-b')).token
  const lookup=(token,body,url)=>call(token,'POST',restaurant+'/guest/lookup',body,randomUUID(),url)
  for(let i=0;i<10;i++)assert.equal((await lookup(a,forged())).status,404)
  assert.equal((await lookup(a,forged())).status,429)
  assert.equal((await lookup(b,forged())).status,404,'another kiosk keeps its own budget')
  r=await lookup(a,{reference:booked.reference})
  assert.deepEqual([r.status,r.body.data.code],[200,booked.code],'a valid reference is honoured despite third-party misses')
  await h.restart()
  assert.equal((await lookup(a,forged())).status,429,'miss budget survives an API restart')
  // Independent second API process sharing the database.
  const child=spawn(process.execPath,['tests/api-instance.cjs'],{env:process.env,stdio:['pipe','pipe','inherit']})
  try {
    const [line]=await Promise.race([once(readline.createInterface({input:child.stdout}),'line'),
      new Promise((_,rej)=>setTimeout(()=>rej(Error('second instance did not start')),20000))])
    const second=JSON.parse(line).base
    assert.notEqual(second,h.server().base)
    for(let i=0;i<5;i++)assert.equal((await lookup(b,forged())).status,404)
    for(let i=0;i<4;i++)assert.equal((await lookup(b,forged(),second)).status,404)
    assert.equal((await lookup(b,forged(),second)).status,429,'counts are shared across instances')
    assert.equal((await lookup(b,forged())).status,429)
    // Genuine concurrency across both instances: exactly ten misses are admitted as 404.
    const c=(await login(guard.username,guard.password,'kiosk-c')).token
    const burst=await Promise.all(Array.from({length:24},(_,i)=>lookup(c,forged(),i%2?second:undefined)))
    const statuses=burst.map(x=>x.status).sort()
    assert.deepEqual([statuses.filter(s=>s===404).length,statuses.filter(s=>s===429).length],[10,14],JSON.stringify(statuses))
    const writes=await Promise.all(Array.from({length:40},(_,i)=>call(c,'POST',restaurant+'/guest/waitlist',
      {party:2,accessible:false,guest:{name:'Burst '+i,phone:'+92 300 0000012'}},randomUUID(),i%2?second:undefined)))
    // Lookups never spend the write budget: exactly 30 of 40 concurrent waiting-list joins are admitted.
    assert.deepEqual([writes.filter(x=>x.status===200).length,writes.filter(x=>x.status===429).length],[30,10],JSON.stringify(writes.map(x=>x.status)))
    // With both its write and miss budgets exhausted, the same shared session still serves a valid reference.
    r=await lookup(c,{reference:booked.reference},second)
    assert.deepEqual([r.status,r.body.data?.code],[200,booked.code],'an exhausted gateway session never blocks an existing booking')
  } finally {child.stdin.end();await Promise.race([once(child,'exit'),new Promise(res=>setTimeout(()=>{child.kill('SIGKILL');res()},10000))])}
  // Time travel: the kiosk-a window started more than 60 seconds ago.
  await owner.query(`UPDATE rest_channel_guard SET window_start=window_start-interval '61 seconds' WHERE principal=$1 AND client=$2`,
    [guardId,createHash('sha256').update('booking-client\0kiosk-a').digest()])
  assert.equal((await lookup(a,forged())).status,404,'an expired window resets; no permanent lockout')
  // Bounded storage: windows older than ten minutes are deleted by ordinary traffic.
  const kioskB=createHash('sha256').update('booking-client\0kiosk-b').digest()
  await owner.query(`UPDATE rest_channel_guard SET window_start=window_start-interval '11 minutes' WHERE principal=$1 AND client=$2`,[guardId,kioskB])
  assert.equal((await lookup(a,forged())).status,404)
  assert.equal(Number((await owner.query('SELECT count(*) n FROM rest_channel_guard WHERE principal=$1 AND client=$2',[guardId,kioskB])).rows[0].n),0)
  // Privacy: counts only. No reference, digest, device name or contact is stored.
  const columns=(await owner.query(`SELECT column_name FROM information_schema.columns WHERE table_name='rest_channel_guard' ORDER BY ordinal_position`)).rows.map(x=>x.column_name)
  assert.deepEqual(columns,['tenant_id','branch_id','id','principal','client','window_start','writes','failures'])
  const tokenDigest=createHash('sha256').update(booked.reference).digest()
  assert.equal(Number((await owner.query('SELECT count(*) n FROM rest_channel_guard WHERE client=$1',[tokenDigest])).rows[0].n),0)
  assert.ok(Number((await owner.query('SELECT count(*) n FROM rest_channel_guard WHERE principal=$1',[guardId])).rows[0].n)<=4)
  console.log('PASS durable channel guard: per-kiosk miss budget, valid reference never locked out, survives restart, shared by two API processes, exact under 24+40 concurrent requests, exhausted session still serves a valid reference, window expiry, bounded cleanup, counts-only storage')

  step('hardening: least-privilege booking channel')
  const ownerLogin=await login(diner.username,diner.password,'owner-desk')
  assert.ok(!ownerLogin.user.permissions.includes('booking.channel'),'owners do not hold the customer channel grant')
  assert.ok(ownerLogin.user.permissions.includes('guest.retention'))
  assert.equal((await call(diner.token,'PUT',base+'access-roles',{name:'Retention',grants:['guest.retention']})).status,403,'guest.retention is owner-only')
  r=await lookup(diner.token,{reference:booked.reference})
  assert.equal(r.status,403,'an owner cannot act as an anonymous guest')
  assert.equal((await call(diner.token,'PUT',base+'access-roles',{name:'MixedChannel',grants:['booking.channel','reservation.view']})).status,403,
    'a role cannot combine the channel grant with staff grants')
  // Defence in depth for roles stored before this rule: insert one directly (owner connection) and check the runtime refusal.
  const mixed=await member(diner,'MixedChannel',['reservation.view'])
  await owner.query(`UPDATE branch_roles SET grants=ARRAY['booking.channel','reservation.view'] WHERE tenant_id=$1 AND name='MixedChannel'`,[diner.tenantId])
  assert.equal((await call(mixed,'POST',restaurant+'/guest/availability',{day:booked.day,party:2,accessible:false})).status,403,'a staff role cannot double as the channel')
  assert.equal((await call(a,'GET',restaurant+'/reservations?day='+booked.day)).status,403)
  assert.equal((await call(a,'GET',restaurant+'/guest-data/retention')).status,403)
  const otherChannel=await member(other,'OtherChannel',['booking.channel'])
  assert.equal((await lookup(otherChannel,{reference:booked.reference})).status,404,'a reference never resolves in another tenant')
  console.log('PASS least privilege: owner/admin lack booking.channel, guest.retention owner-only, mixed staff+channel role refused, channel refused staff and governance operations, cross-tenant reference 404')

  step('hardening: guest-data retention (no default period; owner-approved policy only)')
  let view=await read(diner.token,'/guest-data/retention')
  assert.deepEqual([view.policy.enabled,view.policy.reservationDays,view.eligible.reservations,view.eligible.waitlist],[false,null,0,0])
  assert.equal((await call(mixed,'GET',restaurant+'/guest-data/retention')).status,403)
  await write(diner.token,'/guest-data/retention',{revision:view.policy.revision,enabled:true,reservationDays:30,waitlistDays:30,approval:''},'409:RESTAURANT_CONFLICT',undefined,'PUT')
  const saved=await write(diner.token,'/guest-data/retention',{revision:view.policy.revision,enabled:true,reservationDays:30,waitlistDays:30,
    approval:'Synthetic test policy TP-1 (not a legal period)'},200,undefined,'PUT')
  view=await read(diner.token,'/guest-data/retention')
  assert.equal(view.policy.revision,saved.revision)
  const nothingOld={reservations:view.eligible.reservations,waitlist:view.eligible.waitlist}
  const scope=[diner.tenantId,diner.branchId]
  const ledger=async()=>(await owner.query(`SELECT (SELECT count(*) FROM sales)::int s,(SELECT count(*) FROM payments)::int p,
    (SELECT count(*) FROM rest_bills)::int b,(SELECT count(*) FROM rest_sessions)::int sess,(SELECT count(*) FROM rest_reservation_history)::int hist`)).rows[0]
  const before=await ledger()
  // Time travel: the cancelled guest booking and the terminal waiting-list entries ended 40 days ago.
  const target=(await owner.query(`UPDATE rest_reservations SET starts_at=starts_at-interval '40 days',ends_at=ends_at-interval '40 days',
    cancelled_at=cancelled_at-interval '40 days' WHERE tenant_id=$1 AND branch_id=$2 AND code=$3 AND state='cancelled' RETURNING id,party,state`,[...scope,booked.code])).rows[0]
  assert.ok(target)
  const waits=(await owner.query(`UPDATE rest_waitlist SET joined_at=joined_at-interval '40 days',ended_at=ended_at-interval '40 days',seated_at=seated_at-interval '40 days'
    WHERE tenant_id=$1 AND branch_id=$2 AND state IN ('seated','cancelled','left') RETURNING id`,[...scope])).rows.map(x=>x.id)
  view=await read(diner.token,'/guest-data/retention')
  assert.equal(view.eligible.reservations,nothingOld.reservations+1)
  assert.equal(view.eligible.waitlist,nothingOld.waitlist+waits.length)
  assert.doesNotMatch(JSON.stringify(view),/Web Guest|\+92/)
  await write(diner.token,'/guest-data/retention/apply',{revision:view.policy.revision+1,limit:500},'409:RESTAURANT_CONFLICT')
  const applied=await write(diner.token,'/guest-data/retention/apply',{revision:view.policy.revision,limit:500})
  assert.deepEqual(applied,view.eligible)
  const row=(await owner.query('SELECT guest_name,contact_phone,contact_email,notes,occasion,token_hash,anonymised_at,party,state FROM rest_reservations WHERE id=$1',[target.id])).rows[0]
  assert.deepEqual([row.guest_name,row.contact_phone,row.contact_email,row.notes,row.occasion,row.token_hash,row.party,row.state],
    ['Anonymised guest','','','','',null,target.party,'cancelled'])
  assert.ok(row.anonymised_at)
  assert.equal(Number((await owner.query(`SELECT count(*) n FROM rest_waitlist WHERE id=ANY($1) AND (anonymised_at IS NULL OR contact_phone<>'' OR guest_name<>'Anonymised guest')`,[waits])).rows[0].n),0)
  assert.deepEqual(await ledger(),before,'financial and operational records are preserved')
  const fresh=(await login(guard.username,guard.password,'kiosk-d')).token
  assert.equal((await lookup(fresh,{reference:booked.reference})).status,404,'the self-service reference is revoked')
  const erasures=(await owner.query(`SELECT kind,basis,policy_revision,reason FROM rest_guest_erasures WHERE tenant_id=$1 AND branch_id=$2`,scope)).rows
  assert.equal(erasures.length,applied.reservations+applied.waitlist)
  assert.ok(erasures.every(e=>e.basis==='retention'&&e.policy_revision===view.policy.revision&&e.reason===''))
  const ecols=(await owner.query(`SELECT column_name FROM information_schema.columns WHERE table_name='rest_guest_erasures' ORDER BY ordinal_position`)).rows.map(x=>x.column_name)
  assert.deepEqual(ecols,['tenant_id','branch_id','id','kind','entity_id','basis','policy_revision','reason','actor','at'])
  const events=(await owner.query(`SELECT payload FROM pos_outbox WHERE tenant_id=$1 AND kind='restaurant.guest_anonymised'`,[diner.tenantId])).rows
  assert.equal(events.length,erasures.length)
  assert.ok(events.every(e=>Object.keys(e.payload).sort().join()==='provenance,zone'))
  assert.equal((await read(diner.token,'/guest-data/retention')).eligible.reservations,0)
  // Individual erasure requests.
  const active=(await owner.query(`SELECT id FROM rest_reservations WHERE tenant_id=$1 AND branch_id=$2 AND state IN ('confirmed','held','arrived','seated') LIMIT 1`,scope)).rows[0]
  if(active)await write(diner.token,'/guest-data/erasures',{kind:'reservation',id:active.id,reason:'Guest request'},'409:RESTAURANT_CONFLICT')
  await write(diner.token,'/guest-data/erasures',{kind:'reservation',id:2147483000,reason:'Guest request'},404)
  const terminal=(await owner.query(`SELECT id FROM rest_reservations WHERE tenant_id=$1 AND branch_id=$2 AND state IN ('completed','cancelled','expired','no_show') AND anonymised_at IS NULL LIMIT 1`,scope)).rows[0]
  assert.ok(terminal,'fixture has a recent terminal booking')
  assert.equal((await write(diner.token,'/guest-data/erasures',{kind:'reservation',id:terminal.id,reason:'Guest request R-1'})).anonymised,true)
  assert.equal((await write(diner.token,'/guest-data/erasures',{kind:'reservation',id:terminal.id,reason:'Guest request R-1'})).anonymised,false)
  assert.equal((await owner.query(`SELECT basis FROM rest_guest_erasures WHERE kind='reservation' AND entity_id=$1 AND tenant_id=$2`,[terminal.id,diner.tenantId])).rows[0].basis,'request')
  // Command receipts outlive retention, so guest names are never kept in them.
  assert.equal(Number((await owner.query(`SELECT count(*) n FROM command_receipts WHERE outcome::text ~ '(Web Guest|Remote Wait)'`)).rows[0].n),0)
  // Disabling stops automatic anonymisation.
  const off=await write(diner.token,'/guest-data/retention',{revision:view.policy.revision,enabled:false,reservationDays:30,waitlistDays:30,approval:'Paused'},200,undefined,'PUT')
  await write(diner.token,'/guest-data/retention/apply',{revision:off.revision,limit:10},'409:RESTAURANT_CONFLICT')
  console.log('PASS guest-data retention: disabled by default, approval required, dry-run counts only, bounded apply, contact and reference removed, ledgers preserved, PII-free erasure log and events, individual requests, receipt redaction')
}
