import {recorded} from '../../packages/api-client/journal'
import {app,dialog,ipcMain,type BrowserWindow} from 'electron'
import {randomUUID} from 'node:crypto'
import {IPC,managementIPC,restaurantIPC} from '../../shared/types'
import {financial,mutations} from '../../packages/contracts/routes'
import {Problem,invalid,denied} from '../../packages/contracts/problems'
import type {Transport} from '../../packages/api-client/client'
import {isAllowedRendererUrl} from '../security/renderer'
import {saveDocument} from '../documents'

// Reject malformed structured-clone values before queuing or hashing them.
function bounded(args: unknown[]) {
  let budget = 16000
  let characters = 0
  function visit(value: unknown, depth: number): boolean {
    if (--budget < 0 || depth > 5) return false
    if (value == null || typeof value === 'boolean') return true
    if (typeof value === 'number') return Number.isFinite(value)
    if (typeof value === 'string') return value.length <= 1000 && !value.includes('\0') && (characters += value.length) <= 300000
    if (Array.isArray(value)) return value.length <= 1000 && value.every(v=>visit(v,depth+1))
    if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false
    const entries = Object.entries(value)
    return entries.length <= 64 && entries.every(([key,v]) =>
      /^[a-zA-Z][a-zA-Z0-9]{0,63}$/.test(key) && key !== 'constructor' && visit(v,depth+1))
  }
  return args.length <= 5 && visit(args,0)
}

type Channel=keyof typeof IPC
function translate(op:Channel,args:any[]):Record<string,unknown> {
  const [first,second,third]=args
  if(Object.hasOwn(managementIPC,op))return first??{}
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
async function dispatch(client:Transport,window:BrowserWindow,op:Channel,args:any[]) {
  if(client.mode!=='api' && Object.hasOwn(managementIPC,op))throw denied()
  let input=translate(op,args)
  if (op==='BACKUP_RESTORE_FROM_FILE') {
    if (client.mode!=='legacy') throw denied()
    await client.call('BACKUP_HISTORY',{})
    const selection=await dialog.showOpenDialog(window,{properties:['openFile'],filters:[{name:'Registered archive',extensions:['db']}]})
    if (selection.canceled) return {success:false,message:'Recovery cancelled.'}
    input={file:selection.filePaths[0]}
  }
  const key=financial.includes(op)?op==='SALES_VOID'?args[3]:op==='DEBTS_RECORD_PAYMENT'?args[2]:args[0]?.operationId:
    Object.hasOwn(restaurantIPC,op)&&mutations.includes(op)?args[1]:mutations.includes(op)?randomUUID():undefined
  const response=client.mode==='api' && (financial.includes(op)||(Object.hasOwn(restaurantIPC,op)&&mutations.includes(op)))?
    await recorded(app.getPath('userData'),client,op,input,key):await client.call(op,input,key)
  if ((op==='REPORTS_EXPORT_PDF'||op==='REPORTS_EXPORT_EXCEL') && 'data' in response) {
    const document=response.data
    if (!document || typeof document!=='object' || !('content' in document) || !('name' in document) ||
      !('format' in document) || typeof document.content!=='string' || typeof document.name!=='string' ||
      (document.format!=='html' && document.format!=='xls')) throw invalid()
    if (!await saveDocument(window,{name:document.name,format:document.format,content:document.content}))
      return {success:false,message:'Export cancelled.'}
    await client.call('EXPORT_SAVED',{format:op==='REPORTS_EXPORT_PDF'?'PDF':'WORKBOOK'})
    return {success:true,message:'Export saved successfully.'}
  }
  return response
}

export function registerIpcHandlers(window:BrowserWindow,client:Transport) {
  let queue:Promise<unknown>=Promise.resolve()
  let pending=0
  for (const op of Object.keys(IPC) as Channel[]) {
    ipcMain.handle(IPC[op],(event,...args)=>{
      if (event.sender!==window.webContents || !event.senderFrame || event.senderFrame!==event.sender.mainFrame ||
        !isAllowedRendererUrl(event.senderFrame.url)) return {success:false,message:'Unauthorized window.'}
      if (!bounded(args)||pending>=64) return {success:false,message:'Invalid or excessive request.'}
      pending++
      const result=queue.then(()=>dispatch(client,window,op,args)).catch(error=>
        error instanceof Problem?{success:false,message:error.message,code:error.code}:
          {success:false,message:'Operation failed. Check the original request before retrying.'})
      queue=result.finally(()=>{pending--})
      return result
    })
  }
}
