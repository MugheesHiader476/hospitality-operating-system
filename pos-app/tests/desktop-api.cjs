require('./guard.cjs')()
const {spawn,fork}=require('node:child_process')
const path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')
async function run(){
  const env=await require('./prepare.cjs').install()
  const backend=fork(path.resolve('services/core-api/dist/services/core-api/main.js'),[],{env,stdio:['ignore','ignore','inherit','ipc']})
  const closed=once(backend,'exit')
  try {
    const [{ready}]=await once(backend,'message',{signal:AbortSignal.timeout(20000)})
    assert.match(ready,/^http:\/\/127\.0\.0\.1:\d+$/)
    const ui=spawn('node_modules/.bin/electron',['tests/ui-smoke.cjs'],{
      env:{...process.env,POS_API_URL:ready},stdio:'inherit',timeout:process.env.POS_VISUAL==='1'?136000:110000
    })
    const [code]=await once(ui,'exit')
    assert.equal(code,0)
    console.log('PASS independent NestJS process, API-backed Electron and no desktop database settings')
  } finally {
    backend.kill('SIGTERM')
    await closed
  }
}
run().catch(e=>{console.error(e.name,e.code??'Backend desktop workflow failed');process.exitCode=1})
