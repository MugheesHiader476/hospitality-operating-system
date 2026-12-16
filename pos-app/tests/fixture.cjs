require('./guard.cjs')()
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const Module = require('node:module')
const original = Module._load
const routes = new Map()
const frame = {url:'file:///renderer/index.html'}
const window = {webContents:{mainFrame:frame}}
Module._load = function(name,...args) {
  if (name==='electron') return {
    app:{isPackaged:true,getPath:()=>process.env.POS_DATA_DIR},
    ipcMain:{handle:(channel,fn)=>routes.set(channel,fn)}
  }
  return original.call(this,name,...args)
}
const load = name => require('../.test-build/electron/'+name)
const pkg=name=>load('../packages/'+name)
const db = pkg('database/database')
load('utils/logger').logger.silent = true
const migrate = pkg('database/migrations').runMigrations
const seed = pkg('database/seeder').seedDatabase
const services = {}
for (const name of ['user','auth','stock','sale','debt','settings','backup','report','audit','product'])
  services[name]=pkg('pos-core/'+name+'Service')[name+'Service']
const session=load('security/session')
const {IPC}=require('../.test-build/shared/types')
const security=load('security/renderer')
frame.url=require('node:url').pathToFileURL(require('node:path').resolve('.test-build/electron/renderer/index.html')).href
assert.ok(security.isAllowedRendererUrl(frame.url))
load('ipc/handlers').registerIpcHandlers(window,new session.LegacyClient())
const invoke=(key,...args)=>routes.get(IPC[key])({sender:window.webContents,senderFrame:frame},...args)
const ok = r => {assert.equal(r.success,true,r.message);return r.data}
const fail = r => assert.equal(r.success,false)
const run = async fn => {
  db.initDb()
  try {await fn()} catch(e) {
    console.error(e.code || e.name,e.message.split('\n')[0],e.stack.split('\n').filter(s=>s.includes('tests/')).join('\n'))
    process.exitCode=1
  } finally {await db.closeDb()}
}
module.exports={...services,db,assert,id:randomUUID,migrate,seed,session,invoke,ok,fail,run,routes,IPC,window,load}
