import {z} from 'zod'
import {IPC} from '../../shared/types'
import {validDate} from '../../shared/dates'

const strict=z.strictObject
const id=z.number().int().min(1).max(2147483647)
const text=(max:number)=>z.string().max(max).regex(/^[^\0]*$/)
const label=text(100).min(1)
const money=z.number().min(0).max(9999999999.99).refine(n=>Math.round(n*100)/100===n)
const rate=z.number().min(0).max(100).refine(n=>Math.round(n*100)/100===n)
const time=z.string()
const i=z.number().int()
const n=z.number()
const str=z.string()
const b=z.boolean()
const none=strict({})
const dates=strict({start:text(10).refine(validDate),end:text(10).refine(validDate)})
const byId=strict({id})
const name=text(50).min(1)
const pass=text(128).min(1)
const bootstrap=strict({username:name,fullName:label,plainPassword:pass})
const user=z.object({userId:id,username:str,fullName:str,roleId:id,roleName:z.enum(['Admin','Cashier']),
  status:str,failedLoginAttempts:i,lastLoginAt:time.nullish(),createdAt:time})
const item={productName:text(200).min(1),categoryId:id,barcode:text(100).nullish(),brand:text(100).nullish(),
  purchasePrice:money,sellingPrice:money,stockQuantity:i.min(0).max(100000000),reorderLevel:i.min(0).max(100000000)}
const product=z.object({productId:id,productName:str,categoryId:id.optional(),categoryName:str.nullish(),
  sellingPrice:n,stockQuantity:i,brand:str.nullish(),barcode:str.nullish(),isActive:b.optional(),isLowStock:b.optional(),
  reorderLevel:i.optional(),purchasePrice:n.optional(),stockCost:n.optional(),stockRetailValue:n.optional(),
  stockProfitPotential:n.optional(),version:str.optional(),createdAt:time.optional(),updatedAt:time.optional()})
const line=strict({productId:id,quantity:i.min(1).max(100000),lineDiscount:money,unitPrice:money.optional(),productName:text(200).optional()})
export const bill=strict({cartItems:z.array(line).min(1).max(1000),discountPercent:rate.optional(),discountAmount:money.optional(),
  taxPercent:rate.optional(),paymentMethod:z.literal('Cash'),paidAmount:money,customerId:id.optional(),
  customerName:text(100).optional(),customerFatherName:text(100).optional(),customerPhone:text(30).optional(),
  customerAccountNumber:text(30).optional(),customerEmail:text(100).optional(),notes:text(500).optional(),paymentReference:text(100).optional()})
const soldLine=z.object({productId:id,productName:str,quantity:i,unitPrice:n,lineDiscount:n.optional(),lineTotal:n})
const saleFields={saleId:id,invoiceNumber:str,subTotal:n,discountAmount:n,taxAmount:n,netTotal:n,paidAmount:n,changeAmount:n,paymentStatus:str}
const sale=z.object({...saleFields,saleDate:time,userId:id,cashierName:str,discountPercent:n,isVoided:b})
const envelope={success:z.literal(true),message:str.optional()}
const receipt=z.object({...envelope,...saleFields,createdAt:time,items:z.array(soldLine),customerId:id.optional(),
  customerAccountNumber:str.optional(),amountDue:n})
const profit={totalRevenue:n,totalDiscount:n,totalCost:n,grossProfit:n}
const dateRow=z.object({...profit,date:str,transactionCount:i,totalTax:n,netRevenue:n,itemsSold:i,profitMargin:n})
const range=sale.extend({customerId:id.nullable(),customerName:str.nullable(),customerPhone:str.nullable(),
  itemCount:i,itemsSold:i,itemSummary:str.nullable(),amountDue:n,paymentMethods:str,tenderedAmount:n,collectedAmount:n,totalCost:n,grossProfit:n})
const visible=['ShopName','ShopAddress','ShopPhone','ShopEmail','Currency','CurrencySymbol','TaxPercent','ReceiptHeaderMessage',
  'ReceiptFooterMessage','ReceiptShowPhone','ReceiptShowAddress','CashierMaxDiscountPercent']
export const cashierSettings=new Set(visible)
const settingKeys=[...visible,'BackupFolderPath','AutoBackupEnabled','BackupRetentionDays','MinimumDataRetentionDays',
  'LowStockThreshold','InvoicePrefix','SessionTimeoutMinutes','AdminMaxDiscountPercent']
