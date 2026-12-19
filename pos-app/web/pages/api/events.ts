import type {NextApiRequest,NextApiResponse} from 'next'
import {WebSocket} from 'ws'
import {protect,readSession,respondError,upstreamCall} from '../../lib/server'
import {expired,denied} from '../../../packages/contracts/problems'

const topicGrants:Record<string,string>={products:'products.view',inventory:'products.view',settings:'settings.view',sales:'sales.view',dashboard:'reports.view',restaurant:'restaurant.view'}
export const config={api:{responseLimit:false}}

export default async function events(req:NextApiRequest,res:NextApiResponse) {
  try {
    const {upstream,secure}=protect(req,res,'GET')
    const session=readSession(req,secure)
    if(!session || req.query.binding!==session.binding)throw expired()
    const {body}=await upstreamCall(upstream,'AUTH_SESSION_STATUS',{},session.token)
    const user=(body as {data:{permissions?:string[];activeScope?:{tenantId:number;branchId:number;restaurant?:boolean}}}).data
    const scope=user.activeScope
    const topics=Object.keys(topicGrants).filter(topic=>user.permissions?.includes(topicGrants[topic])&&(topic!=='restaurant'||scope?.restaurant))
    if(!scope||!topics.length)throw denied()
    const socket=new WebSocket(upstream.replace(/^http/,'ws')+'/v1/branches/local/events?topics='+topics.join(','),
      {headers:{Authorization:'Bearer '+session.token},maxPayload:4096,handshakeTimeout:5000})
    if(res.destroyed){socket.terminate();return}
    res.setHeader('Cache-Control','no-store, private, no-transform')
    res.setHeader('Content-Type','text/event-stream; charset=utf-8')
    res.setHeader('X-Accel-Buffering','no')
    res.flushHeaders()
    res.write(': connected\n\n')
    const send=(value:unknown)=>{
      if(!res.destroyed && !res.write('data: '+JSON.stringify(value)+'\n\n'))socket.terminate()
    }
    const heartbeat=setInterval(()=>{if(!res.destroyed && !res.write(': heartbeat\n\n'))socket.terminate()},15000)
    const close=()=>{clearInterval(heartbeat);socket.terminate();if(!res.writableEnded)res.end()}
    res.once('close',close)
    socket.on('message',raw=>{
      try {
        const message=JSON.parse(raw.toString())
        if(message.tenantId!==scope.tenantId||message.branchId!==scope.branchId)return
        if(message.type==='ready'||message.type==='invalidate'&&topics.includes(message.topic)&&Number.isSafeInteger(message.sequence))
          send({type:message.type,topic:message.topic,sequence:message.sequence,tenantId:scope.tenantId,branchId:scope.branchId})
      }catch{socket.terminate()}
    })
    socket.on('error',()=>socket.terminate())
    socket.once('close',code=>{if(code===4001)send({type:'expired'});close()})
    // Bound each connection. EventSource reconnects and the backend emits a new ready snapshot.
    const lifetime=setTimeout(close,300000)
    res.once('close',()=>clearTimeout(lifetime))
  }catch(error){if(!res.headersSent)respondError(res,error);else res.end()}
}
