import {IPC,managementIPC,restaurantIPC} from '../../shared/types'
import {financial,mutations} from './routes'
import {invalid} from './problems'

export type Channel=keyof typeof IPC
export function translate(op:Channel,args:any[]):Record<string,unknown> {
  const [first,second,third]=args
  if(Object.prototype.hasOwnProperty.call(managementIPC,op))return first??{}
  switch(op){
    case 'SCOPE_SWITCH':case 'AUTH_CREATE_INITIAL_ADMIN':case 'AUTH_LOGIN':case 'SETTINGS_SET':case 'USERS_CREATE':return first
    case 'AUTH_CHANGE_PASSWORD':return {currentPlain:second,newPlain:third}
    case 'PRODUCTS_SEARCH':return {term:first}
    case 'PRODUCTS_GET_BY_ID':case 'PRODUCTS_ACTIVATE':case 'PRODUCTS_DEACTIVATE':
    case 'STOCK_HISTORY':case 'USERS_UNLOCK':case 'PRODUCT_BACKUPS_GET':return {id:first}
    case 'PRODUCTS_CREATE':case 'PRODUCTS_UPDATE':{
      const {isActive,productId,...product}=first
      return op==='PRODUCTS_CREATE'?product:{...product,id:productId}
    }
    case 'USERS_UPDATE':{
      const {userId,...account}=first
      return {...account,id:userId}
    }
    case 'SALES_COMPLETE':{
      const {userId,operationId,cartItems,...sale}=first
      if (!Array.isArray(cartItems)) throw invalid()
      return {...sale,cartItems:cartItems.map(({availableStock,lineTotal,...line})=>line)}
    }
    case 'STOCK_ADJUST':{
      const {userId,operationId,productId,...adjustment}=first
      return {...adjustment,id:productId}
    }
    case 'SALES_GET_BY_INVOICE':return {invoice:first}
    case 'SALES_GET_RANGE':case 'REPORTS_DAILY':case 'REPORTS_PRODUCTS':case 'REPORTS_CASHIERS':
    case 'REPORTS_EXPORT_PDF':return {start:first,end:second}
    case 'SALES_VOID':return {id:first,reason:third}
    case 'DEBTS_RECORD_PAYMENT':return {id:first,amount:second}
    case 'AUDIT_GET_LOGS':return {limit:first}
    case 'BACKUP_RESTORE':case 'BACKUP_VERIFY':case 'PRODUCT_BACKUP_READ':return {name:first}
    default:return {}
  }
}
export function operationKey(op: Channel, args: any[], uuid: () => string) {
  return financial.includes(op) ? op==='SALES_VOID' ? args[3] : op==='DEBTS_RECORD_PAYMENT' ? args[2] : args[0]?.operationId :
    Object.prototype.hasOwnProperty.call(restaurantIPC,op)&&mutations.includes(op) ? args[1] : mutations.includes(op) ? uuid() : undefined
}
