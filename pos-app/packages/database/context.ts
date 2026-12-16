import {AsyncLocalStorage} from 'node:async_hooks'
import type {User} from '../../shared/types'

export interface Context {
  source:'api'|'legacy'
  correlation:string
  scope:'local'
  tenantId?:number
  branchId?:number
  zone?:string
  proof?:string
  authVersion?:number
  control?:boolean
  owner?:boolean
  actor?:User
  sessionId?:string
  device?:string
  write?:boolean
  operationId?:string
  receipt?:{kind:string;digest:string}
  grants:readonly string[]
}
export const execution=new AsyncLocalStorage<Context>()
export const transactionTimes:number[]=[]
