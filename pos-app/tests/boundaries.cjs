const assert=require('node:assert/strict')
const fs=require('node:fs')
const read=file=>fs.readFileSync(file,'utf8')
const build='../services/core-api/dist/'
const {bookingTime,localDate}=require(build+'shared/dates')
assert.deepEqual(bookingTime('2026-10-25','01:30','2026-10-25T00:30:00Z'),{start:'2026-10-25T01:30',offset:'+01:00'})
assert.deepEqual(bookingTime('2026-10-25','01:30','2026-10-25T01:30:00Z'),{start:'2026-10-25T01:30',offset:'+00:00'})
assert.equal(localDate(new Date('2026-12-19T20:00:00Z'),'Asia/Karachi'),'2026-12-20')
const {routes,operations,mutations}=require(build+'packages/contracts/routes')
const {IPC,restaurantIPC}=require(build+'shared/types')
const {config}=require(build+'services/core-api/main')
const {permissions,authorize}=require(build+'packages/permissions/policy')
const {ApiClient,shouldRefresh}=require(build+'packages/api-client/client')
const openapi=require('../services/core-api/openapi.json')
const registry=require('../services/core-api/ipc-registry.json')
function checkTree(base,deny) {
  for(const item of fs.readdirSync(base,{recursive:true})){
    if(!/\.tsx?$/.test(item))continue
    assert.doesNotMatch(read(base+'/'+item),deny,base+'/'+item)
  }
}
checkTree('packages',/from ['"](?:electron|react|@nestjs|.*\/(?:electron|src|services)\/)|\b(?:BrowserWindow|ipcMain|ipcRenderer|window\.api)\b/)
checkTree('src',/from ['"](?:pg|electron|.*\/packages\/)|POS_PG_|X-Session-Token|Idempotency-Key|POS_BOOTSTRAP_SECRET/)
checkTree('packages/api-client',/from ['"](?:pg|.*\/(?:database|pos-core)\/)/)
for(const file of ['electron/preload.ts','electron/ipc/handlers.ts','electron/main.ts'])
  assert.doesNotMatch(read(file),/from ['"](?:pg|.*\/(?:database|pos-core)\/)|\b(?:SELECT|INSERT|UPDATE)\b/)
assert.match(read('electron/main.ts'),/sandbox: true/)
assert.doesNotMatch(read('electron/preload.ts'),/process\.env|exposeInMainWorld\(.*ipcRenderer/)
assert.equal(Object.keys(IPC).length,69+Object.keys(restaurantIPC).length)
assert.deepEqual(Object.keys(registry).sort(),Object.keys(IPC).sort())
const ids=Object.values(openapi.paths).flatMap(path=>Object.values(path).map(op=>op.operationId))
assert.equal(new Set(ids).size,ids.length)
for(const name of operations){
  const {method,permission,path,input}=routes[name]
  assert.ok(!input.safeParse({actor:1}).success)
  if(method==='LOCAL') {
    assert.ok(!ids.includes(name))
    assert.throws(()=>authorize({scope:'local',source:'api',grants:permissions('Admin')},name),{status:403})
    continue
  }
  const doc=openapi.paths[path.replace(/:(\w+)/g,'{$1}')][method.toLowerCase()]
  assert.equal(doc.operationId,name)
  assert.equal(doc['x-permission'],permission)
  assert.equal(doc.security.length,permission==='public'?0:1)
  assert.equal(doc.parameters.some(p=>p.name==='Idempotency-Key'),mutations.includes(name))
  if(!['public','bootstrap'].includes(permission)){
    // The customer booking channel is deliberately not an administrator capability (ADR-036).
    assert.ok(permission==='booking.channel'?!permissions('Admin').includes(permission):permissions('Admin').includes(permission),permission)
    assert.throws(()=>authorize({scope:'local',source:'api',grants:[]},name),{status:401})
  }
}
const scope={tenantId:1,branchId:2}
const event={...scope,type:'invalidate',sequence:6}
assert.ok(shouldRefresh(event,scope,5))
assert.ok(shouldRefresh({...scope,type:'ready'},scope,6))
for(const cursor of [6,9])assert.ok(!shouldRefresh(event,scope,cursor))
for(const wrong of [{tenantId:2},{branchId:1},{sequence:6.1}])assert.ok(!shouldRefresh({...event,...wrong},scope,5))
const example={POS_ENV:'development',POS_MODE:'api',POS_DATA_DIR:'/tmp/isolated'}
for (const change of [{POS_ENV:'production'},{POS_MODE:'legacy'},{POS_API_PORT:'-1'},{POS_BOOTSTRAP_SECRET:'short'},{POS_DATA_DIR:'relative'}])
  assert.throws(()=>config({...example,...change}))
assert.throws(()=>new ApiClient('http://example.invalid:3000'))
assert.throws(()=>new ApiClient('http://127.0.0.1:3000/private'))
console.log('PASS Electron, renderer, client and core dependency boundaries, configuration, 47 earlier and 22 workspace IPC mappings, '+Object.keys(restaurantIPC).length+' restaurant mappings and '+ids.length+' REST operations')