const settings=strict(Object.fromEntries(settingKeys.map(key=>[key,text(500).optional()])))
const artifact=z.object({format:z.enum(['xls','html']),name:str,content:str.max(32000000),sales:i.optional()})
const archiveName=text(200).regex(/^[\w.-]+\.db$/)
const backup=z.object({backupPath:str,fileSizeBytes:n,checksumSha256:str.nullable()})
const reason=text(500).min(3)
const base='/v1/branches/local'
const data=<S extends z.ZodType>(schema:S)=>z.object({...envelope,data:schema})
type Method='GET'|'POST'|'DELETE'|'PATCH'|'PUT'|'LOCAL'
function route<I extends z.ZodObject,O extends z.ZodType>(method:Method,path:string,permission:string,input:I,output:O) {
  return {method,path:path.startsWith('/v1/')||method==='LOCAL'?path:base+path,permission,input,output}
}
const ok=z.object(envelope)
const archiveList=data(backup.extend({backupId:id,backupDate:time,status:str,isAutomatic:b,verifiedAt:str.nullable(),lastRestoredAt:str.nullable()}).array())
const dashboard=z.object({todayTransactions:i,todayRevenue:n,todayNetSales:n,
    todayOutstanding:n,totalProducts:i,lowStockCount:i,recentSales:z.array(z.object({invoiceNumber:str,cashierName:str,saleDate:time,netTotal:n})),
    lowStockItems:z.array(z.object({productName:str,categoryName:str.nullable(),stockQuantity:i,reorderLevel:i}))})
