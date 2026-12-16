require('./guard.cjs')()
const assert=require('node:assert/strict')
const {randomUUID:id}=require('node:crypto')
const load=path=>require('../services/core-api/dist/'+path)
const {start}=load('services/core-api/main')
let server
const credentials={username:'control',password:id()}
const setup={'X-Provisioning':process.env.POS_BOOTSTRAP_SECRET}
const branch='/v1/branches/local'
async function request(token,method,path,body,headers={},status=200){
  const response=await fetch(server.base+(path.startsWith('/v1/')?path:branch+path),{
    method,headers:{...(token?{authorization:'Bearer '+token}:{}),'Content-Type':'application/json',...headers},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)})
  const data=await response.json()
  if(status) assert.equal(response.status,status,method+' '+path+' '+(data.code??'unexpected')+' '+response.status)
  assert.ok(response.headers.get('x-request-id'))
  if (!response.ok) {
    assert.ok(data.correlation && data.code)
    assert.ok(!/SQLSTATE|postgres|stack|passwordhash|error:|\/tmp\//i.test(JSON.stringify(data)))
  }
  return {data,status:response.status,token:response.headers.get('x-session-token')}
}
async function login(creds) {
  const result=await request(null,'POST','/v1/sessions',creds,{},201)
  assert.ok(result.token && !JSON.stringify(result.data).includes(result.token))
  return result.token
}
async function suite() {
  const db=load('packages/database/database')
  const role='runtime_'+process.env.POS_TEST_ID
  db.initDb()
  await load('services/core-api/main').prepare('api')
  const grants=require('node:fs').readFileSync('services/core-api/grants.sql','utf8')
  await db.getDb().query(grants.replaceAll(':"runtime"',role).replaceAll(':"archive"',process.env.POS_ARCHIVE_USER))
  await db.closeDb()
  Object.assign(process.env,{POS_PREPARED:'yes',POS_PG_USER:role,POS_PG_PASSWORD:process.env.POS_RUNTIME_PASSWORD})
  delete process.env.POS_RUNTIME_PASSWORD
  server=await start({quiet:true})
  for (const sql of ['CREATE TABLE forbidden(id int)','UPDATE pos_authority SET writer=writer','DELETE FROM auditlogs WHERE false',
     'UPDATE payments SET amount=amount WHERE false','UPDATE schema_migrations SET version=version'])
    await assert.rejects(db.run(sql),{code:'42501'})
  assert.equal((await db.get("SELECT has_table_privilege($1,'sales','UPDATE') AS permitted",[process.env.POS_ARCHIVE_USER])).permitted,false)
  console.log('PASS non-owner runtime, migration and ledger privilege separation')
  await request(null,'GET','/v1/ready')
  const initial={username:credentials.username,fullName:'Control User',plainPassword:credentials.password}
  await request(null,'POST','/v1/provisioning',initial,{},403)
  const init=await Promise.all([0,1].map(()=>request(null,'POST','/v1/provisioning',initial,setup,0)))
  assert.deepEqual(init.map(r=>r.status).sort(),[201,409])
  const admin=await login(credentials)
  await request(admin,'GET','/v1/sessions/current')
  console.log('PASS real NestJS bootstrap race and opaque session')
  await require('./network.cjs')({server,login,request,credentials,admin,restart:async options=>{
    await server.close()
    await options.offline?.()
    server=await start({quiet:true,...options})
    return server
  }})
}
suite().catch(e=>{
  console.error(e.code||e.name,e.message.split('\n')[0],e.stack.split('\n').filter(l=>l.includes('tests/')).join('\n'))
  process.exitCode=1
}).finally(async()=>{await server?.close()})
