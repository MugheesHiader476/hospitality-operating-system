import 'reflect-metadata'
import {z} from 'zod'
import {writeFileSync,readFileSync} from 'node:fs'
import {routes,operations,mutations,version,type Operation} from '../../packages/contracts/routes'
import {permissions} from '../../packages/permissions/policy'
import {IPC} from '../../shared/types'
import {creation} from './http'

const paths:Record<string,any>={}
const registry:Record<string,any>={}
function schema(value:z.ZodType){
  const {$schema,...result}=z.toJSONSchema(value,{target:'draft-2020-12'})
  return result
}
const problem=schema(z.strictObject({code:z.string(),status:z.number().int(),detail:z.string(),correlation:z.uuid()}))
const json=(value:unknown,example?:unknown)=>({'application/json':{schema:value,example}})
const denied={description:'400 malformed, 401 credentials or session, 403 policy, 404 absent, 409 conflict, 412 stale, 413 size, 415 media, 422 fields or payment, 429 quota, 500 internal, 503 unavailable or maintenance',
  content:{'application/problem+json':{schema:problem,example:{code:'INVALID_INPUT',status:422,detail:'Check the request fields.',correlation:'00000000-0000-4000-8000-000000000001'}}}}
const examples:Partial<Record<Operation,[unknown,unknown]>>={
  PRODUCTS_CREATE:[{productName:'Tea',categoryId:1,purchasePrice:1,sellingPrice:3,stockQuantity:5,reorderLevel:1},{success:true}],
  SALES_COMPLETE:[{cartItems:[{productId:1,quantity:1,lineDiscount:0,unitPrice:3}],paymentMethod:'Cash',paidAmount:5},
    {success:true,saleId:1,invoiceNumber:'INV-1',createdAt:'2026-12-16T00:00:00Z',subTotal:3,discountAmount:0,taxAmount:0,netTotal:3,
      paidAmount:5,changeAmount:2,paymentStatus:'Completed',amountDue:0,items:[{productId:1,productName:'Tea',quantity:1,unitPrice:3,lineTotal:3}]}]
}
for(const op of operations){
  const def=routes[op]
  const {permission,method}=def
  const local=method==='LOCAL'
  const path=def.path.replace(/:(\w+)/g,'{$1}')
  const keyed=mutations.includes(op)
  const access=local?'local maintenance':permission==='bootstrap'?'provisioning secret':
    permission==='public'?'public':permissions('Cashier').includes(permission)?'authenticated':'administrator'
  const input=schema(def.input),output=schema(def.output)
  const sensitive=op.startsWith('AUTH')||op.startsWith('USERS')?'identity and credentials':
    /BACKUP/.test(op)?'archive identifiers':/SALES|REPORT|DEBT|COMMAND/.test(op)?'customer and financial data':'store data'
  const rate='1200/min shared, 48 active'+(creation.has(op)&&op.startsWith('AUTH')?', 30/min auth':
    method==='POST'&&/exports|backup-jobs/.test(path)?', 24/min expensive':'')
  const scope=local?'isolated legacy only':permission==='public'||permission==='bootstrap'?'installation':
    op==='SCOPES'||op==='SCOPE_SWITCH'?'authenticated memberships':
    /^(TENANT|BRANCH|PROPERTY|PROPERTIES|ROLE_SAVE|ACCESS_ROLES|CATALOGUE|CATEGOR)/.test(op)?'active tenant':'active tenant and branch'
  const ownership=permission==='self'?'session owner':permission==='sales.view'?'issuing cashier or sales.all':scope
  const restaurant=op.startsWith('REST_')
  const events=restaurant&&method!=='GET'?'scoped restaurant facts and invalidations':method==='GET'?'none':/^(SALES_|STOCK_|DEBTS_|PRODUCTS_|SETTINGS_|DEVICE_ADD|DEVICE_REVOKE|MEMBERSHIP_SET|ROLE_SAVE|USERS_|AUTH_CHANGE_PASSWORD)/.test(op)?
    'scoped transactional facts on state change':'audit only'
  const transaction=op==='RECONCILE'?'lock and seal missing key':keyed?'atomic command and receipt':method==='GET'?'authorized read':
    /BACKUP/.test(op)?'serialized maintenance and records':/EXPORT/.test(op)?'audited export':'transactional identity change'
  const audit=method==='GET'?'request metadata and authorization denials':
    op==='BACKUP_VERIFY'?'verification timestamp and request metadata':'domain audit and request metadata'
  if (op in IPC) registry[op]={channel:IPC[op as keyof typeof IPC],useCase:op,method,path:path||null,permission,access,scope,ownership,events,filter:'projected response schema',
    input,output,transaction,idempotency:keyed?'UUID required':'no automatic write retry',rate:local?'IPC queue only':rate,
    errors:local?'safe IPC failure':denied.description,sensitive,audit,
    tests:['tests/boundaries.cjs',restaurant?'tests/restaurant.cjs':local?'tests/services.cjs':'tests/desktop-api.cjs',...(local?[]:['tests/network.cjs'])],
    acceptance:'Validate DTOs, enforce '+permission+', return projected result or safe rejection'}
  if(local) continue
  const security=access==='public'?[]:permission==='bootstrap'?[{provisioning:[]}]:[{session:[]}]
  const parameters:any[]=[]
  const properties={...input.properties}
  const required:string[]=[]
  for(const [name,value] of Object.entries(properties)){
    const segment=path.includes('{'+name+'}')
    if(segment || method==='GET'){
      parameters.push({in:segment?'path':'query',name,required:segment||input.required?.includes(name)||false,schema:value})
      delete properties[name]
    } else if(input.required?.includes(name)) required.push(name)
  }
  if(keyed) parameters.push({in:'header',name:'Idempotency-Key',required:true,schema:{type:'string',format:'uuid'}})
  if(op==='AUTH_LOGIN') parameters.push({in:'header',name:'X-Device',schema:{type:'string',pattern:'^[\\w.-]{1,64}$'}})
  const example=examples[op]
  if(example){def.input.parse(example[0]);def.output.parse(example[1])}
  const requestBody=['POST','PATCH','PUT'].includes(method)?{required:true,content:json({...input,properties,required},example?.[0])}:undefined
  const headers:Record<string,any>={'X-Request-ID':{schema:{type:'string',format:'uuid'}}}
  if(op==='AUTH_LOGIN'||op==='SCOPE_SWITCH') headers['X-Session-Token']={description:'Keep only in trusted client memory',schema:{type:'string'}}
  const content:Record<string,unknown>=json(output,example?.[1])
  if(op==='REPORTS_EXPORT_PDF') {
    content['application/pdf']={schema:{type:'string',format:'binary'}}
    const shape=output.properties!.data as any
    Object.assign(shape,shape.anyOf[0])
    delete shape.anyOf
  }
  ;(paths[path]??={})[method.toLowerCase()]={operationId:op,security,parameters,requestBody,
    'x-permission':permission,'x-scope':scope,'x-ownership':ownership,'x-events':events,'x-audit':audit,
    'x-transaction':transaction,'x-filter':'Server DTO allowlist and grant-dependent projections','x-rate-limit':rate,description:[access,transaction,sensitive,audit].join('. '),
    responses:{[creation.has(op)?201:200]:{description:'Success',headers,content},default:denied}}
}
for(const [route,example] of Object.entries({health:{status:'alive'},version:{version},ready:{status:'ready',version}})){
  const properties=Object.fromEntries(Object.entries(example).map(([key,value])=>[key,{const:value}]))
  paths['/v1/'+route]={get:{operationId:route,'x-scope':'public service status','x-permission':'public','x-ownership':'none','x-events':'none','x-transaction':'status read','x-audit':'request metadata','x-filter':'constant fields',security:[],responses:{200:{description:'Service state',
    content:json({type:'object',properties,required:Object.keys(properties)},example)},default:denied}}}
}
const api={openapi:'3.1.0',info:{title:'SecureStore POS local API',version,description:'Trusted clients. The local path always uses the active authenticated branch. Switch via POST /v1/sessions/current/scope and replace the old credential. Send JSON, including {} for empty POST. Cash values in PKR, at most two decimal places. Refresh via sync on reconnect.'},
  paths,components:{securitySchemes:{session:{type:'http',scheme:'bearer'},provisioning:{type:'apiKey',in:'header',name:'X-Provisioning'}}}}
for(const [name,value] of Object.entries({'openapi.json':api,'ipc-registry.json':registry})){
  const file='services/core-api/'+name
  const body=JSON.stringify(value,null,2)+'\n'
  if(process.argv.includes('--check')){
    if(readFileSync(file,'utf8')!==body) throw Error('Regenerate '+file)
  } else writeFileSync(file,body)
}
