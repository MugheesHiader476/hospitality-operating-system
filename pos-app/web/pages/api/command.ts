import type {NextApiRequest,NextApiResponse} from 'next'
import {routes,type Operation} from '../../../packages/contracts/routes'
import {denied,expired,invalid,unavailable} from '../../../packages/contracts/problems'
import {protect,readSession,requireBinding,respondError,setSession,upstreamCall} from '../../lib/server'

export const config={api:{bodyParser:{sizeLimit:'256kb'},responseLimit:false}}

export default async function command(req:NextApiRequest,res:NextApiResponse) {
  try {
    const {upstream,secure}=protect(req,res,'POST')
    if(!req.headers['content-type']?.startsWith('application/json'))throw invalid()
    const {op,input,key,resume}=req.body??{}
    if(typeof op!=='string'||!Object.hasOwn(routes,op))throw invalid()
    const operation=op as Operation
    const def=routes[operation]
    // Initial administrator and tenant provisioning remain installation-operator tasks.
    if(def.permission==='bootstrap'||def.method==='LOCAL')throw denied()
    const publicOperation=def.permission==='public'
    const restoring=operation==='AUTH_SESSION_STATUS'&&resume===true
    const session=publicOperation?undefined:restoring?readSession(req,secure):requireBinding(req,secure)
    if(!publicOperation&&!session)throw expired()
    let result
    try {result=await upstreamCall(upstream,operation,input,session?.token,key)}
    catch(error){
      if(operation==='AUTH_LOGOUT'){
        setSession(res,secure)
        return res.status(200).json({success:true,message:'Signed out locally. The server session will expire if revocation was unavailable.'})
      }
      throw error
    }
    let binding:string|undefined
    if(operation==='AUTH_LOGIN'||operation==='SCOPE_SWITCH'){
      if(!result.token)throw unavailable()
      binding=setSession(res,secure,result.token)
    }else if(restoring)binding=session!.binding
    else if(operation==='AUTH_LOGOUT'||operation==='AUTH_CHANGE_PASSWORD')setSession(res,secure)
    res.status(200).json({...result.body,...(binding?{binding}:{})})
  }catch(error){
    // Never clear a newer cookie in response to a stale tab or in-flight request.
    // Revoked and expired tokens are still rejected by the backend.
    respondError(res,error)
  }
}