export const routes={
  AUTH_SETUP_STATUS:route('GET','/v1/provisioning','public',none,data(z.object({setupRequired:b}))),
  AUTH_CREATE_INITIAL_ADMIN:route('POST','/v1/provisioning','bootstrap',bootstrap,ok),
  AUTH_LOGIN:route('POST','/v1/sessions','public',strict({username:name,password:pass}),z.object({...envelope,user})),
  AUTH_LOGOUT:route('DELETE','/v1/sessions/current','self',none,ok),
  AUTH_SESSION_STATUS:route('GET','/v1/sessions/current','self',none,data(user)),
  AUTH_CHANGE_PASSWORD:route('POST','/v1/sessions/current/password','self',strict({currentPlain:pass,newPlain:pass}),ok),
  PRODUCTS_GET_ALL:route('GET','/products','products.view',none,data(product.array())),
  PRODUCTS_SEARCH:route('GET','/products/search','products.view',strict({term:text(100)}),data(product.array())),
  PRODUCTS_GET_BY_ID:route('GET','/products/:id','products.view',byId,data(product)),
  PRODUCTS_CREATE:route('POST','/products','products.create',strict(item),ok),
  PRODUCTS_UPDATE:route('PATCH','/products/:id','products.edit',strict({...item,id,expectedVersion:text(20).regex(/^\d+$/)}),ok),
  PRODUCTS_ACTIVATE:route('POST','/products/:id/activate','products.edit',byId,ok),
  PRODUCTS_DEACTIVATE:route('POST','/products/:id/deactivate','products.edit',byId,ok),
  PRODUCTS_LOW_STOCK:route('GET','/stock/low','stock.view',none,data(product.array())),
  CATEGORIES_GET_ALL:route('GET','/categories','products.view',none,data(z.array(z.object({categoryId:id,categoryName:str,description:str.nullish(),isActive:b})))),
  SALES_COMPLETE:route('POST','/sales','sales.create',bill,receipt),
  SALES_GET_TODAY:route('GET','/sales','sales.view',none,data(sale.array())),
  SALES_GET_RANGE:route('GET','/reports/sales','reports.view',dates,data(range.array())),
  SALES_GET_BY_INVOICE:route('GET','/sales/:invoice','sales.view',strict({invoice:label}),data(sale.extend({items:soldLine.array(),
    payments:z.array(z.object({amount:n,paymentDate:time,paymentMethod:str}))}))),
  SALES_VOID:route('POST','/sales/:id/void','sales.void',strict({id,reason}),ok),
  DEBTS_GET_ALL:route('GET','/accounts','accounts.view',none,data(z.array(z.object({customerId:id,customerAccountNumber:str.nullable(),
    customerName:str,customerFatherName:str.nullable(),customerPhone:str.nullable(),invoiceCount:i,totalAmount:n,paidAmount:n,amountToBePaid:n,lastSaleDate:time})))),
  DEBTS_RECORD_PAYMENT:route('POST','/accounts/:id/repayments','accounts.repay',strict({id,amount:money}),data(z.object({amountToBePaid:n}))),
  STOCK_GET_PRODUCTS:route('GET','/stock','stock.view',none,data(product.array())),
  STOCK_ADJUST:route('POST','/stock/:id/movements','stock.adjust',strict({id,quantityChange:i.min(-100000).max(100000).refine(x=>x!==0),reason}),ok),
  STOCK_HISTORY:route('GET','/stock/:id/movements','stock.view',byId,data(z.array(z.object({inventoryTransactionId:id,productId:id,transactionType:str,
    quantityChange:i,oldStock:i,newStock:i,userId:id,reason:str.nullable(),saleId:id.nullable(),createdAt:time,userName:str,productName:str})))),
  REPORTS_DASHBOARD:route('GET','/reports/dashboard','reports.view',none,data(dashboard)),
  REPORTS_DAILY:route('GET','/reports/daily','reports.view',dates,data(dateRow.array())),
  REPORTS_PRODUCTS:route('GET','/reports/products','reports.view',dates,data(z.array(z.object({...profit,productId:id,productName:str,categoryName:str.nullable(),
    totalQuantitySold:i,grossRevenue:n,profitMargin:n})))),
  REPORTS_CASHIERS:route('GET','/reports/cashiers','reports.view',dates,data(z.array(z.object({...profit,userId:id,cashierName:str,transactionCount:i,
    collectedAmount:n,outstandingAmount:n})))),
  REPORTS_EXPORT_PDF:route('POST','/exports/sales','reports.export',dates,data(z.union([artifact.extend({format:z.literal('html')}),artifact.extend({format:z.literal('pdf'),content:z.base64().max(32000000).startsWith('JVBERi')})]))),
  REPORTS_EXPORT_EXCEL:route('POST','/exports/workbook','reports.export',none,data(artifact.extend({format:z.literal('xls')}))),
  USERS_GET_ALL:route('GET','/members','users.manage',none,data(user.array())),
  USERS_CREATE:route('POST','/members','users.manage',bootstrap.extend({roleId:id}),ok),
  USERS_UPDATE:route('PATCH','/members/:id','users.manage',strict({id,fullName:label,roleId:id,status:z.enum(['Active','Inactive'])}),ok),
  USERS_UNLOCK:route('POST','/members/:id/unlock','users.manage',byId,ok),
  ROLES_GET_ALL:route('GET','/roles','users.manage',none,data(z.array(z.object({roleId:id,roleName:str})))),
  AUDIT_GET_LOGS:route('GET','/audit','audit.view',strict({limit:i.min(1).max(500).optional()}),data(z.array(z.object({auditLogId:id,
    userId:id.nullable(),action:str,entityName:str,entityId:str.nullable(),createdAt:time,userName:str.nullable()})))),
  SETTINGS_GET_ALL:route('GET','/policies/store','settings.view',none,data(settings)),
  SETTINGS_SET:route('PUT','/policies/store','settings.manage',settings,ok),
  BACKUP_CREATE:route('POST','/backup-jobs','backup.manage',none,data(backup)),
  BACKUP_HISTORY:route('GET','/backup-jobs','backup.manage',none,archiveList),
  BACKUP_VERIFY:route('POST','/backup-jobs/verify','backup.manage',strict({name:archiveName}),ok),
  BACKUP_RESTORE:route('LOCAL','','backup.restore',strict({name:archiveName}),ok),
  BACKUP_RESTORE_FROM_FILE:route('LOCAL','','backup.restore',strict({file:text(4096).min(1)}),ok),
  PRODUCT_BACKUPS_GET:route('GET','/snapshots','backup.manage',strict({id:id.optional()}),data(z.array(z.object({productBackupId:id,
    productId:id.nullable(),action:str,dataPath:str,createdAt:time})))),
  PRODUCT_BACKUP_READ:route('LOCAL','','backup.restore',strict({name:text(200).regex(/^[\w.-]+\.json$/)}),data(z.unknown())),
  RECONCILE:route('POST','/commands/:key/reconcile','self',strict({key:z.uuid()}),
    data(z.object({state:z.enum(['committed','cancelled']),invoiceNumber:str.optional()}))),
  COMMAND_STATUS:route('GET','/commands/:key','self',strict({key:z.uuid()}),data(z.object({operation:str,outcome:z.union([
    receipt.omit({success:true,message:true}),n,z.null()])}))),
  EXPORT_SAVED:route('POST','/exports/ack','reports.export',strict({format:z.enum(['PDF','WORKBOOK'])}),ok),
  SYNC:route('GET','/sync','products.view',none,data(z.object({cursor:i,products:product.array(),settings,dashboard:dashboard.optional()}))),
  DIAGNOSTICS:route('GET','/status','audit.view',none,data(z.object({pending:i,failed:i,oldestSeconds:n})))
} satisfies Record<keyof typeof IPC | 'COMMAND_STATUS'|'RECONCILE'|'EXPORT_SAVED'|'SYNC'|'DIAGNOSTICS', ReturnType<typeof route>>

export type Operation=keyof typeof routes
export type Input<K extends Operation>=z.input<typeof routes[K]['input']>
export type Output<K extends Operation>=z.output<typeof routes[K]['output']>
export const financial:readonly Operation[]=['SALES_COMPLETE','SALES_VOID','DEBTS_RECORD_PAYMENT','STOCK_ADJUST']
export const mutations:readonly Operation[]=[...financial,'PRODUCTS_CREATE','PRODUCTS_UPDATE','PRODUCTS_ACTIVATE',
  'PRODUCTS_DEACTIVATE','SETTINGS_SET','USERS_CREATE','USERS_UPDATE','USERS_UNLOCK']
export const operations=Object.keys(routes) as Operation[]
export const version='1.0.0'
