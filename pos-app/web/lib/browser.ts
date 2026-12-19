import {IPC,restaurantIPC,type User} from '../../shared/types'
import {createRendererApi} from '../../shared/rendererApi'
import {translate,operationKey,type Channel} from '../../packages/contracts/renderer'
import {financial,mutations,type Operation} from '../../packages/contracts/routes'

const channels=new Map<string,Channel>(Object.entries(IPC).map(([op,channel])=>[channel,op as Channel]))
type Result={success:boolean;message?:string;code?:string;binding?:string;user?:User;data?:any}
const unavailable={success:false,code:'UNAVAILABLE',message:'Local server unavailable. Check the original request before retrying.'}

export class BrowserTransport {
  private binding=''
  private user?:User
  private stream?:EventSource
  private queue:Promise<unknown>=Promise.resolve()
  private pending=0
  private refreshTimer?:ReturnType<typeof setTimeout>
  private reconnectTimer?:ReturnType<typeof setTimeout>
  private reconnectDelay=500
  private cursor=-1
  private restaurantCursor=-1
  private disposed=false

  readonly api=createRendererApi((channel,...args)=>{
    const op=channels.get(channel)
    if(!op)return Promise.resolve({success:false,message:'Unknown command.'})
    if(this.pending>=64)return Promise.resolve({success:false,message:'Too many pending requests.'})
    this.pending++
    // Serializing commands preserves the ordering of scope changes and in-flight reads.
    const binding=this.binding
    const result=this.queue.then(async()=>{
      if(binding!==this.binding && op!=='AUTH_LOGIN' && op!=='AUTH_SETUP_STATUS')return {success:false,message:'Workspace changed. Refresh the screen.'}
      try {
        const input=translate(op,args)
        const key=operationKey(op,args,()=>crypto.randomUUID())
        return await this.invoke(op,input,key)
      }catch{return {success:false,message:'Check the request fields.'}}
    })
    this.queue=result.finally(()=>{this.pending--})
    return result
  })

