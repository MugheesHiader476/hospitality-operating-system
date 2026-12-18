import {restaurantGrants} from '../contracts/restaurant'
import {routes, type Operation} from '../contracts/routes'
import {denied,expired} from '../contracts/problems'
import type {Context} from '../database/context'
import type {UserRole} from '../../shared/types'

// Owner-only grants are held by owners (via the Admin set) but are not assignable, so non-owner Admins and custom roles never hold them.
// guest.retention can irreversibly anonymise guest history, so it is owner-only (ADR-037).
export const ownerOnly=['tenant.manage','branch.manage','membership.manage','role.assign','users.manage','guest.retention']
export const assignable=['products.view','sales.create','sales.view','settings.view','products.create','products.edit','sales.all',
  'sales.void','stock.view','stock.adjust','accounts.view','accounts.repay','reports.view','reports.export','audit.view',
  'settings.manage','device.manage','backup.manage','discount.override','catalogue.manage',...restaurantGrants.filter(g=>g!=='guest.retention')]
// The customer booking channel is a dedicated service principal, never a staff, owner or administrator capability.
export const channelOnly=['booking.channel']
const staffRestaurant=restaurantGrants.filter(g=>!channelOnly.includes(g))
const cashier=['self','products.view','sales.create','sales.view','settings.view']
const admin=[...staffRestaurant,...cashier,'products.create','products.edit','sales.all','sales.void','stock.view','stock.adjust',
  'accounts.view','accounts.repay','reports.view','reports.export','users.manage','audit.view','settings.manage',
  'backup.manage','backup.restore','tenant.manage','branch.manage','membership.manage','role.assign','device.manage','discount.override','catalogue.manage']
export function permissions(role?: UserRole) {
  return role==='Admin'?[...new Set(admin)]:role==='Cashier'?[...cashier]:[]
}
export function effective(role:string,owner:boolean,extra:string[],blocked:string[]){
  if(owner) return permissions('Admin').filter(p=>p!=='backup.restore')
  const allowed=role==='Admin'?assignable.filter(g=>!channelOnly.includes(g)):role==='Cashier'?cashier:extra.filter(g=>assignable.includes(g))
  return [...new Set(['self',...allowed.filter(g=>!blocked.includes(g))])]
}
export function authorize(context:Context,op:Operation) {
  const {permission,method}=routes[op]
  if (context.scope!=='local' || (method==='LOCAL' && context.source!=='legacy')) throw denied()
  if (permission==='public') return
  if (permission==='bootstrap') {
    if (!context.grants.includes('bootstrap')) throw denied()
    return
  }
  if (!context.actor || !context.sessionId || context.actor.status!=='Active') throw expired()
  if (!context.grants.includes(permission) || (!context.branchId && !permissions(context.actor.roleName).includes(permission))) throw denied()
}
