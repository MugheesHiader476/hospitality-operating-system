import {execution} from '../database/context'
import pg from 'pg'
import {extraRelations} from '../database/v3'
import { verifyInstalledSchema } from '../database/migrations'
import { configuration, getDb, withTx } from '../database/database'
import { storageRoot } from '../infrastructure/runtime'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { promisify } from 'util'
import { execFile } from 'child_process'
import { all, get, run, type Db } from '../database/database'
import { auditService } from './auditService'
import { logger } from '../utils/logger'
import { PublicError, publicErrorMessage } from '../utils/safeErrors'
import type { ServiceResult } from '../../shared/types'

const execFileAsync = promisify(execFile)
const BACKUP_PREFIX = 'SecureStorePOS_Backup'
let operationInProgress = false
let restoring = false
let autoBackupTimer: NodeJS.Timeout | null = null

type ProductBackupResult = ServiceResult & { data?: { path: string; checksum: string } }

function timestampForFile() { return new Date().toISOString().replace(/[:.]/g, '-') }
function writeJsonAtomic(filePath: string, value: unknown) { const tmp = `${filePath}.tmp`; fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 }); fs.renameSync(tmp, filePath) }
async function getBackupDir() {
  const row = await get("SELECT settingvalue FROM settings WHERE settingkey='BackupFolderPath'")
  const name = row?.settingvalue || 'Backups'
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw new PublicError('Review backup subfolder configuration.')
  const ctx=execution.getStore()
  const dir = path.join(storageRoot(),ctx?.branchId?'tenant-'+ctx.tenantId+'-branch-'+ctx.branchId:'',name)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  if (fs.lstatSync(dir).isSymbolicLink()) throw new PublicError('Invalid backup directory.')
  fs.chmodSync(dir,0o700)
  return dir
}

function checksum(file: string) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

async function archiveHash(file: string) {
  const hash = crypto.createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

function tools(database: string, host = configuration().host, dump=false) {
  const cfg = configuration()
  if (dump && (process.env.POS_ENV==='production' || process.env.POS_ARCHIVE_USER || process.env.POS_ARCHIVE_PASSWORD)) {
    const {POS_ARCHIVE_USER:user,POS_ARCHIVE_PASSWORD:password}=process.env
    if(!user || !/^\w+$/.test(user) || user===cfg.user || user.toLowerCase()==='postgres' || !password || Buffer.byteLength(password)<16)
      throw new Error('A dedicated archive login is required')
    if(process.env.POS_ENV==='test' && user!=='archive_'+process.env.POS_TEST_ID) throw new Error('Unsafe archive configuration')
    cfg.user=user
    cfg.password=password
  }
  return {
    args:['--no-password','--host',host,'--port',String(cfg.port),'--username',cfg.user,'--dbname',database],
    options:{env:{PATH:process.env.PATH, PGPASSWORD:cfg.password, PGSSLMODE:cfg.ssl ? 'verify-full':'disable'},
      timeout:120000,maxBuffer:8*1024*1024}
  }
}

const relations = ['roles','users','categories','products','customers','sales','saleitems','payments',
  'inventorytransactions','settings','auditlogs','backuplogs','productbackups','invoice_counters','command_receipts','schema_migrations',...extraRelations]

// Compute a deterministic digest over every row of each approved table.
async function fingerprint(client: pg.ClientBase) {
  const result: Record<string,unknown> = {}
  await client.query("SET LOCAL TIME ZONE 'UTC'")
  for (const relation of relations) {
    result[relation] = (await client.query(`SELECT count(*)::text AS records,
      encode(sha256(convert_to(coalesce(string_agg(digest,'' ORDER BY digest),''),'UTF8')),'hex') AS hash
      FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') AS digest FROM public.${relation} t) q`)).rows[0]
  }
  return result
}

async function inspect(file: string) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || !stat.size || !fs.lstatSync(file+'.json').isFile()) throw new PublicError('Invalid archive or manifest.')
  const manifest = JSON.parse(fs.readFileSync(file+'.json','utf8'))
  const expected = await get("SELECT checksumsha256,manifest_sha256 FROM backuplogs WHERE backuppath=$1 AND status='Success' ORDER BY backupid DESC LIMIT 1",[file])
  if (manifest.version !== 1 || !expected || checksum(file+'.json') !== expected.manifest_sha256 || !manifest.tables || manifest.fileSizeBytes !== stat.size ||
      manifest.checksumSha256 !== expected.checksumsha256 || await archiveHash(file) !== expected.checksumsha256)
    throw new PublicError('Backup manifest or checksum mismatch.')
  await execFileAsync('pg_restore',['--list',file], tools(configuration().database).options)
  return manifest
}

