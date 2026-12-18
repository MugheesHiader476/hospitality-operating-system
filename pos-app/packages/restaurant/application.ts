import type { Context } from '../database/context'
import { restaurantRoutes, type RestaurantOperation } from '../contracts/restaurant'
import { bills, billQuote, billWriters, report } from './bills'
import { catalogWriters, inventory, menus, recipeHistory, stockMove } from './catalog'
import { configuration, configure, diningWriters, room, saveTable } from './dining'
import { kitchen, orders, orderWriters } from './orders'
import { restaurantContext, restaurantTransaction, requireGrant } from './support'
import { admitChannel, recordMiss } from './channel'
import { denied } from '../contracts/problems'
import { retention, retentionWriters } from './retention'
import { twinState, twinWriters, versions } from './twin'
import { availability, bookingWriters, ReferenceMiss, guestAvailability, guestLookup, reservation, reservations, setup, waitlist } from './bookings'

export async function restaurant(op:RestaurantOperation,input:unknown,context:Context) {
  const ctx=restaurantContext(context)
  const guest=op.startsWith('REST_GUEST_')
  if (guest) {
    requireGrant(ctx,'booking.channel')
    // Customer-facing operations run only for a dedicated channel principal. A staff, owner or administrator
    // account (any other grant) cannot act as an anonymous guest, and guest references never reach staff tooling.
    if (ctx.grants.some(g=>g!=='self'&&g!=='booking.channel')) throw denied()
    await admitChannel(ctx,op)
  }
  return restaurantTransaction(op,input as object,ctx,async tx=>{
    // The dispatcher receives strictly parsed DTOs. Each command handler owns its constrained fields.
    const p=input as never
    const id=(input as {id:number}).id
    const data=await (async()=>{
      switch(op){
        case 'REST_CONFIG':return configuration(tx)
        case 'REST_CONFIGURE':return configure(tx,ctx,p)
        case 'REST_MENU':return menus(tx,ctx)
        case 'REST_STOCK':return inventory(tx)
        case 'REST_RECIPE':return recipeHistory(tx,id)
        case 'REST_ROOM':return room(tx,ctx)
        case 'REST_TABLE_SAVE':return saveTable(tx,ctx,p)
        case 'REST_ORDERS':return orders(tx,ctx,id)
        case 'REST_KITCHEN':return kitchen(tx)
        case 'REST_BILL_QUOTE':return billQuote(tx,ctx,p)
        case 'REST_BILLS':return bills(tx,ctx,id)
        case 'REST_REPORT':return report(tx)
        case 'REST_STOCK_MOVE':{
          const move=restaurantRoutes.REST_STOCK_MOVE.input.parse(input)
          return stockMove(tx,ctx,move.id,move.kind,move.amount,move.unit,move.reason)
        }
        case 'REST_WASTE':{
          const move=restaurantRoutes.REST_WASTE.input.parse(input)
          return stockMove(tx,ctx,move.id,'waste',move.amount,'stock',move.reason)
        }
        case 'REST_MENU_SAVE':case 'REST_CATEGORY_SAVE':case 'REST_ITEM_SAVE':case 'REST_GROUP_SAVE':
        case 'REST_OPTION_SAVE':case 'REST_STATION_SAVE':case 'REST_INGREDIENT_SAVE':case 'REST_RECIPE_SAVE':
          return catalogWriters[op](tx,p,ctx)
        case 'REST_CLEAN':case 'REST_SESSION_OPEN':case 'REST_SESSION_SEAT':case 'REST_SESSION_ASSIGN':
        case 'REST_SESSION_DEPART':case 'REST_SESSION_CLOSE':case 'REST_SERVICE':
          return diningWriters[op](tx,p,ctx)
        case 'REST_ORDER_CREATE':case 'REST_ORDER_ADD':case 'REST_ORDER_SUBMIT':case 'REST_ITEM_CANCEL':
        case 'REST_KITCHEN_STEP':case 'REST_DELIVERY':case 'REST_DELIVERY_CORRECT':
          return orderWriters[op](tx,p,ctx)
        case 'REST_BILL_ISSUE':case 'REST_PAYMENT':
          return billWriters[op](tx,p,ctx)
        case 'REST_TWIN':return twinState(tx,ctx)
        case 'REST_BOOKING_SETUP':return setup(tx,ctx)
        case 'REST_AVAILABILITY':return availability(tx,ctx,p)
        case 'REST_RESERVATIONS':return reservations(tx,ctx,(input as {day:string}).day)
        case 'REST_RESERVATION':return reservation(tx,ctx,id)
        case 'REST_WAITLIST':return waitlist(tx,ctx)
        case 'REST_GUEST_AVAILABILITY':return guestAvailability(tx,ctx,p)
        case 'REST_GUEST_LOOKUP':return guestLookup(tx,ctx,p)
        case 'REST_WAITLIST_JOIN':return bookingWriters.REST_WAITLIST_JOIN(tx,p,ctx)
        case 'REST_BOOKING_POLICY_SAVE':case 'REST_HOURS_SAVE':case 'REST_CALENDAR_SAVE':case 'REST_TABLE_BLOCK':case 'REST_RESERVATION_BOOK':
        case 'REST_RESERVATION_CONFIRM':case 'REST_RESERVATION_MODIFY':case 'REST_RESERVATION_CANCEL':case 'REST_RESERVATION_ARRIVE':
        case 'REST_RESERVATION_SEAT':case 'REST_RESERVATION_NO_SHOW':case 'REST_WAITLIST_OFFER':case 'REST_WAITLIST_ACCEPT':case 'REST_WAITLIST_END':
        case 'REST_GUEST_HOLD':case 'REST_GUEST_CONFIRM':case 'REST_GUEST_CANCEL':case 'REST_GUEST_WAITLIST':
          return (bookingWriters[op] as (tx:unknown,p:unknown,ctx:unknown)=>unknown)(tx,p,ctx)
        case 'REST_RETENTION':return retention(tx,ctx)
        case 'REST_RETENTION_SAVE':case 'REST_RETENTION_APPLY':case 'REST_ERASE_GUEST':
          return (retentionWriters[op] as (tx:unknown,p:unknown,ctx:unknown)=>unknown)(tx,p,ctx)
        case 'REST_LAYOUT_VERSIONS':return versions(tx,id)
        case 'REST_FLOOR_SAVE':case 'REST_ZONE_SAVE':case 'REST_LAYOUT_DRAFT':case 'REST_LAYOUT_PUBLISH':case 'REST_LAYOUT_RESTORE':
        case 'REST_COMBINATION_SAVE':case 'REST_ADJACENCY_SAVE':case 'REST_TABLE_SERVICE':
          return twinWriters[op](tx,p,ctx)
      }
    })()
    return data
  }).then(data=>({success:true,data}),async error=>{
    if (guest && error instanceof ReferenceMiss) throw await recordMiss(ctx,error)
    throw error
  })
}
