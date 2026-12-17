import {restaurant} from '../restaurant/application'
import {restaurantRoutes,type RestaurantOperation} from '../contracts/restaurant'
import {promisify} from 'node:util'
import {createHash,randomUUID,scrypt} from 'node:crypto'
import {z} from 'zod'
import {authenticate,issue,revoke,sameSecret} from '../authentication/sessions'
import {authorize} from '../permissions/policy'
import {routes,cashierSettings,financial,mutations,type Operation} from '../contracts/routes'
import {Problem,expired,failed,invalid,denied} from '../contracts/problems'
import {execution,type Context} from '../database/context'
import {organization,usesControl} from './organization'
import {issueScoped,scopedAuth} from '../authentication/access'
import {get,withTx,scoped} from '../database/database'
import {authService as auth} from './authService'
import {userService as users} from './userService'
import {productService as products} from './productService'
import {settingsService as settings} from './settingsService'
import {debtService as debts} from './debtService'
import {stockService as stock} from './stockService'
import {saleService as sales} from './saleService'
import {auditService as audit} from './auditService'
import {backupService as backups} from './backupService'
import {reportService as reports,type PdfRenderer} from './reportService'

type Identity={source:Context['source'];correlation?:string;device?:string;token?:string;bootstrap?:string}
type Result={success:boolean;message?:string;data?:any;[key:string]:any}
const missing=()=>new Problem(404,'NOT_FOUND','Record not found.')
function check(result:Result) {
  if (!result.success) throw failed(result.message??'')
  return result
}
const publicFields=new Set(['productId','productName','categoryId','categoryName','brand','barcode','sellingPrice',
  'stockQuantity','isActive','isLowStock','reorderLevel'])
const filter=(row:object,allowed:Set<string>)=>Object.fromEntries(Object.entries(row).filter(([k])=>allowed.has(k)))
function catalog(result:Result,admin:boolean) {
  check(result)
  if (!result.data) throw missing()
  if (admin) return result
  const pick=(p:object)=>filter(p,publicFields)
  return {...result,data:Array.isArray(result.data)?result.data.map(pick):pick(result.data)}
}
function policies(result:Result,admin:boolean){
  check(result)
  return admin?result:{...result,data:filter(result.data,cashierSettings)}
}
export class Application {
  constructor(private readonly bootstrapSecret?:string) {}

  async context(op:Operation,identity:Identity) {
    const {source,token,device='desktop',correlation=randomUUID()}=identity
    const permission=routes[op].permission
    const local=source==='legacy'||sameSecret(identity.bootstrap,this.bootstrapSecret)
    const context:Context=permission==='public'||permission==='bootstrap'?
      {scope:'local',source,correlation,device,grants:local?['bootstrap']:[]}:
      await authenticate(token,source,correlation,op!=='AUTH_SESSION_STATUS' && op!=='SYNC')
    try {authorize(context,op)} catch (error) {
      await execution.run({...context,control:!context.branchId},()=>audit.log('ACCESS_DENIED','Operation',op,context.actor?.userId))
      throw error
    }
    return context
  }

  async execute(op:Operation,input:unknown,context:Context,key?:string,renderer?:PdfRenderer):Promise<{body:Result;token?:string}> {
    authorize(context,op)
    const parsed=routes[op].input.safeParse(input)
    if (!parsed.success || (mutations.includes(op) && !z.uuid().safeParse(key).success)) throw invalid()
    if (backups.isRestoring()) throw new Problem(503,'MAINTENANCE','Maintenance in progress.')
    if (key) key=key.toLowerCase()
    const ctx:Context={...context,control:scoped() && usesControl(op),write:op==='RECONCILE'||op.startsWith('AUTH_') && routes[op].method!=='GET',operationId:mutations.includes(op)?key:undefined}
    if (ctx.operationId && !financial.includes(op) && !Object.hasOwn(restaurantRoutes,op)) {
      const body=JSON.stringify(parsed.data)
      const digest=op==='USERS_CREATE'?
        ((await promisify(scrypt)(body,ctx.operationId,32)) as Buffer).toString('hex'):
        createHash('sha256').update(body).digest('hex')
      ctx.receipt={kind:op,digest}
    }
    return execution.run(ctx,async()=>{
      let token:string|undefined
      try {
        const result=await this.dispatch(op,parsed.data,ctx,t=>{token=t},renderer)
        const projected=routes[op].output.safeParse(check(result))
        if (!projected.success) throw new Problem(500,'RESPONSE_CONTRACT','Service response failed validation.')
        return {body:projected.data,token}
      } catch(error) {
        if (error instanceof Problem && error.code==='KEY_CONFLICT')
          await audit.log('REPLAY_DENIED','Operation',op,ctx.actor?.userId)
        throw error
      }
    })
  }

