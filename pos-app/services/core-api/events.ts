import {WebSocket,WebSocketServer} from 'ws'
import type {Server} from 'node:http'
import {randomUUID} from 'node:crypto'
import {authenticate} from '../../packages/authentication/sessions'
import {startWorker,type Fact} from '../../packages/events/outbox'
import {execution} from '../../packages/database/context'
import {get} from '../../packages/database/database'
import {logger} from '../../packages/infrastructure/runtime'

export const eventPath='/v1/branches/local/events'
const topics:Record<string,string>={restaurant:'restaurant.view',products:'products.view',inventory:'products.view',settings:'settings.view',sales:'sales.view',dashboard:'reports.view'}
type Client={branchId:number;tenantId:number;token:string;subscriptions:Set<string>}
export function realtime(server:Server,worker=true) {
  const sockets=new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false})
  const connected=new Map<WebSocket,Client>()
  const status=async(ws:WebSocket,client:Client)=>{
    try {
      const context=await authenticate(client.token,'api',randomUUID(),false)
      if (context.branchId===client.branchId && context.tenantId===client.tenantId && [...client.subscriptions].every(t=>context.grants.includes(topics[t]))) return context
    } catch { /* fail closed */ }
    ws.close(4001,'Sign in again')
  }
  let opening=0
  server.on('upgrade',async(req,socket,head)=>{
    socket.on('error',()=>socket.destroy())
    const deny=()=>socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    if (req.headers.cookie || req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host??'') || connected.size+opening>=64) return deny()
    opening++
    try {
      const url=new URL(req.url??'','http://127.0.0.1')
      if (url.pathname!==eventPath || Array.from(url.searchParams.keys()).join()!=='topics') return deny()
      const subscriptions=new Set((url.searchParams.get('topics')??'').split(','))
      const token=/^Bearer ([\w-]{43})$/.exec(req.headers.authorization??'')?.[1]
      if (!token) return deny()
      const context=await authenticate(token,'api',randomUUID(),false)
      if (!context.branchId||!context.tenantId||![...subscriptions].every(t=>Object.hasOwn(topics,t)&&context.grants.includes(topics[t]))) return deny()
      sockets.handleUpgrade(req,socket,head,ws=>{
        connected.set(ws,{token,subscriptions,tenantId:context.tenantId!,branchId:context.branchId!})
        ws.on('error',()=>ws.terminate())
        ws.once('close',()=>connected.delete(ws))
        ws.on('message',()=>ws.close(1008,'Read only'))
        ws.send(JSON.stringify({type:'ready',scope:'local',branchId:context.branchId,tenantId:context.tenantId}))
      })
    } catch {deny()} finally {opening--}
  })
  const timer=setInterval(()=>{
    for (const [ws,client] of connected) void status(ws,client)
  },2500)
  const deliver=async(fact:Fact)=>{
    const topic=fact.type.startsWith('restaurant.')?'restaurant':fact.type.startsWith('product.')?'products':fact.type==='stock.moved'?'inventory':
      fact.type==='settings.updated'?'settings':fact.type.startsWith('sale.')?'sales':'dashboard'
    await Promise.all([...connected].map(async([ws,client])=>{
      if(fact.tenantId!==client.tenantId||fact.branchId!==client.branchId)return
      const ctx=await status(ws,client)
      if (!ctx || ws.readyState!==WebSocket.OPEN) return
      let selected=client.subscriptions.has(topic)?topic:topic!=='restaurant'&&client.subscriptions.has('dashboard')?'dashboard':null
      if (!selected) return
      if (selected==='sales' && !ctx.grants.includes('sales.all')) {
        const owner=await execution.run(ctx,()=>get('SELECT userid FROM sales WHERE saleid=$1',[fact.entityId]))
        if (owner?.userid!==ctx.actor?.userId) return
      }
      if (ws.bufferedAmount>65536) return ws.terminate()
      // An invalidation prompts an authorized read. Never send the private event payload.
      ws.send(JSON.stringify({type:'invalidate',topic:selected,id:fact.id,sequence:fact.sequence,scope:'local',tenantId:fact.tenantId,branchId:fact.branchId}))
    }))
  }
  const stop=worker?startWorker(deliver,()=>logger.error('publisher unavailable')):async()=>{}
  return async()=>{
    clearInterval(timer)
    server.removeAllListeners('upgrade')
    for (const ws of connected.keys()) ws.terminate()
    await stop()
    sockets.close()
  }
}
