const fs=require('node:fs')
const assert=require('node:assert/strict')
const load=name=>require('../services/core-api/dist/packages/'+name)
const db=load('database/database')
const {migrateOwnership}=load('database/v4')
const mapping={name:'Synthetic legacy retail',code:'FIXTURE',branch:'MAIN',zone:Intl.DateTimeFormat().resolvedOptions().timeZone,owner:0}
async function install({restaurant=false}={}){
  require('./guard.cjs')()
  db.initDb()
  await require('../services/core-api/dist/services/core-api/main').prepare('api')
  await migrateOwnership(mapping)
  if(restaurant){await load("database/v5").migrateRestaurant();await load("database/v6").migrateTwin();await load("database/v7").migrateBookings();await load("database/v8").migrateHardening()}
  const env=process.env
  const role='runtime_'+env.POS_TEST_ID
  const grants=fs.readFileSync('services/core-api/grants.sql','utf8')+(restaurant?fs.readFileSync('services/core-api/restaurant-grants.sql','utf8'):'')
  await db.getDb().query(grants.replaceAll(':"runtime"',role).replaceAll(':"control"',env.POS_CONTROL_USER))
  await db.closeDb()
  const server={...env,POS_PREPARED:'yes',POS_PG_USER:role,POS_PG_PASSWORD:env.POS_RUNTIME_PASSWORD}
  delete server.POS_RUNTIME_PASSWORD
  assert.ok(server.POS_PG_PASSWORD && server.POS_CONTROL_PASSWORD)
  return server
}
module.exports={install,mapping}
