import {WebSocket} from 'ws'
import {routes,type Input,type Operation,type Output,mutations,version} from '../contracts/routes'
import {invalid,Problem,unavailable,denied} from '../contracts/problems'

export interface Transport {
  call<K extends Operation>(op:K,input:Input<K>,key?:string,signal?:AbortSignal):Promise<Output<K>>
  close():Promise<void>
  readonly mode:'legacy'|'api'
}

type Scope={tenantId:number;branchId:number}
export function shouldRefresh(message:Partial<Scope>&{type?:string;sequence?:number},scope:Scope|undefined,cursor:number) {
  if(!scope || message.tenantId!==scope.tenantId || message.branchId!==scope.branchId)return false
  return message.type==='ready'||(message.type==='invalidate'&&Number.isSafeInteger(message.sequence)&&(message.sequence??-1)>cursor)
}

export class ApiClient implements Transport {
  readonly mode='api'
  private token?:string
  private scope?:Scope
  private topics=''
  private socket?:WebSocket
  private timer?:NodeJS.Timeout
  private generation=0
  private cursor=-1
  private backoff=200
  private listener?:(snapshot:Output<'SYNC'>['data'])=>void
  status:'offline'|'connected'|'reconnecting'='offline'
  constructor(private readonly base:string,private readonly provisioning?:string,private readonly device='desktop'){
    if (!/^https?:\/\/127\.0\.0\.1:\d{1,5}$/.test(base) || !new URL(base).port || (process.env.POS_ENV==='production'&&!base.startsWith('https:')))
      throw new Error('A trusted loopback API URL is required')
  }
  async ready(){
    const response=await fetch(this.base+'/v1/ready',{redirect:'error',signal:AbortSignal.timeout(5000)})
    const data=await response.json() as {status:string;version:string}
    if (!response.ok||data.status!=='ready'||data.version!==version) throw unavailable()
    this.status='connected'
  }
  async call<K extends Operation>(op:K,input:Input<K>,key?:string,signal?:AbortSignal):Promise<Output<K>> {
    const generation=this.generation
    const def=routes[op]
    if (def.method==='LOCAL') throw denied()
    const parsed=def.input.safeParse(input)
    if (!parsed.success) throw invalid()
    const params:Record<string,unknown>={...parsed.data}
    const path=def.path.replace(/:(\w+)/g,(_,k)=>{
      const arg=params[k]
      delete params[k]
      return encodeURIComponent(String(arg))
    })
    const url=new URL(this.base+path)
    const read=def.method==='GET'
    if (read) for (const [name,value] of Object.entries(params)) if(value!==undefined) url.searchParams.set(name,String(value))
    const headers:Record<string,string>={'Content-Type':'application/json','X-Device':this.device}
    if (this.token) headers.Authorization='Bearer '+this.token
    if (op==='AUTH_CREATE_INITIAL_ADMIN' && this.provisioning) headers['X-Provisioning']=this.provisioning
    if (key) headers['Idempotency-Key']=key
    const attempts=read || (key&&mutations.includes(op))?2:1
    for(let attempt=0;attempt<attempts;attempt++) {
      try {
        const timeout=AbortSignal.timeout(op.startsWith('BACKUP_')?150000:30000)
        const res=await fetch(url,{headers,method:def.method,redirect:'error',body:read?undefined:JSON.stringify(params),
          signal:signal?AbortSignal.any([signal,timeout]):timeout})
        const raw:any=await res.json()
        if(this.generation!==generation)throw denied()
        this.status='connected'
        if (!res.ok) {
          if (res.status===401 && op!=='AUTH_LOGIN') this.forget()
          throw new Problem(res.status,raw.code??'REQUEST_FAILED',raw.detail??'Request failed.')
        }
        const result=def.output.safeParse(raw)
        if (!result.success) throw new Problem(502,'INVALID_RESPONSE','Unexpected server response.')
        if (op==='AUTH_LOGIN'||op==='SCOPE_SWITCH') {
          const token=res.headers.get('X-Session-Token')
          if (!token || !/^[\w-]{43}$/.test(token)) throw unavailable()
          this.forget()
          this.token=token
          this.scope=raw.user.activeScope
          const rights:string[]=raw.user.permissions??[]
          this.topics=rights.includes('products.view')?['products','inventory',
            ...(rights.includes('settings.view')?['settings']:[]),...(rights.includes('sales.view')?['sales']:[]),
            ...(rights.includes('reports.view')?['dashboard']:[])].join(','):''
          if(raw.user.activeScope?.restaurant && rights.includes('restaurant.view'))
            this.topics=[this.topics,'restaurant'].filter(Boolean).join(',')
          this.connect()
        }
        if (op==='AUTH_LOGOUT'||op==='AUTH_CHANGE_PASSWORD') this.forget()
        return result.data as Output<K>
      } catch (error) {
        if (error instanceof Problem) throw error
        this.status='offline'
        if (signal?.aborted || attempt+1===attempts) throw unavailable()
        await new Promise(r=>setTimeout(r,100))
      }
    }
    throw unavailable()
  }
  subscribe(listener:(snapshot:Output<'SYNC'>['data'])=>void) {
    this.listener=listener
    if (this.token && !this.socket) this.connect()
  }
  private restaurantListener?: (scope:Scope)=>void
  subscribeRestaurant(listener:(scope:Scope)=>void) {this.restaurantListener=listener}
  private connect() {
    if (!this.token||!this.listener||!this.topics) return
    const generation=this.generation
    const socket=new WebSocket(this.base.replace(/^http/,'ws')+'/v1/branches/local/events?topics='+this.topics,
      {headers:{Authorization:'Bearer '+this.token},maxPayload:4096,handshakeTimeout:5000})
    this.socket=socket
    let catchUp:NodeJS.Timeout|undefined
    let pending=false,dirty=false
    let restaurantCursor=-1
    const refresh=async()=>{
      if (pending) {dirty=true;return}
      pending=true
      try {
        do {
          dirty=false
          const {data}=await this.call('SYNC',{})
          if (this.generation!==generation || socket!==this.socket) return
          if (data.branchId!==this.scope?.branchId)throw denied()
          if (data.cursor>=this.cursor) {
            this.cursor=data.cursor
            this.listener?.(data)
          }
        } while(dirty)
      } catch {socket.terminate()} finally {pending=false}
    }
    socket.on('message',raw=>{
      try {
        const message=JSON.parse(raw.toString())
        if (this.generation!==generation || socket!==this.socket || !this.scope) return
        if ((message.type==='ready'||message.topic==='restaurant')&&this.topics.split(',').includes('restaurant') &&
          shouldRefresh(message,this.scope,restaurantCursor)) {
          if (message.type!=='ready') restaurantCursor=message.sequence
          this.restaurantListener?.(this.scope)
        }
        if (this.topics.split(',').includes('products')&&shouldRefresh(message,this.scope,this.cursor)) {
          this.backoff=200
          // A restarted publisher can lag a write just after the reconnect snapshot.
          if(message.type==='ready' && this.cursor>=0){
            clearTimeout(catchUp)
            catchUp=setTimeout(()=>{
              if(this.generation===generation && socket===this.socket)void refresh()
            },1500)
          }
          void refresh()
        }
      } catch {socket.terminate()}
    })
    socket.on('error',()=>socket.terminate())
    socket.on('close',code=>{
      clearTimeout(catchUp)
      if (this.generation!==generation || socket!==this.socket) return
      this.socket=undefined
      if (code===4001) {this.forget();return}
      this.status='reconnecting'
      this.timer=setTimeout(()=>this.connect(),this.backoff)
      this.backoff=Math.min(this.backoff*2,10000)
    })
  }
  private forget(){
    this.generation++
    this.scope=undefined
    this.token=undefined
    this.cursor=-1
    clearTimeout(this.timer)
    this.socket?.terminate()
    this.socket=undefined
  }
  async close(){
    if (this.token) {
      try {await this.call('AUTH_LOGOUT',{},undefined,AbortSignal.timeout(1500))} catch { /* expires server-side */ }
    }
    this.forget()
    this.status='offline'
  }
}
