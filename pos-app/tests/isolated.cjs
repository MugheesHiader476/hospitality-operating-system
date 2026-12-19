const fs = require('node:fs')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { execFileSync, spawnSync } = require('node:child_process')
const guard = require('./guard.cjs')
const token = () => randomBytes(24).toString('hex')
const id = token().slice(0,24)
const root = '/tmp/sspg-' + id
const db = 'test_' + id
const role = 'tester_' + id
const marker = token()
const pw = token()
const controlPw=token()
const runtimePw = token()
const archivePw = token()
const mode = process.argv[2]
const commands = {
  guard: null,
  restaurant:['node','tests/restaurant.cjs'],
  'restaurant-ui':['node','tests/restaurant.cjs','ui'],
  'web-ui':['node','tests/restaurant.cjs','web'],
  inventory:['node','tests/evolution.cjs','inventory'],
  evolution:['node','tests/evolution.cjs'],
  tenants:['node','tests/api.cjs','tenants'],
  api: ['node','tests/api.cjs'],
  'desktop-api':['node','tests/desktop-api.cjs'],
  services: ['node', 'tests/services.cjs'],
  ui: ['node_modules/.bin/electron', 'tests/ui-smoke.cjs'],
  'package-api':['node','tests/package-smoke.cjs'],
  package: ['node', 'tests/package-smoke.cjs'],
  upgrade: ['node', 'tests/upgrade.cjs']
}
assert(Object.hasOwn(commands, mode))
const bin = execFileSync('pg_config',['--bindir'],{encoding:'utf8'}).trim()
const env = { PATH: bin + ':' + process.env.PATH, HOME: root, LANG:'C.UTF-8', TMPDIR:root }
for (const name of ['DISPLAY','WAYLAND_DISPLAY','XDG_RUNTIME_DIR','XAUTHORITY']) {
  if (process.env[name]) env[name] = process.env[name]
}
const admin = 'owner_' + id
const adminPw = token()
const run = (tool,args,options={}) => execFileSync(bin+'/'+tool,args,{env,timeout:30000,stdio:'pipe',...options})
fs.mkdirSync(root,{mode:0o700})
const clusters = []
const destinations = [root]
if (mode === 'services'||mode==='tenants'||mode==='restaurant') destinations.push(root+'/recovery')
try {
  fs.writeFileSync(root+'/identity',marker,{mode:0o600})
  fs.writeFileSync(root+'/initpw',adminPw+'\n',{mode:0o600})
  for (const socket of destinations) {
    if (socket!==root) fs.mkdirSync(socket,{mode:0o700})
    const cluster=socket+'/cluster'
    run('initdb',['-D',cluster,'--auth=scram-sha-256','--username='+admin,'--pwfile='+root+'/initpw','--no-locale','-E','UTF8'])
    clusters.push(cluster)
    run('pg_ctl',['-D',cluster,'-w','-l',socket+'/server.log','-o',"-k "+socket+" -h '' -p 5432 -c shared_buffers=24MB",'start'])
    const name=socket===root ? db : 'recovery_'+id
    const comment=socket===root ? marker : 'securestore-disposable:'+name
    run('psql',['-Xqw','-h',socket,'-p','5432','-U',admin,'-d','postgres','-v','ON_ERROR_STOP=1'],{
      env:{...env,PGPASSWORD:adminPw},
      input:`CREATE ROLE ${role} LOGIN PASSWORD '${pw}';
             CREATE ROLE archive_${id} LOGIN NOINHERIT PASSWORD '${archivePw}';
             CREATE ROLE control_${id} LOGIN NOINHERIT PASSWORD '${controlPw}';
             CREATE ROLE runtime_${id} LOGIN NOINHERIT PASSWORD '${runtimePw}';
             CREATE DATABASE ${name} OWNER ${role};
             COMMENT ON DATABASE ${name} IS '${comment}';`})
  }
  Object.assign(env, { POS_ENV:'test', POS_MODE:'legacy', POS_RECOVERY_DB: 'recovery_'+id, POS_PG_HOST:root, POS_PG_PORT:'5432', POS_PG_DB:db,
    POS_PG_USER:role, POS_PG_PASSWORD:pw, POS_TEST_ID:id, POS_TEST_MARKER:marker, POS_DATA_DIR:root+'/app' })
  for (const change of [{POS_ENV:'production'}, {POS_PG_HOST:'localhost'}, {POS_PG_DB:'postgres'},
    {POS_PG_USER:admin}, {POS_TEST_MARKER:token()}, {POS_PG_PORT:'5433'}, {POS_PG_PASSWORD:''}]) {
    assert.throws(()=>guard({...env,...change}),/refused/)
  }
  guard(env)
  if(mode==='desktop-api' && process.env.POS_VISUAL==='1')env.POS_VISUAL='1'
  if(mode==='restaurant-ui')env.POS_UI_EVIDENCE=require('node:path').resolve('artifacts/desktop-review')
  if(mode==='desktop-api'||mode==='ui')env.POS_UI_EVIDENCE=require('node:path').resolve('artifacts/desktop-review/retail')
  if(mode==='web-ui')env.PLAYWRIGHT_BROWSERS_PATH=process.env.PLAYWRIGHT_BROWSERS_PATH||require('node:os').homedir()+'/.cache/ms-playwright'
  if(/^[1-9]\d{0,3}$/.test(process.env.POS_PDF_STRESS||''))env.POS_PDF_STRESS=process.env.POS_PDF_STRESS
  if(['tenants','api','desktop-api','package-api','restaurant','restaurant-ui','web-ui'].includes(mode)) Object.assign(env,{POS_CONTROL_USER:'control_'+id,POS_CONTROL_PASSWORD:controlPw,POS_RUNTIME_PASSWORD:runtimePw,POS_MODE:'api',POS_API_PORT:'0',POS_BOOTSTRAP_SECRET:token()})
  if (mode==='api'||mode==='desktop-api'||mode==='package-api') Object.assign(env,{POS_MODE:'api',POS_API_PORT:'0',POS_BOOTSTRAP_SECRET:token()})
  console.log('Verified private socket, database owner and marker. Seven invalid targets refused.')
  if (commands[mode]) {
    const [file,...args] = commands[mode]
    const child = spawnSync(file,args,{env,stdio:'inherit',timeout:150000})
    if (child.error) throw child.error
    process.exitCode = child.status ?? 1
  }
} catch (err) {
  console.error(err.message.replaceAll(controlPw,'[redacted]').replaceAll(archivePw,'[redacted]').replaceAll(runtimePw,'[redacted]').replaceAll(pw,'[redacted]').replaceAll(adminPw,'[redacted]'))
  process.exitCode=1
} finally {
  if (fs.readFileSync(root+'/identity','utf8') !== marker) throw Error('Cleanup refused')
  for (const cluster of clusters.reverse()) {
    if (fs.existsSync(cluster+'/postmaster.pid')) run('pg_ctl',['-D',cluster,'-w','-m','fast','stop'])
  }
  if (clusters.every(cluster=>!fs.existsSync(cluster+'/postmaster.pid'))) fs.rmSync(root,{recursive:true})
}
