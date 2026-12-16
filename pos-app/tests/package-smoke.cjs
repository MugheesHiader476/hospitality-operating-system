require('./guard.cjs')()
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const {Client} = require('pg')
const {POS_PG_HOST:host,POS_PG_PORT:port,POS_PG_DB:database,POS_PG_USER:user,POS_PG_PASSWORD:password}=process.env
async function launch(file,base) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'securestore-package-'))
  const env = { ...process.env, POS_DATA_DIR: temp, NODE_ENV: 'production' }
  for (const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','POS_INITIAL_ADMIN_PASSWORD','POS_INITIAL_CASHIER_PASSWORD']) delete env[key]
  if (base) {
    for(const k of Object.keys(env)) if(k.startsWith('POS_CONTROL_')||k==='POS_RUNTIME_PASSWORD'||k.startsWith('POS_PG_')||k==='POS_RECOVERY_DB') delete env[k]
    Object.assign(env,{POS_MODE:'api',POS_API_URL:base})
  }
  const child = spawn(path.resolve(file), [], {env,detached:true,stdio:'ignore'})
  const log = path.join(temp,'Logs','pos-combined.log')
  let ready=false
  const stop=()=>{
    if (child.pid && child.exitCode===null && !child.signalCode) {
      try {process.kill(-child.pid,'SIGTERM')} catch(e) {if(e.code!=='ESRCH') throw e}
    }
  }
  const poll = setInterval(()=>{
    if (fs.existsSync(log) && fs.readFileSync(log,'utf8').includes('Main window is ready and shown.')) {
      ready=true
      stop()
    }
  },250)
  const deadline=setTimeout(stop,20000)
  try {
    await new Promise((resolve,reject)=>child.once('error',reject).once('close',resolve))
    assert.ok(ready,'No window signal for '+file)
    const client=new Client({host,port,database,user,password,connectionTimeoutMillis:3000})
    await client.connect()
    try {
      const result=await client.query('SELECT (SELECT count(*) FROM roles) AS roles,(SELECT count(*) FROM schema_migrations) AS migrations')
      assert.deepEqual(result.rows[0],{roles:'2',migrations:base?'4':'3'})
    } finally {await client.end()}
    console.log('PASS window-ready with isolated schema and roles (startup only)',file,env.POS_MODE)
  } finally {clearInterval(poll);clearTimeout(deadline)}
}
async function smoke(){
  if(process.env.POS_MODE==='api'){
    Object.assign(process.env,await require('./prepare.cjs').install())
    const api=await require('../services/core-api/dist/services/core-api/main').start({quiet:true})
    try{await launch('release/linux-unpacked/securestore-pos',api.base)}
    finally{await api.close()}
    return
  }
  for(const file of ['release/linux-unpacked/securestore-pos','../run-linux.sh','../Start SecureStore POS']) await launch(file)
}
smoke().catch(e=>{console.error(e.code||e.name,e.message.split('\n')[0]);process.exitCode=1})