async function registeredFile(name: string) {
  if (!/^[\w.-]+\.db$/.test(name)) throw new PublicError('Select a registered archive.')
  return path.join(await getBackupDir(),name)
}

// Caller holds the operation lock, including when this is the pre-recovery safety copy.
async function dump(userId?: number, automatic = false, label = BACKUP_PREFIX) {
  const file = path.join(await getBackupDir(),label+'_'+timestampForFile()+'_'+crypto.randomUUID()+'.db')
  const {args,options} = tools(configuration().database,configuration().host,true)
  const client = await getDb().connect()
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    await client.query('SET LOCAL idle_in_transaction_session_timeout = 150000')
    const snapshot = (await client.query('SELECT pg_export_snapshot() AS id')).rows[0].id
    const tables = await fingerprint(client)
    await execFileAsync('pg_dump',[...args,'--format=custom','--snapshot',snapshot,'--file',file+'.partial'],options)
    await client.query('COMMIT')
    fs.chmodSync(file+'.partial',0o600)
    await execFileAsync('pg_restore',['--list',file+'.partial'],options)
    const fileSizeBytes = fs.statSync(file+'.partial').size
    const checksumSha256 = await archiveHash(file+'.partial')
    const manifest = {version:1,createdAt:new Date().toISOString(),automatic,tables,fileSizeBytes,checksumSha256}
    writeJsonAtomic(file+'.json',manifest)
    fs.renameSync(file+'.partial',file)
    await withTx(async tx => {
      await tx.run(`INSERT INTO backuplogs(backuppath,filesizebytes,createdbyuserid,isautomatic,checksumsha256,metadatapath,manifest_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[file,fileSizeBytes,userId,automatic,checksumSha256,file+'.json',checksum(file+'.json')])
      await auditService.log('BACKUP_CREATED','Backup','Archive created and listed',userId,undefined,tx)
    })
    return {backupPath:path.basename(file),fileSizeBytes,checksumSha256}
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{})
    await run("INSERT INTO backuplogs(backuppath,status,isautomatic,errormessage) VALUES($1,'Failed',$2,'Archive creation failed')",[file,automatic]).catch(()=>{})
    throw error
  } finally { client.release() }
}

async function exclusive<T>(restore: boolean, work: () => Promise<T>) {
  if (operationInProgress) return {success:false,message:'Backup operation in progress.'}
  operationInProgress = true
  restoring = restore
  try { return await work() }
  catch (error) {
    logger.error('Archive operation failed')
    return {success:false,message:publicErrorMessage(error,'Archive operation failed. Review the archive and recovery configuration.')}
  } finally { restoring = false; operationInProgress = false }
}

async function stage(file: string, userId?: number) {
  const cfg = configuration()
  const target = process.env.POS_RECOVERY_DB
  if (!target || !/^recovery_[a-f0-9]{24}$/.test(target) || target === cfg.database ||
      (process.env.POS_ENV==='test' && target !== 'recovery_'+process.env.POS_TEST_ID))
    throw new PublicError('An explicitly provisioned empty recovery database is required.')
  const manifest = await inspect(file)
  const host = process.env.POS_ENV === 'test' ? cfg.host+'/recovery' : cfg.host
  const recovery = new pg.Client({...cfg,host,database:target,connectionTimeoutMillis:5000,statement_timeout:30000})
  recovery.on('error', () => logger.error('Recovery client disconnected'))
  await recovery.connect()
  try {
    const check = await recovery.query(`SELECT current_database() AS name, shobj_description(oid,'pg_database') AS marker
      FROM pg_database WHERE datname=current_database() AND datdba=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND NOT EXISTS
      (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace)`)
    if (check.rows[0]?.name !== target || check.rows[0].marker !== 'securestore-disposable:'+target)
      throw new PublicError('Recovery target is not marked empty.')
    const safety = await dump(userId,false,'SecureStorePOS_BeforeRestore')
    await inspect(await registeredFile(safety.backupPath))
    await inspect(file)
    const {args,options} = tools(target,host)
    await execFileAsync('pg_restore',[...args,'--single-transaction','--no-owner','--no-privileges',file],options)
    await recovery.query('BEGIN READ ONLY')
    await recovery.query('SET LOCAL search_path TO public')
    await verifyInstalledSchema({all:async (sql,params)=>(await recovery.query(sql,params)).rows})
    const actual = await fingerprint(recovery)
    const invalid = await recovery.query(`
      SELECT FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype='f' AND NOT convalidated
      UNION ALL SELECT FROM products WHERE stockquantity<0
      UNION ALL SELECT FROM sales WHERE NOT isvoided AND paymentstatus='Pending' AND paidamount-changeamount>=nettotal`)
    if (invalid.rowCount) throw new PublicError('Recovered data requires review.')
    await recovery.query('COMMIT')
    if (JSON.stringify(actual)!==JSON.stringify(manifest.tables)) throw new PublicError('Recovery reconciliation failed.')
    await auditService.log('BACKUP_STAGED','Backup','Isolated recovery reconciled. No cutover.',userId)
    return {success:true,message:'Isolated recovery reconciled. Active database unchanged.'}
  } finally { await recovery.end() }
}

async function exportBranch(userId:number){
  const ctx=execution.getStore()!
  const file=path.join(await getBackupDir(),'BranchExport_'+crypto.randomUUID()+'.db')
  const tables=await withTx(async tx=>{
    const records:Record<string,unknown>={}
    for(const table of ['products','categories','sales','saleitems','customers','payments','inventorytransactions','settings'])
      records[table]=await tx.all(`SELECT * FROM ${table}`)
    return records
  },'snapshot')
  writeJsonAtomic(file,{format:'branch-export-v1',tenantId:ctx.tenantId,branchId:ctx.branchId,tables})
  const checksumSha256=await archiveHash(file),fileSizeBytes=fs.statSync(file).size
  await withTx(async tx=>{
    await tx.run(`INSERT INTO backuplogs(backuppath,filesizebytes,createdbyuserid,checksumsha256,branch_export)
      VALUES($1,$2,$3,$4,true)`,[file,fileSizeBytes,userId,checksumSha256])
    await auditService.log('BRANCH_EXPORTED','Backup','Private branch export created',userId,undefined,tx)
  })
  return {backupPath:path.basename(file),fileSizeBytes,checksumSha256}
}
export const backupService = {
  isRestoring: () => restoring,
  isBusy: () => operationInProgress,
  createBackup: (userId?: number, automatic=false) => exclusive(false,async () => ({
    success:true, data:execution.getStore()?.branchId?await exportBranch(userId!):await dump(userId,automatic), message:execution.getStore()?.branchId?'Branch JSON export saved. Infrastructure restore requires maintenance.':'Archive created, listed and SHA-256 recorded.'
  })),
  verifyBackup: (name: string) => exclusive(false,async () => {
    const file = await registeredFile(name)
    if(execution.getStore()?.branchId){
      const row=await get('SELECT checksumsha256 FROM backuplogs WHERE branch_export AND backuppath=$1',[file])
      if(!row||!fs.lstatSync(file).isFile()||await archiveHash(file)!==row.checksumsha256)throw new PublicError('Invalid branch export.')
    }else await inspect(file)
    await run('UPDATE backuplogs SET verifiedat=$1 WHERE backuppath=$2',[new Date().toISOString(),file])
    return {success:true,message:execution.getStore()?.branchId?'Branch export checksum verified.':'Archive listing and SHA-256 verified. Restore not tested.'}
  }),
  restoreBackup: (name: string,userId?: number) => exclusive(true,async () => stage(await registeredFile(name),userId)),
  restoreFromFile: (userId: number, file: string) => exclusive(true,async () => {
    if (file !== await registeredFile(path.basename(file))) throw new PublicError('Unregistered location.')
    return stage(file,userId)
  }),
  checkAutomaticBackup: async () => {
      const due = await get(`SELECT 1 FROM settings WHERE settingkey='AutoBackupEnabled' AND settingvalue='true'
        AND NOT EXISTS (SELECT FROM backuplogs WHERE isautomatic AND status='Success' AND backupdate>now()-interval '1 day')`)
      if (due) await backupService.createBackup(undefined,true)
  },
  startAutoBackupScheduler: () => {
    if (autoBackupTimer) clearInterval(autoBackupTimer)
    autoBackupTimer = setInterval(()=>backupService.checkAutomaticBackup().catch(()=>logger.error('Backup schedule failed')),3600000)
  },
  stopAutoBackupScheduler: () => { if (autoBackupTimer) clearInterval(autoBackupTimer); autoBackupTimer = null },
  getHistory: async () => {
    const rows = await all(`SELECT backupid AS "backupId", backuppath AS "backupPath", filesizebytes AS "fileSizeBytes",
      backupdate AS "backupDate", status, isautomatic AS "isAutomatic", checksumsha256 AS "checksumSha256",
      verifiedat AS "verifiedAt", lastrestoredat AS "lastRestoredAt" FROM backuplogs ${execution.getStore()?.branchId?'WHERE branch_export':''} ORDER BY backupid DESC LIMIT 50`)
    return {success:true,message:'',data:rows.map(row=>({...row,backupPath:path.basename(row.backupPath)}))}
  },
  getProductBackups: async (productId?:number) => {
    const rows = await all(`SELECT productbackupid AS "productBackupId", productid AS "productId", action,
      datapath AS "dataPath", createdat AS "createdAt" FROM productbackups WHERE ($1::int IS NULL OR productid=$1)
      ORDER BY productbackupid DESC LIMIT 200`,[productId])
    return {success:true,message:'',data:rows.map(row=>({...row,dataPath:path.basename(row.dataPath)}))}
  },
  readProductBackupFile: async (name: string) => {
    try {
      if (!/^[\w.-]+\.json$/.test(name)) throw new PublicError('Choose a registered product backup.')
      const dir = path.join(await getBackupDir(),'product-backups')
      const resolved = path.join(dir,name)
      const row = await get('SELECT checksumsha256, snapshot_json FROM productbackups WHERE datapath=$1',[resolved])
      if (!row || (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink()))
        throw new PublicError('Unregistered product snapshot.')
      let content = row.snapshot_json
      if (fs.existsSync(resolved)) {
        if (!fs.lstatSync(resolved).isFile()) throw new PublicError('Invalid snapshot file.')
        content = fs.readFileSync(resolved,'utf8')
      }
      if (!content || crypto.createHash('sha256').update(content).digest('hex') !== row.checksumsha256)
        throw new PublicError('Product snapshot checksum failed.')
      return {success:true,data:JSON.parse(content),message:''}
    } catch (error) {
      return {success:false,message:publicErrorMessage(error)}
    }
  },
  insertProductBackup: async (product: Record<string, unknown>, action: string, userId?: number,
    metadata?: Record<string, unknown>, client?: Db): Promise<ProductBackupResult> => {
    try {
      const dir = path.join(await getBackupDir(),'product-backups')
      fs.mkdirSync(dir,{recursive:true,mode:0o700})
      if (fs.lstatSync(dir).isSymbolicLink()) throw new PublicError('Invalid snapshot folder.')
      const name = ['ProductBackup',action,timestampForFile(),crypto.randomUUID()].join('_')+'.json'
      const fullPath = path.join(dir,name)
      writeJsonAtomic(fullPath,{action,product,metadata:metadata ?? null,createdAt:new Date().toISOString()})
      const content = fs.readFileSync(fullPath,'utf8')
      const digest = crypto.createHash('sha256').update(content).digest('hex')
      const execute = client ? client.run : run
      await execute(`INSERT INTO productbackups(productid,action,datapath,checksumsha256,createdbyuserid,snapshot_json)
        VALUES($1,$2,$3,$4,$5,$6)`,[product.productId,action,fullPath,digest,userId,content])
      if (userId) await auditService.log('PRODUCT_BACKED_UP','ProductBackup','Product snapshot created',userId,undefined,client)
      return {success:true,message:'Product backup created',data:{path:name,checksum:digest}}
    } catch (error) {
      return {success:false,message:publicErrorMessage(error,'Product backup failed')}
    }
  }
}
