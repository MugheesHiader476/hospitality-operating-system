import {Application} from '../../packages/pos-core/application'
import type {Transport} from '../../packages/api-client/client'
import type {Input,Output,Operation} from '../../packages/contracts/routes'
import {initDb,closeDb} from '../../packages/database/database'
import {claimAuthority,runMigrations} from '../../packages/database/migrations'
import {seedDatabase} from '../../packages/database/seeder'
import {backupService} from '../../packages/pos-core/backupService'
import {configureRuntime} from '../../packages/infrastructure/runtime'
import {logger} from '../utils/logger'

export class LegacyClient implements Transport {
  readonly mode='legacy'
  private readonly core=new Application()
  private token?:string
  async call<K extends Operation>(op:K,input:Input<K>,key?:string):Promise<Output<K>> {
    const ctx=await this.core.context(op,{source:'legacy',token:this.token})
    const {body,token}=await this.core.execute(op,input,ctx,key)
    if (token) this.token=token
    if (op==='AUTH_LOGOUT'||op==='AUTH_CHANGE_PASSWORD'||op.startsWith('BACKUP_RESTORE')) this.token=undefined
    return body as Output<K>
  }
  async close(){
    backupService.stopAutoBackupScheduler()
    while (backupService.isBusy()) await new Promise(r=>setTimeout(r,100))
    if(this.token) await this.call('AUTH_LOGOUT',{}).catch(()=>{})
    await closeDb()
  }
}
export async function legacy(directory:string) {
  if (process.env.POS_MODE!=='legacy'||process.env.POS_ENV==='production')
    throw new Error('Legacy mode is for isolated compatibility verification only')
  configureRuntime(directory,logger)
  initDb()
  await runMigrations()
  await claimAuthority('legacy')
  await seedDatabase()
  backupService.startAutoBackupScheduler()
  return new LegacyClient()
}
