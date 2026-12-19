import type {NextApiRequest,NextApiResponse} from 'next'
import {randomUUID} from 'node:crypto'
import {routes,mutations,type Operation} from '../../packages/contracts/routes'
import {Problem,denied,expired,invalid,unavailable} from '../../packages/contracts/problems'

const tokenPattern=/^[\w-]{43}$/
const bindingPattern=/^[a-f0-9-]{36}$/

export function configuration() {
  const upstream=process.env.POS_WEB_API_URL ?? ''
  const origin=process.env.POS_WEB_ORIGIN ?? ''
  if(!/^https?:\/\/127\.0\.0\.1:\d{1,5}$/.test(upstream))throw unavailable()
  let url:URL
  try {url=new URL(origin)}catch{throw unavailable()}
  if(url.origin!==origin || (url.protocol!=='https:' && !(url.protocol==='http:' && url.hostname==='127.0.0.1')))throw unavailable()
  if(url.protocol==='https:' && !upstream.startsWith('https:') && process.env.POS_WEB_ALLOW_LOCAL_HTTP!=='yes')throw unavailable()
  return {upstream,origin,secure:url.protocol==='https:'}
}

export function protect(req:NextApiRequest,res:NextApiResponse,method:string) {
  res.setHeader('Cache-Control','no-store, private')
  res.setHeader('Vary','Cookie, Origin')
  const config=configuration()
  if(req.method!==method || req.headers['sec-fetch-site']==='cross-site' ||
     (method==='POST' ? req.headers.origin!==config.origin : req.headers.origin && req.headers.origin!==config.origin))throw denied()
  return config
}
export function readSession(req:NextApiRequest,secure:boolean) {
  const cookie=req.cookies[secure?'__Host-pos-session':'pos-local-session']??''
  const [token,binding,...extra]=cookie.split('.')
  return tokenPattern.test(token)&&bindingPattern.test(binding)&&extra.length===0 ? {token,binding} : undefined
}
export function setSession(res:NextApiResponse,secure:boolean,token?:string) {
  if(token&&!tokenPattern.test(token))throw unavailable()
  const binding=token ? randomUUID() : ''
  res.setHeader('Set-Cookie',(secure?'__Host-pos-session':'pos-local-session')+'='+(token?token+'.'+binding:'')+
    '; Path=/; HttpOnly; SameSite=Strict'+(secure?'; Secure':'')+(token?'':'; Max-Age=0'))
  return binding
}
export async function upstreamCall(base:string,op:Operation,input:unknown,token?:string,key?:string) {
  const def=routes[op]
  if(def.method==='LOCAL')throw denied()
  const parsed=def.input.safeParse(input)
  if(!parsed.success)throw invalid()
  const params:Record<string,unknown>={...parsed.data}
  const path=def.path.replace(/:(\w+)/g,(_,name)=>{
    const value=params[name]
    delete params[name]
    return encodeURIComponent(String(value))
  })
  const url=new URL(base+path)
  const read=def.method==='GET'
  if(read)for(const [name,value] of Object.entries(params))if(value!==undefined)url.searchParams.set(name,String(value))
  const headers:Record<string,string>={'Content-Type':'application/json','X-Device':'web'}
  if(token)headers.Authorization='Bearer '+token
  if(mutations.includes(op)) {
    if(!key || !bindingPattern.test(key))throw invalid()
    headers['Idempotency-Key']=key
  }
  if(op==='REPORTS_EXPORT_PDF')headers.Accept='application/pdf'
  let response:Response
  try {
    response=await fetch(url,{method:def.method,headers,redirect:'error',cache:'no-store',
      body:read?undefined:JSON.stringify(params),signal:AbortSignal.timeout(op.startsWith('BACKUP_')?120000:30000)})
  }catch{throw unavailable()}
  if(response.ok&&op==='REPORTS_EXPORT_PDF'){
    const bytes=Buffer.from(await response.arrayBuffer())
    if(bytes.length>24000000 || !bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw unavailable()
    return {body:{success:true,data:{format:'pdf',name:'sales.pdf',content:bytes.toString('base64')}},token:undefined}
  }
  const raw=await response.json().catch(()=>null)
  if(!response.ok)throw new Problem(response.status,raw?.code??'REQUEST_FAILED',raw?.detail??'Request failed.')
  const parsedOutput=def.output.safeParse(raw)
  if(!parsedOutput.success)throw new Problem(502,'INVALID_RESPONSE','Unexpected server response.')
  return {body:parsedOutput.data,token:response.headers.get('X-Session-Token')??undefined}
}

export function respondError(res:NextApiResponse,error:unknown) {
  const problem=error instanceof Problem?error:unavailable()
  res.status(problem.status).json({success:false,code:problem.code,message:problem.message})
}

export function requireBinding(req:NextApiRequest,secure:boolean) {
  const session=readSession(req,secure)
  if(!session || req.headers['x-pos-binding']!==session.binding)throw expired()
  return session
}