  // Only validated DTOs enter this private dispatcher. Identity is never a field of the request.
  private async dispatch(op:Operation,p:Record<string,any>,ctx:Context,setToken:(value:string)=>void,renderer?:PdfRenderer):Promise<Result>{
    if (Object.hasOwn(restaurantRoutes,op)) return restaurant(op as RestaurantOperation,p,ctx)
    const actor=ctx.actor?.userId as number
    const admin=ctx.grants.includes('sales.all')
    const costs=ctx.grants.includes('stock.view')
    const privateSettings=ctx.grants.includes('settings.manage')
    const commandAllowed=(kind:string)=>{
      const grants:Record<string,string>={sale:'sales.create',void:'sales.void',stock:'stock.adjust',repay:'accounts.repay',cancelled:'self'}
      if (Object.hasOwn(restaurantRoutes,kind)) return ctx.actor?.activeScope?.restaurant===true && ctx.grants.includes(restaurantRoutes[kind as RestaurantOperation].permission)
      return grants[kind]?ctx.grants.includes(grants[kind]):ctx.owner===true||(!ctx.branchId&&admin)
    }
    const operationId=ctx.operationId!
    switch(op) {
      case 'AUTH_SETUP_STATUS':return auth.getSetupStatus()
      case 'AUTH_CREATE_INITIAL_ADMIN':return auth.createInitialAdmin({username:p.username,fullName:p.fullName,plainPassword:p.plainPassword})
      case 'AUTH_LOGIN':{
        const result=await auth.login({username:p.username,password:p.password})
        if (!result.success || !result.user || !result.authVersion) {
          if (result.message.includes('Too many')) throw new Problem(429,'RATE_LIMIT','Login temporarily limited.')
          if (result.message.includes('internal error')) throw failed(result.message)
          throw new Problem(401,'INVALID_CREDENTIALS','Invalid username or password.')
        }
        if(scoped()){
          const bearer=await issueScoped(result.user,result.authVersion,ctx.device??'client')
          const authenticated=await scopedAuth(bearer,ctx.correlation,false)
          setToken(bearer)
          return {success:true,user:authenticated.actor,message:result.message}
        }
        setToken(await issue(result.user,result.authVersion,ctx.device??'client'))
        return {success:true,user:result.user,message:result.message}
      }
      case 'SCOPES':return {success:true,data:ctx.actor?.scopes??[]}
      case 'SCOPE_SWITCH':{
        if(!ctx.branchId||!ctx.actor?.scopes?.some(s=>s.tenantId===p.tenantId&&s.branchId===p.branchId)){
          await audit.log('ACCESS_DENIED','Branch','Scope switch refused',actor)
          throw denied()
        }
        const bearer=await issueScoped(ctx.actor!,ctx.authVersion!,ctx.device!,ctx,{tenantId:p.tenantId,branchId:p.branchId})
        const session=await scopedAuth(bearer,ctx.correlation,false)
        setToken(bearer)
        return {success:true,user:session.actor}
      }
      case 'AUTH_SESSION_STATUS':return {success:true,data:ctx.actor}
      case 'AUTH_LOGOUT':return revoke(ctx)
      case 'AUTH_CHANGE_PASSWORD':return users.changePassword(actor,p.currentPlain,p.newPlain)
      case 'PRODUCTS_GET_ALL':return catalog(await products.getAll(),costs)
      case 'PRODUCTS_SEARCH':return catalog(await products.search(p.term),costs)
      case 'PRODUCTS_GET_BY_ID':return catalog(await products.getById(p.id),costs)
      case 'PRODUCTS_CREATE':return products.create(p as Parameters<typeof products.create>[0],actor)
      case 'PRODUCTS_UPDATE':return products.update({...p,productId:p.id} as Parameters<typeof products.update>[0],actor)
      case 'PRODUCTS_ACTIVATE':return products.activate(p.id,actor)
      case 'PRODUCTS_DEACTIVATE':return products.deactivate(p.id,actor)
      case 'PRODUCTS_LOW_STOCK':return products.getLowStock()
      case 'CATEGORIES_GET_ALL':return products.getAllCategories()
      case 'SALES_COMPLETE':return sales.completeSale({...p,userId:actor,operationId} as Parameters<typeof sales.completeSale>[0])
      case 'SALES_GET_TODAY':return sales.getTodaySales(admin?undefined:actor)
      case 'SALES_GET_RANGE':return sales.getRange(p.start,p.end)
      case 'SALES_GET_BY_INVOICE':return sales.getByInvoice(p.invoice,admin?undefined:actor)
      case 'SALES_VOID':return sales.voidSale(p.id,actor,p.reason,operationId)
      case 'STOCK_GET_PRODUCTS':return products.getAllForStock()
      case 'STOCK_ADJUST':return stock.adjustStock({productId:p.id,quantityChange:p.quantityChange,reason:p.reason,userId:actor,operationId})
      case 'STOCK_HISTORY':return stock.getHistory(p.id)
      case 'DEBTS_GET_ALL':return debts.getOutstanding()
      case 'DEBTS_RECORD_PAYMENT':return debts.recordPayment(p.id,p.amount,actor,operationId)
      case 'REPORTS_DASHBOARD':return reports.getDashboard()
      case 'REPORTS_DAILY':return reports.getDailyReport(p.start,p.end)
      case 'REPORTS_PRODUCTS':return reports.getProductReport(p.start,p.end)
      case 'REPORTS_CASHIERS':return reports.getCashierReport(p.start,p.end)
      case 'REPORTS_EXPORT_PDF':
      case 'REPORTS_EXPORT_EXCEL': {
        const pdf=op==='REPORTS_EXPORT_PDF'
        await audit.log(pdf?'EXPORT_PDF_REQUESTED':'EXPORT_WORKBOOK_REQUESTED','Report','Administrator requested export',actor)
        return pdf?reports.exportSalesPdf(p.start,p.end,renderer):reports.exportDataExcel()
      }
      case 'EXPORT_SAVED':
        await audit.log('EXPORT_'+p.format+'_SAVED','Report','Desktop reported successful file save',actor)
        return {success:true}
      case 'USERS_GET_ALL':return users.getAllUsers()
      case 'USERS_CREATE':return users.create(p as Parameters<typeof users.create>[0],actor)
      case 'USERS_UPDATE':return users.update({userId:p.id,fullName:p.fullName,status:p.status,roleId:p.roleId},actor)
      case 'USERS_UNLOCK':return users.unlock(p.id,actor)
      case 'ROLES_GET_ALL':return users.getAllRoles()
      case 'AUDIT_GET_LOGS':return audit.getLogs(p.limit)
      case 'SETTINGS_GET_ALL':return policies(await settings.getAll(),privateSettings)
      case 'SETTINGS_SET':return settings.updateAll(p,actor)
      case 'BACKUP_CREATE':return backups.createBackup(actor)
      case 'BACKUP_HISTORY':return backups.getHistory()
      case 'BACKUP_VERIFY':return backups.verifyBackup(p.name)
      case 'BACKUP_RESTORE':return backups.restoreBackup(p.name,actor)
      case 'BACKUP_RESTORE_FROM_FILE':return backups.restoreFromFile(actor,p.file)
      case 'PRODUCT_BACKUPS_GET':return backups.getProductBackups(p.id)
      case 'PRODUCT_BACKUP_READ':return backups.readProductBackupFile(p.name)
      case 'RECONCILE':return withTx(async tx=>{
        // Serialize against a late commit. Reserve an absent key so a request
        // still in transit cannot subsequently charge the customer.
        const key=p.key.toLowerCase()
        await tx.get('SELECT pg_advisory_xact_lock(hashtextextended($1,1))',[ctx.branchId?ctx.branchId+':'+key:key])
        const row=await tx.get('SELECT actor,kind,outcome FROM command_receipts WHERE operation_id=$1',[key])
        if (row && (row.actor!==actor || !commandAllowed(row.kind))) throw missing()
        if (!row) {
          await tx.run(`INSERT INTO command_receipts(operation_id,actor,kind,digest,outcome)
            VALUES($1,$2,'cancelled',repeat('0',64),'null')`,[key,actor])
          await audit.log('COMMAND_CANCELLED','Command','Uncommitted operation closed',actor,key,tx)
        }
        return {success:true,data:{state:!row||row.kind==='cancelled'?'cancelled':'committed',invoiceNumber:row?.outcome?.invoiceNumber??row?.outcome?.invoice}}
      })
      case 'COMMAND_STATUS':{
        const row=await get('SELECT kind,outcome FROM command_receipts WHERE operation_id=$1 AND actor=$2',[p.key,actor])
        if (!row) throw missing()
        if(!commandAllowed(row.kind))throw denied()
        return {success:true,data:{operation:row.kind,outcome:row.outcome}}
      }
      case 'SYNC':return withTx(async tx=>{
        const state=await tx.get(ctx.branchId?"SELECT head FROM branch_streams":"SELECT head FROM pos_authority WHERE scope='local'")
        if (!state) throw expired()
        return {success:true,data:{branchId:ctx.branchId,cursor:state.head,products:catalog(await products.getAll(),costs).data,
          settings:ctx.grants.includes('settings.view')?policies(await settings.getAll(),privateSettings).data:{},
          dashboard:ctx.grants.includes('reports.view')?check(await reports.getDashboard()).data:undefined}}
      },'snapshot')
      default:return organization(op,p,ctx)
      case 'DIAGNOSTICS':return {success:true,data:await get(`SELECT count(*) AS pending,
          count(failed_at) AS failed,coalesce(extract(epoch FROM now()-min(occurred_at)),0)::float8 AS "oldestSeconds"
          FROM pos_outbox WHERE published_at IS NULL`)}
    }
  }
}