  private async request(op:Operation,input:unknown,key?:string,resume=false):Promise<Result> {
    if(this.disposed)return unavailable
    try {
      const response=await fetch('/api/command',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json','X-Pos-Binding':this.binding},
        body:JSON.stringify({op,input,key,resume}),signal:AbortSignal.timeout(op.startsWith('BACKUP_')?125000:35000)})
      return await response.json()
    }catch{return unavailable}
  }

  async restore() {
    const result=await this.request('AUTH_SESSION_STATUS',{},undefined,true)
    if(result.success&&result.binding&&result.data){
      this.startSession(result.data,result.binding)
      return result.data as User
    }
    return null
  }

  private async invoke(op:Operation,input:unknown,key?:string) {
    // The existing renderer supplies stable transaction keys. An unresolved intent is
    // retained for the same payload in this tab, even across a browser refresh.
    let storageKey:string|undefined
    if(key&&(financial.includes(op)||Object.prototype.hasOwnProperty.call(restaurantIPC,op)&&mutations.includes(op))&&this.user?.activeScope){
      const {tenantId,branchId}=this.user.activeScope
      const encoded=new TextEncoder().encode(JSON.stringify([op,input]))
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded)),n=>n.toString(16).padStart(2,'0')).join('')
      storageKey='pos.pending.'+[this.user.userId,tenantId,branchId,op].join('.')
      let previous:{key:string;digest:string}|undefined
      try {
        const stored=sessionStorage.getItem(storageKey)
        if(stored)previous=JSON.parse(stored)
      }catch{/* Storage may be disabled; the renderer still retains its intent key. */}
      if(previous){
        const prior=await this.request('RECONCILE',{key:previous.key})
        if(!prior.success)return prior
        if(prior.data.state==='committed'){
          if(previous.digest!==hash){
            try{sessionStorage.removeItem(storageKey)}catch{/* Storage disabled. */}
            return {success:false,code:'PREVIOUS_COMMIT',message:'Previous operation completed. Review its record before continuing.'}
          }
          key=previous.key
        }else if(key===previous.key)key=crypto.randomUUID()
      }
      try{sessionStorage.setItem(storageKey,JSON.stringify({key,digest:hash}))}catch{/* Storage disabled. */}
    }
    const result=await this.request(op,input,key)
    if(storageKey && (result.success || result.code && !['UNAVAILABLE','CONCURRENT_UPDATE','INVALID_RESPONSE','SESSION_EXPIRED'].includes(result.code))){
      try{sessionStorage.removeItem(storageKey)}catch{/* Storage disabled. */}
    }
    if(result.code==='SESSION_EXPIRED'&&op!=='AUTH_LOGIN')this.expire()
    if(result.success&&(op==='AUTH_LOGIN'||op==='SCOPE_SWITCH')&&result.user&&result.binding)
      this.startSession(result.user,result.binding)
    if((op==='AUTH_LOGOUT'||op==='AUTH_CHANGE_PASSWORD')&&result.success)this.clearSession()
    if(result.success&&(op==='REPORTS_EXPORT_PDF'||op==='REPORTS_EXPORT_EXCEL')){
      const artifact=result.data
      if(!artifact||!['pdf','xls'].includes(artifact.format))return unavailable
      const bytes=artifact.format==='pdf'?Uint8Array.from(atob(artifact.content),c=>c.charCodeAt(0)):artifact.content
      const url=URL.createObjectURL(new Blob([bytes],{type:artifact.format==='pdf'?'application/pdf':'application/vnd.ms-excel'}))
      const anchor=document.createElement('a')
      anchor.href=url
      anchor.download=String(artifact.name).replace(/[^\w.-]/g,'_')
      anchor.click()
      setTimeout(()=>URL.revokeObjectURL(url),30000)
      return {success:true,message:'Download requested. Check your browser downloads.'}
    }
    return result
  }

  private clearSession(){
    this.stream?.close()
    this.stream=undefined
    delete document.documentElement.dataset.posEvents
    clearTimeout(this.refreshTimer)
    clearTimeout(this.reconnectTimer)
    this.reconnectDelay=500
    this.user=undefined
    this.binding=''
    this.cursor=-1
    this.restaurantCursor=-1
  }
  dispose(){this.disposed=true;this.clearSession()}
  private expire(){
    if(!this.binding)return
    this.clearSession()
    window.dispatchEvent(new Event('pos:session-expired'))
  }
  private connection(state:string){
    document.documentElement.dataset.posEvents=state
    window.dispatchEvent(new CustomEvent('pos:connection',{detail:state}))
  }
  private startSession(user:User,binding:string){
    this.clearSession()
    if(this.disposed)return
    this.user=user
    this.binding=binding
    this.connect(user,binding)
  }
  private connect(user:User,binding:string){
    if(this.disposed||this.binding!==binding)return
    const scope=user.activeScope
    const rights=user.permissions??[]
    if(!scope||!rights.some(right=>['restaurant.view','products.view','settings.view','sales.view','reports.view'].includes(right)))return
    const source=new EventSource('/api/events?binding='+encodeURIComponent(binding))
    this.stream=source
    if(!document.documentElement.dataset.posEvents)this.connection('connecting')
    source.onerror=()=>{
      if(source!==this.stream)return
      this.connection('reconnecting')
      // EventSource retries a broken connection itself, but can stop permanently
      // on a non-200 response during backend restart.
      if(source.readyState===EventSource.CLOSED){
        source.close()
        this.reconnectTimer=setTimeout(async()=>{
          if(this.binding!==binding||this.disposed)return
          const session=await this.request('AUTH_SESSION_STATUS',{})
          if(this.binding!==binding||this.disposed)return
          if(session.code==='SESSION_EXPIRED'){this.expire();return}
          this.connection('reconnecting')
          this.connect(user,binding)
        },this.reconnectDelay)
        this.reconnectDelay=Math.min(10000,this.reconnectDelay*2)
      }
    }
    source.onmessage=event=>{
      if(source!==this.stream)return
      let message
      try{message=JSON.parse(event.data)}catch{return}
      if(message.type==='expired'){this.expire();return}
      if(message.tenantId!==scope.tenantId||message.branchId!==scope.branchId)return
      this.connection('live')
      this.reconnectDelay=500
      const ready=message.type==='ready'
      if(ready || message.topic==='restaurant'&&message.sequence>this.restaurantCursor){
        if(!ready)this.restaurantCursor=message.sequence
        window.dispatchEvent(new CustomEvent('pos:restaurant-refresh',{detail:scope}))
      }
      if(rights.includes('products.view')&&(ready||message.sequence>this.cursor)){
        clearTimeout(this.refreshTimer)
        this.refreshTimer=setTimeout(async()=>{
          const result=await this.request('SYNC',{})
          if(source!==this.stream)return
          if(result.code==='SESSION_EXPIRED'){this.expire();return}
          if(result.success&&result.data.branchId===scope.branchId&&result.data.cursor>=this.cursor){
            this.cursor=result.data.cursor
            window.dispatchEvent(new CustomEvent('pos:refresh',{detail:result.data}))
          }
        },150)
      }
    }
  }
}
