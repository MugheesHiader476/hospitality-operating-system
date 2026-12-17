import 'reflect-metadata'
import {NestFactory} from '@nestjs/core'
import type {NestExpressApplication} from '@nestjs/platform-express'
import {readFileSync,mkdirSync} from 'node:fs'
import path from 'node:path'
import {control,closeDb,getDb,initDb,withTx} from '../../packages/database/database'
import {verifyRestaurantSchema} from '../../packages/database/v5'
import {claimAuthority,runMigrations} from '../../packages/database/migrations'
import {seedDatabase} from '../../packages/database/seeder'
import {configureRuntime} from '../../packages/infrastructure/runtime'
import {backupService} from '../../packages/pos-core/backupService'
import {ApiModule,Errors,protections} from './http'
import {realtime} from './events'

export function config(env=process.env) {
  const port=Number(env.POS_API_PORT??3210)
  const dir=env.POS_DATA_DIR
  if (!['development','test','production'].includes(env.POS_ENV??'') || !Number.isInteger(port)||port>65535||port<(env.POS_ENV==='test'?0:1024) ||
      !dir || !path.isAbsolute(dir) || env.POS_MODE!=='api' ||
      (env.POS_BOOTSTRAP_SECRET!==undefined && !/^[A-Za-z0-9_-]{32,128}$/.test(env.POS_BOOTSTRAP_SECRET)))
    throw new Error('Invalid API configuration')
  if (env.POS_ENV==='production' && !(env.POS_TLS_KEY && env.POS_TLS_CERT))
    throw new Error('Production requires TLS')
  return {port,dir,httpsOptions:env.POS_ENV==='production'?{key:readFileSync(env.POS_TLS_KEY!),cert:readFileSync(env.POS_TLS_CERT!)}:undefined}
}
export async function prepare(mode:'api'|'legacy'){
  await runMigrations()
  await claimAuthority(mode)
  await seedDatabase()
}
export async function start(options:{worker?:boolean;quiet?:boolean}={}) {
  const {port,dir,httpsOptions}=config()
  process.umask(0o077)
  mkdirSync(dir,{recursive:true,mode:0o700})
  const log=(label:string)=>{
    if (!options.quiet) console.log(label.startsWith('{"type":"http"')?label:JSON.stringify({type:'system',label}))
  }
  configureRuntime(dir,{info:log,warn:log,error:log})
  initDb()
  let app:NestExpressApplication|undefined
  let stopSockets:(()=>Promise<void>)|undefined
  try {
    if(process.env.POS_PREPARED!=='yes') throw Error('Prepare scoped database separately')
    {
      await withTx(verifyRestaurantSchema)
      const unsafe=await getDb().query(`SELECT 1 FROM pg_roles r WHERE rolname=current_user AND
        (rolsuper OR rolbypassrls OR rolcreaterole OR pg_has_role(current_user,(SELECT relowner FROM pg_class WHERE oid='products'::regclass),'MEMBER')
        OR has_table_privilege('identity_audit','INSERT') OR has_schema_privilege('public','CREATE'))`)
      if(unsafe.rowCount)throw Error('Unsafe runtime role')
      const overprivileged=await control(()=>getDb().query(`SELECT 1 FROM pg_roles WHERE rolname=current_user AND
        (rolsuper OR rolbypassrls OR rolcreaterole OR has_schema_privilege('public','CREATE')
         OR has_table_privilege('sales','SELECT') OR has_table_privilege('payments','INSERT')
         OR NOT has_table_privilege('identity_audit','INSERT'))`))
      if(overprivileged.rowCount)throw Error('Unsafe identity service role')
      await claimAuthority('api')
    }
    app=await NestFactory.create<NestExpressApplication>(ApiModule,{logger:false,abortOnError:false,bodyParser:false,httpsOptions})
    app.disable('x-powered-by')
    app.enable('case sensitive routing')
    app.use(protections())
    app.useBodyParser('json',{limit:'256kb',strict:true,inflate:false})
    app.useGlobalFilters(new Errors())
    await app.init()
    const server=app.getHttpServer()
    server.requestTimeout=15000
    server.headersTimeout=10000
    server.maxConnections=128
    stopSockets=realtime(server,options.worker)
    await app.listen(port,'127.0.0.1')
    const address=server.address()
    if (!address || typeof address==='string') throw new Error('Port unavailable')
    const base=(httpsOptions?'https':'http')+'://127.0.0.1:'+address.port
    // Infrastructure snapshots are managed by the maintenance operator.
    return {base,pool:getDb(),async close(){
      backupService.stopAutoBackupScheduler()
      await stopSockets?.()
      await app!.close()
      while (backupService.isBusy()) await new Promise(r=>setTimeout(r,50))
      await closeDb()
    }}
  } catch(error) {
    await stopSockets?.()
    await app?.close().catch(()=>{})
    await closeDb()
    throw error
  }
}
if (require.main===module) {
  start().then(server=>{
    let closing=false
    const stop=async()=>{if(!closing){closing=true;await server.close()}}
    process.once('SIGINT',stop)
    process.once('SIGTERM',stop)
    console.log(JSON.stringify({type:'ready',address:server.base}))
    process.send?.({ready:server.base})
  }).catch(()=>{console.error('API startup refused. Check configuration, migration history and writer ownership.');process.exitCode=1})
}
