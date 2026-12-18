import {CanActivate,Catch,Controller,ExecutionContext,Inject,Injectable,Module,RequestMethod,RequestMapping,
  Req,Res,UseGuards,type ExceptionFilter,type ArgumentsHost} from '@nestjs/common'
import type {Request,Response,NextFunction} from 'express'
import {renderPdf} from './pdf'
import {createHash,randomUUID} from 'node:crypto'
import {Application} from '../../packages/pos-core/application'
import {routes,operations,version,type Operation} from '../../packages/contracts/routes'
import {Problem,invalid,denied,unavailable} from '../../packages/contracts/problems'
import {classify} from './errors'
import type {Context} from '../../packages/database/context'
import {get} from '../../packages/database/database'
import {logger} from '../../packages/infrastructure/runtime'

interface Call extends Request {context:Context;correlation:string}
const actions=new Map<Function,Operation>()
function problem(res:Response,e:Problem){
  if (res.headersSent) return
  if (e.status===429) res.set('Retry-After','60')
  res.status(e.status).type('application/problem+json').json({code:e.code,status:e.status,detail:e.message,correlation:res.getHeader('X-Request-ID')})
}
@Catch()
export class Errors implements ExceptionFilter {
  catch(error:any,host:ArgumentsHost) {
    const response=host.switchToHttp().getResponse<Response>()
    const {problem:value,retryable,log}=classify(error)
    // Protected diagnostics: SQLSTATE, constraint and table only, keyed by correlation. Never messages, SQL or key values.
    if (log) logger[value.status>=500?'error':'warn'](JSON.stringify({type:'error',correlation:response.getHeader('X-Request-ID'),
      status:value.status,code:value.code,retryable,...log}))
    if (retryable&&value.status===503&&!response.headersSent) response.set('Retry-After',value.code==='CONCURRENT_UPDATE'?'1':'5')
    problem(response,value)
  }
}
export function protections(){
  // Expensive work (backups, exports) is budgeted per credential (24/min), so one operator's exports and denied
  // probes no longer spend every other operator's budget. Before this, one shared 24/min budget, charged before
  // authentication, could make a report export fail with 429 depending on window alignment: a plausible contributor
  // to the unconfirmed intermittent PDF failure (P3-D2/P4-02). Requests with many distinct or fake credentials can
  // still reach the 96/min global ceiling; the API is loopback-only, so that stays a local denial-of-service limit.
  let windowStart=Date.now(),count=0,auth=0,expensive=0,active=0
  const perCredential=new Map<string,number>()
  const charge=(authorization:string|undefined)=>{
    const key=authorization?createHash('sha256').update(authorization).digest('base64url'):'anonymous'
    if (!perCredential.has(key) && perCredential.size>=4096) return Infinity
    const used=(perCredential.get(key)??0)+1
    perCredential.set(key,used)
    return used
  }
  return (req:Request,res:Response,next:NextFunction)=>{
    const correlation=randomUUID()
    ;(req as Call).correlation=correlation
    res.set({'X-Request-ID':correlation,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'",'Referrer-Policy':'no-referrer'})
    const start=performance.now()
    res.on('finish',()=>logger.info(JSON.stringify({type:'http',correlation,status:res.statusCode,elapsedMs:Math.round(performance.now()-start)})))
    if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host??'') || req.headers.origin || req.headers.cookie || req.method==='OPTIONS')
      return problem(res,denied())
    if (Date.now()-windowStart>=60000) {count=0;auth=0;expensive=0;perCredential.clear();windowStart=Date.now()}
    const location=req.path.toLowerCase().replace(/\/+$/,'')
    if (active>=48 || ++count>1200 ||
        (req.method==='POST' && ['/v1/sessions','/v1/provisioning','/v1/tenants'].includes(location) && ++auth>30) ||
        (req.method==='POST' && /\/(backup-jobs|exports)/.test(location) && (++expensive>96 || charge(req.headers.authorization)>24)))
      return problem(res,new Problem(429,'RATE_LIMIT','Too many requests.'))
    if (['POST','PUT','PATCH'].includes(req.method)&& !req.is('application/json'))
      return problem(res,new Problem(415,'CONTENT_TYPE','JSON required.'))
    if (req.originalUrl.length>4096) return problem(res,invalid())
    active++
    res.once('close',()=>active--)
    next()
  }
}

@Injectable()
class SessionGuard implements CanActivate {
  constructor(@Inject(Application) private readonly core:Application) {}
  async canActivate(execution:ExecutionContext){
    const op=actions.get(execution.getHandler())!
    const req=execution.switchToHttp().getRequest<Call>()
    if(req.get('X-Tenant-Id')!==undefined||req.get('X-Branch-Id')!==undefined) throw denied()
    const device=req.get('X-Device')??'local'
    if (!/^[\w.-]{1,64}$/.test(device)) throw invalid()
    const token=/^Bearer ([\w-]{43})$/.exec(req.get('authorization')??'')?.[1]
    req.context=await this.core.context(op,{source:'api',token,device,bootstrap:req.get('X-Provisioning'),correlation:req.correlation})
    return true
  }
}

@Controller()
@UseGuards(SessionGuard)
class Endpoints {
  constructor(@Inject(Application) readonly core:Application){}
}

function argumentsFor(req:Call){
  const read=req.method==='GET'
  if (!read&&Object.keys(req.query).length || read&&req.body!==undefined) throw invalid()
  const body=read?req.query:req.body??{}
  if (Array.isArray(body)||!body||typeof body!=='object') throw invalid()
  const params:Record<string,unknown>={...body}
  for (const [key,value] of Object.entries(req.params)) {
    if (Object.hasOwn(params,key)) throw invalid()
    params[key]=value
  }
  for (const key of ['id','limit']) {
    if ((Object.hasOwn(req.params,key)||read)&&key in params) {
      const value=params[key]
      if(typeof value!=='string'|| !/^[1-9]\d{0,9}$/.test(value)) throw invalid()
      params[key]=Number(value)
    }
  }
  return params
}
for (const op of operations) {
  const {method,path}=routes[op]
  if (method==='LOCAL') continue
  const handler=async function(this:Endpoints,req:Call,res:Response){
    const pdf=op==='REPORTS_EXPORT_PDF' && req.get('Accept')==='application/pdf'
    const {body,token}=await this.core.execute(op,argumentsFor(req),req.context,req.get('Idempotency-Key'),pdf?renderPdf:undefined)
    if (pdf) {
      res.set('Content-Disposition','attachment; filename="sales.pdf"')
      res.type('application/pdf').send(Buffer.from(body.data.content,'base64'))
      return
    }
    if (token) res.set('X-Session-Token',token)
    res.status(creation.has(op)?201:200).json(body)
  }
  actions.set(handler,op)
  Object.defineProperty(Endpoints.prototype,op,{value:handler,configurable:true})
  Req()(Endpoints.prototype,op,0)
  Res()(Endpoints.prototype,op,1)
  RequestMapping({path,method:RequestMethod[method]})(Endpoints.prototype,op,Object.getOwnPropertyDescriptor(Endpoints.prototype,op)!)
}
export const creation=new Set<Operation>(['TENANT_REGISTER','PROPERTY_ADD','BRANCH_ADD','DEVICE_ADD','CATEGORY_CREATE','AUTH_LOGIN','AUTH_CREATE_INITIAL_ADMIN','SALES_COMPLETE','PRODUCTS_CREATE','USERS_CREATE','BACKUP_CREATE'])

@Controller('/v1')
class Health {
  @RequestMapping({path:'health',method:RequestMethod.GET})
  health(){return {status:'alive'}}
  @RequestMapping({path:'version',method:RequestMethod.GET})
  version(){return {version}}
  @RequestMapping({path:'ready',method:RequestMethod.GET})
  async ready(){
    if ((await get("SELECT writer FROM pos_authority WHERE scope='local'"))?.writer!=='api') throw unavailable()
    return {status:'ready',version}
  }
}
@Module({controllers:[Endpoints,Health],providers:[SessionGuard,
  {provide:Application,useFactory:()=>new Application(process.env.POS_BOOTSTRAP_SECRET)}]})
export class ApiModule {}
