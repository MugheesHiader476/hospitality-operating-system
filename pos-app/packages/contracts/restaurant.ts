import { z } from 'zod'
import { cents, rate } from '../../shared/money'

const strict = z.strictObject
const id = z.number().int().min(1).max(2147483647)
const integer = (max: number) => z.number().int().min(1).max(max)
const text = (max: number) => z.string().trim().max(max).regex(/^[^\0]*$/)
const name = text(100).min(1)
const comment = text(500)
const reason = comment.min(3)
const str = z.string()
const boolean = z.boolean()
const quantity = z.number().min(-1e9).max(1e9).refine(value => Math.round(value * 1e6) / 1e6 === value)
const money = z.number().nonnegative().max(9999999999.99).refine(value => {
  try { cents(value); return true } catch { return false }
})
const percentage = money.max(100).refine(value => {
  try { rate(value); return true } catch { return false }
})
const mode = z.enum(['dine-in','takeaway'])
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
const optionalId = id.optional()
const status = z.enum(['draft','queued','accepted','preparing','ready','collected','served','cancelled'])
const config = strict({modes: mode.array().min(1).max(2), hours: text(240)})
const named = {id: optionalId, name, active: boolean}
const menu = strict({...named, starts: time.nullable(), ends: time.nullable()})
const station = strict(named)
const category = strict({...named, menuId: id})
const item = strict({id: optionalId, categoryId: id, stationId: id, name, description: comment, serving:text(120),
  dietary:text(240), allergens:text(240), prep:comment, available:boolean, price:money.positive()})
const group = strict({id:optionalId, itemId:id, name, min:z.number().int().min(0).max(20), max:integer(20)})
const option = strict({id:optionalId, groupId:id, name, price:money, active:boolean, prep:comment,
  ingredientId:id.nullable(), delta:quantity, exclusion:text(80)})
const ingredient = strict({...named, category:text(100), unit:z.enum(['g','ml','each']),
  purchaseUnit:text(60).min(1), purchaseFactor:quantity.positive(), storage:text(240), cost:money, minimum:quantity.nonnegative()})
const recipe = strict({itemId:id, yieldCount:integer(10000), ingredients:strict({ingredientId:id,amount:quantity.positive()}).array().min(1).max(50)})
const tableKind = z.enum(['square','rectangle','round','booth','bar','counter','bench'])
const table = strict({...named,capacity:integer(100),kind:tableKind.optional(),accessible:boolean.optional(),zoneId:id.nullable().optional(),notes:comment.optional()})
const orderInput = strict({itemId:id, revision:id, quantity:integer(25), options:id.array().max(40), course:text(50), instructions:comment})
const row = z.object({id})
const saved = row
const capture = z.object({id, name:str, price:money, prep:str})
const definition = z.object({...item.shape,id, revision:id, recipeId:id.nullable(), orderable:boolean, category:str, station:str,
  groups:z.object({...group.shape,id, options:z.object({...option.shape,id,exclusion:str}).omit({ingredientId:true,delta:true}).array()}).array()})
const menuData = z.object({items:definition.array(),menus:menu.extend({id}).array(),categories:category.extend({id}).array(),
  stations:station.extend({id}).array()})
const ingredientRow = ingredient.extend({id,onHand:quantity,reserved:quantity})
const movement = z.object({id,ingredientId:id,kind:str,amount:quantity,onHand:quantity,reserved:quantity,reason:str,at:str,lineId:id.nullable()})
const stockData = z.object({ingredients:ingredientRow.array(),movements:movement.array()})
const sessionRow = z.object({id,mode,guests:integer(100),waiterId:id.nullable(),tableId:id.nullable(),tableName:str.nullable(),
  openedAt:str,departedAt:str.nullable(),closedAt:str.nullable()})
const tables = table.extend({id,readiness:z.enum(['ready','dirty','cleaning']),sessionId:id.nullable()})
const room = z.object({sessions:sessionRow.array(),tables:tables.array(),staff:z.object({id,name:str}).array()})
const orderLine = z.object({id,orderId:id,itemId:id,stationId:id,name:str,price:money,
  status,course:str,instructions:str,prep:str,options:capture.array(), billed:boolean,
  acceptedAt:str.nullable(),startedAt:str.nullable(),readyAt:str.nullable(),collectedAt:str.nullable(),servedAt:str.nullable()})
const order = z.object({id,createdAt:str,submittedAt:str.nullable(),lines:orderLine.array()})
const ticket = z.object({id,orderId:id,stationId:id,station:str,createdAt:str,sessionId:id,tableName:str.nullable(),mode,lines:orderLine.omit({price:true,billed:true}).extend({options:capture.omit({price:true}).array()}).array()})
const billItem = z.object({id,name:str,price:money,tax:money,discount:money,total:money})
export const restaurantBill = z.object({id,sessionId:id,saleId:id,invoice:str, subtotal:money, discount:money,tax:money,total:money,
  paid:money,due:money,change:money,items:billItem.array(),payments:z.object({amount:money,at:str}).array()})
const dashboard = z.object({activeSessions:z.number(),orders:z.number(),unpaidBills:z.number(),collected:money,
  dineIn:money,takeaway:money,lowStock:z.number(),diningMinutes:z.number().nullable(),prepMinutes:z.number().nullable(),
  servedMinutes:z.number().nullable(),waste:z.number(),items:z.object({name:str,units:z.number(),sales:money}).array()})
export type RestaurantMenu = z.infer<typeof menuData>
export type RestaurantStock = z.infer<typeof stockData>
export type RestaurantRoom = z.infer<typeof room>
export type RestaurantOrder = z.infer<typeof order>
export type RestaurantTicket = z.infer<typeof ticket>
export type RestaurantBill = z.infer<typeof restaurantBill>
export type RestaurantDashboard = z.infer<typeof dashboard>

// Phase 6 digital twin. Logical floor-plan coordinates in centimetres: origin top-left, x right, y down,
// element (x,y) is the centre, rotation is clockwise degrees about the centre. Never camera-image space.
const coordinate = z.number().min(0).max(100000).refine(v => Math.round(v * 100) / 100 === v)
const elementTypes = ['table','chair','bench','wall','partition','door','entrance','exit','zone','service','kitchen','restricted','waiting','decor'] as const
export const layoutElement = strict({id:z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), type:z.enum(elementTypes), tableId:id.optional(), zoneId:id.optional(),
  x:coordinate, y:coordinate, w:coordinate.positive(), h:coordinate.positive(), rotation:z.number().min(0).lt(360).refine(v => Math.round(v * 100) / 100 === v),
  shape:z.enum(['rect','round']), label:text(60).optional(), source:z.enum(['measured','estimated','manual']), overlap:boolean.optional(),
  points:z.tuple([coordinate, coordinate]).array().min(3).max(64).optional()})
export const layoutDocument = strict({width:coordinate.min(100), height:coordinate.min(100), unit:z.literal('cm'), grid:z.number().int().min(1).max(500),
  scale:strict({source:z.enum(['measured','estimated','manual']), note:text(240)}), elements:layoutElement.array().max(1500)})
export type LayoutDocument = z.infer<typeof layoutDocument>
const issue = z.object({element:str.nullable(), code:str, message:str})
const floorRow = z.object({id, name:str, sort:z.number().int(), active:boolean})
const zoneRow = z.object({id, floorId:id, name:str, kind:str, active:boolean})
const versionRow = z.object({id, version:id, publishedAt:str, restoredFrom:id.nullable(), digest:str})
const liveTable = z.object({id, name:str, capacity:integer(100), kind:tableKind, accessible:boolean, zoneId:id.nullable(), active:boolean,
  readiness:z.enum(['ready','dirty','cleaning']), occupancy:z.enum(['occupied','vacant']), sessionId:id.nullable(), guests:z.number().int().nullable(),
  waiterId:id.nullable(), openedAt:str.nullable(), departedAt:str.nullable(),
  items:z.object({draft:z.number(), kitchen:z.number(), ready:z.number(), collected:z.number(), served:z.number()}),
  billing:z.object({unbilled:z.number(), pending:z.number(), settled:z.number()}), lastChange:str.nullable(),
  claimedNow:boolean, next:z.object({code:str, start:str, party:z.number().int(), state:str}).nullable(), blocked:boolean, source:z.literal('staff'), verification:z.literal('staff-recorded')})
const twin = z.object({asOf:str, floors:floorRow.array(), zones:zoneRow.array(), tables:liveTable.array(),
  layouts:z.object({floorId:id, revision:z.number().int(), draft:layoutDocument.nullable(), published:versionRow.extend({document:layoutDocument}).nullable()}).array(),
  combinations:z.object({id, name:str, capacity:z.number().int(), active:boolean, setupMinutes:z.number().int(), notes:str, tables:id.array()}).array(),
  adjacency:z.object({a:id, b:id}).array()})
export type RestaurantTwin = z.infer<typeof twin>
// Phase 7 reservations. Local times are branch wall-clock 'YYYY-MM-DDTHH:mm'; an explicit offset is required only
// for the repeated hour at a daylight-saving fall-back. All stored instants are UTC timestamptz; intervals are [start,end).
const localStart = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/)
const offset = z.string().regex(/^[+-](0\d|1[0-4]):[0-5]\d$/)
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{6,24}$/)
const email = z.string().trim().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)
const guest = strict({name, phone, email:email.or(z.literal('')).optional()})
const minutes = z.number().int().min(15).max(600)
const want = {party:integer(200), accessible:boolean, zoneId:id.nullable().optional(), kind:tableKind.nullable().optional(), minutes:minutes.optional()}
const manual = strict({tables:id.array().min(1).max(8), reason})
const reservationState = z.enum(['held','confirmed','arrived','seated','completed','cancelled','expired','no_show'])
const allocation = z.object({tables:id.array(), names:str.array(), combinationId:id.nullable(), capacity:z.number().int(), score:z.number(), reasons:str.array()})
const availability = z.object({day:str, timeZone:str, policyRevision:z.number().int(), closed:str.nullable(), considered:z.number().int(),
  elapsedMs:z.number(), truncated:boolean, slots:z.object({start:str, local:str, options:allocation.array()}).array()})
const alternative = z.object({start:str, local:str})
const booked = z.discriminatedUnion('outcome', [
  z.object({outcome:z.enum(['held','confirmed']), id, code:str, version:z.number().int(), start:str, end:str, expiresAt:str.nullable(), tables:id.array(), names:str.array()}),
  z.object({outcome:z.literal('unavailable'), reason:str, alternatives:alternative.array(), waitlist:boolean})])
const reservationRow = z.object({id, code:str, state:reservationState, version:z.number().int(), party:z.number().int(), start:str, end:str, local:str,
  guestName:str, phone:str, email:str, notes:str, occasion:str, accessible:boolean, zoneId:id.nullable(), kind:str.nullable(), source:str,
  tables:id.array(), names:str.array(), combinationId:id.nullable(), sessionId:id.nullable(), holdExpiresAt:str.nullable(), late:boolean, overstay:boolean})
const reservationDetail = reservationRow.extend({history:z.object({from:str.nullable(), to:str, at:str, reason:str, channel:boolean}).array(),
  decision:z.object({mode:str, chosen:z.unknown(), candidates:z.unknown(), considered:z.number().int(), elapsedMs:z.number(), truncated:boolean}).nullable()})
const policyFields = {slotMinutes:z.union([z.literal(5),z.literal(10),z.literal(15),z.literal(20),z.literal(30),z.literal(60)]),
  defaultMinutes:minutes.max(480), largeParty:z.number().int().min(2).max(200), largeMinutes:minutes, bufferMinutes:z.number().int().min(0).max(120),
  holdMinutes:z.number().int().min(1).max(60), horizonDays:z.number().int().min(1).max(365), noticeMinutes:z.number().int().min(0).max(2880),
  lateMinutes:z.number().int().min(0).max(240), noShowMinutes:z.number().int().min(5).max(480), protectMinutes:z.number().int().min(0).max(480),
  offerMinutes:z.number().int().min(1).max(60), maxParty:integer(200), channelParty:integer(200),
  weights:strict({waste:z.number().int().min(0).max(100), tables:z.number().int().min(0).max(100), setup:z.number().int().min(0).max(100),
    zone:z.number().int().min(0).max(100), kind:z.number().int().min(0).max(100), scarce:z.number().int().min(0).max(100)})}
const hoursRow = strict({weekday:z.number().int().min(0).max(6), opens:time, closes:time})
const calendarRow = z.object({day:str, closed:boolean, opens:str.nullable(), closes:str.nullable(), reason:str})
const waitRow = z.object({id, party:z.number().int(), guestName:str, phone:str, notes:str, accessible:boolean, zoneId:id.nullable(), state:str,
  joinedAt:str, waited:z.number().int(), quoteMin:z.number().int(), quoteMax:z.number().int(), offers:z.number().int(), position:z.number().int().nullable(),
  reservationId:id.nullable(), offerExpiresAt:str.nullable(), tables:str.array(), source:str})
const guestView = z.object({code:str, state:reservationState, start:str, local:str, party:z.number().int(), name:str})
export type RestaurantAvailability = z.infer<typeof availability>
export type RestaurantReservation = z.infer<typeof reservationRow>
export type RestaurantBooked = z.infer<typeof booked>
export const restaurantGrants = ['restaurant.view','restaurant.configure','menu.manage','recipe.manage','ingredient.manage',
  'ingredient.adjust','ingredient.waste','dining.manage','dining.clean','order.write','order.cancel',
  'kitchen.work','delivery.confirm','delivery.correct','bill.issue','bill.split','bill.pay','restaurant.report',
  'layout.edit','layout.publish','reservation.view','reservation.manage','reservation.configure','reservation.contact','booking.channel','guest.retention'] as const

function route<I extends z.ZodObject, O extends z.ZodType>(method:'POST'|'GET'|'PUT', path:string, permission:typeof restaurantGrants[number], input:I, output:O) {
  return {method,path:'/v1/branches/local/restaurant'+path,permission,input,output:z.object({success:z.literal(true),data:output})}
}
const none = strict({})
const byId = strict({id})
export const restaurantRoutes = {
  REST_CONFIG: route('GET','/settings','restaurant.view',none,config),
  REST_CONFIGURE: route('PUT','/settings','restaurant.configure',config,saved),
  REST_MENU: route('GET','/menus','restaurant.view',none,menuData),
  REST_MENU_SAVE: route('PUT','/menus','menu.manage',menu,saved),
  REST_CATEGORY_SAVE: route('PUT','/categories','menu.manage',category,saved),
  REST_ITEM_SAVE: route('PUT','/items','menu.manage',item,saved),
  REST_GROUP_SAVE: route('PUT','/modifier-groups','menu.manage',group,saved),
  REST_OPTION_SAVE: route('PUT','/modifier-options','menu.manage',option,saved),
  REST_STATION_SAVE: route('PUT','/stations','restaurant.configure',station,saved),
  REST_STOCK: route('GET','/ingredients','ingredient.manage',none,stockData),
  REST_INGREDIENT_SAVE: route('PUT','/ingredients','ingredient.manage',ingredient,saved),
  REST_STOCK_MOVE: route('POST','/ingredient-movements','ingredient.adjust',
    strict({id,kind:z.enum(['receipt','adjustment']),amount:quantity,unit:z.enum(['stock','purchase']),reason}),saved),
  REST_WASTE: route('POST','/waste','ingredient.waste',strict({id,amount:quantity.positive(),reason}),saved),
  REST_RECIPE: route('GET','/items/:id/recipes','recipe.manage',byId,z.object({cost:money,versions:z.object({id,version:id,yieldCount:integer(10000),
    createdAt:str,ingredients:recipe.shape.ingredients}).array()})),
  REST_RECIPE_SAVE: route('POST','/recipes','recipe.manage',recipe,saved),
  REST_ROOM: route('GET','/room','restaurant.view',none,room),
  REST_TABLE_SAVE: route('PUT','/tables','restaurant.configure',table,saved),
  REST_CLEAN: route('POST','/tables/:id/cleaning','dining.clean',strict({id,stage:z.enum(['cleaning','ready'])}),saved),
  REST_SESSION_OPEN: route('POST','/sessions','dining.manage',strict({mode,guests:integer(100),tableId:optionalId,waiterId:optionalId}),saved),
  REST_SESSION_SEAT: route('POST','/sessions/:id/seating','dining.manage',strict({id,tableId:id,guests:integer(100),reason}),saved),
  REST_SESSION_ASSIGN: route('POST','/sessions/:id/assignment','dining.manage',strict({id,waiterId:id.nullable(),reason}),saved),
  REST_SERVICE: route('POST','/sessions/:id/service','order.write',strict({id,kind:z.enum(['assistance','bill_requested']),reason}),saved),
  REST_SESSION_DEPART: route('POST','/sessions/:id/departure','dining.manage',byId,saved),
  REST_SESSION_CLOSE: route('POST','/sessions/:id/close','dining.manage',byId,saved),
  REST_ORDERS: route('GET','/sessions/:id/orders','restaurant.view',byId,order.array()),
  REST_ORDER_CREATE: route('POST','/orders','order.write',strict({sessionId:id,lines:orderInput.array().min(1).max(40)}),saved),
  REST_ORDER_ADD: route('POST','/orders/:id/items','order.write',strict({id,lines:orderInput.array().min(1).max(40)}),saved),
  REST_ORDER_SUBMIT: route('POST','/orders/:id/submit','order.write',byId,saved),
  REST_ITEM_CANCEL: route('POST','/order-items/:id/cancel','order.cancel',strict({id,reason}),saved),
  REST_KITCHEN: route('GET','/kitchen','kitchen.work',none,ticket.array()),
  REST_KITCHEN_STEP: route('POST','/kitchen/items/:id/state','kitchen.work',strict({id,stage:z.enum(['accepted','preparing','ready'])}),saved),
  REST_DELIVERY: route('POST','/order-items/:id/delivery','delivery.confirm',strict({id,stage:z.enum(['collected','served'])}),saved),
  REST_DELIVERY_CORRECT: route('POST','/order-items/:id/delivery-correction','delivery.correct',strict({id,reason}),saved),
  REST_BILLS: route('GET','/sessions/:id/bills','restaurant.view',byId,restaurantBill.array()),
  REST_BILL_QUOTE: route('POST','/sessions/:id/bill-quote','bill.issue',strict({id,lines:id.array().min(1).max(200).optional(),discount:percentage.optional()}),
    z.object({subtotal:money,discount:money,tax:money,total:money,items:billItem.array()})),
  REST_BILL_ISSUE: route('POST','/sessions/:id/bills','bill.issue',strict({id,lines:id.array().min(1).max(200).optional(),discount:percentage.optional(),expectedTotal:money.optional()}),saved),
  REST_PAYMENT: route('POST','/bills/:id/payments','bill.pay',strict({id,tender:money.positive(),expectedDue:money.positive()}),restaurantBill),
  REST_REPORT: route('GET','/report','restaurant.report',none,dashboard),
  REST_TWIN: route('GET','/twin','restaurant.view',none,twin),
  REST_FLOOR_SAVE: route('PUT','/floors','layout.edit',strict({id:optionalId,name,active:boolean,sort:z.number().int().min(0).max(1000)}),saved),
  REST_ZONE_SAVE: route('PUT','/zones','layout.edit',strict({id:optionalId,floorId:id,name,active:boolean,
    kind:z.enum(['dining','bar','outdoor','private','waiting','service','kitchen','restricted','entrance'])}),saved),
  REST_LAYOUT_DRAFT: route('PUT','/floors/:id/draft','layout.edit',strict({id,revision:z.number().int().min(0).max(2147483647),document:layoutDocument}),
    z.object({id,revision:id,issues:issue.array()})),
  REST_LAYOUT_PUBLISH: route('POST','/floors/:id/publish','layout.publish',strict({id,revision:id}),z.object({id,version:id})),
  REST_LAYOUT_VERSIONS: route('GET','/floors/:id/versions','layout.edit',byId,versionRow.array()),
  REST_LAYOUT_RESTORE: route('POST','/floors/:id/restore','layout.publish',strict({id,version:id,revision:z.number().int().min(0),reason}),z.object({id,version:id})),
  REST_COMBINATION_SAVE: route('PUT','/combinations','layout.publish',strict({id:optionalId,name,capacity:z.number().int().min(2).max(200),active:boolean,
    setupMinutes:z.number().int().min(0).max(240),notes:comment,tables:id.array().min(2).max(8)}),saved),
  REST_ADJACENCY_SAVE: route('PUT','/adjacency','layout.publish',strict({a:id,b:id,adjacent:boolean}),z.object({a:id,b:id})),
  REST_TABLE_SERVICE: route('POST','/tables/:id/service','dining.manage',strict({id,active:boolean,reason}),saved),
  REST_BOOKING_SETUP: route('GET','/booking','reservation.view',none,z.object({timeZone:str, policy:z.object({revision:z.number().int(),...policyFields}),
    hours:hoursRow.array(), calendar:calendarRow.array()})),
  REST_BOOKING_POLICY_SAVE: route('PUT','/booking/policy','reservation.configure',strict({revision:z.number().int().min(1),...policyFields}),z.object({revision:z.number().int()})),
  REST_HOURS_SAVE: route('PUT','/booking/hours','reservation.configure',strict({hours:hoursRow.array().max(28)}),z.object({count:z.number().int()})),
  REST_CALENDAR_SAVE: route('PUT','/booking/calendar','reservation.configure',strict({day,closed:boolean,opens:time.nullable(),closes:time.nullable(),reason,remove:boolean}),
    z.object({day:str})),
  REST_TABLE_BLOCK: route('POST','/tables/:id/blocks','reservation.configure',strict({id,start:localStart,end:localStart,reason}),saved),
  REST_AVAILABILITY: route('POST','/availability','reservation.view',strict({day,...want}),availability),
  REST_RESERVATIONS: route('GET','/reservations','reservation.view',strict({day}),z.object({day:str, reservations:reservationRow.array()})),
  REST_RESERVATION: route('GET','/reservations/:id','reservation.view',byId,reservationDetail),
  REST_RESERVATION_BOOK: route('POST','/reservations','reservation.manage',strict({start:localStart,offset:offset.optional(),...want,guest,notes:comment,
    occasion:text(60),source:z.enum(['staff','phone','walk_in']),hold:boolean,manual:manual.optional()}),booked),
  REST_RESERVATION_CONFIRM: route('POST','/reservations/:id/confirm','reservation.manage',strict({id,version:z.number().int().min(1)}),saved),
  REST_RESERVATION_MODIFY: route('PUT','/reservations/:id','reservation.manage',strict({id,version:z.number().int().min(1),start:localStart,offset:offset.optional(),
    ...want,guest:guest.optional(),notes:comment,occasion:text(60),manual:manual.optional(),reason}),booked),
  REST_RESERVATION_CANCEL: route('POST','/reservations/:id/cancel','reservation.manage',strict({id,version:z.number().int().min(1),reason}),saved),
  REST_RESERVATION_ARRIVE: route('POST','/reservations/:id/arrive','reservation.manage',byId,z.object({id,late:boolean,minutesLate:z.number().int()})),
  REST_RESERVATION_SEAT: route('POST','/reservations/:id/seat','reservation.manage',strict({id,waiterId:id.nullable().optional(),manual:manual.optional()}),
    z.object({id,sessionId:id})),
  REST_RESERVATION_NO_SHOW: route('POST','/reservations/:id/no-show','reservation.manage',strict({id,reason}),saved),
  REST_WAITLIST: route('GET','/waitlist','reservation.view',none,waitRow.array()),
  REST_WAITLIST_JOIN: route('POST','/waitlist','reservation.manage',strict({party:integer(200),guest:strict({name,phone:phone.or(z.literal(''))}),accessible:boolean,
    zoneId:id.nullable().optional(),notes:comment}),z.object({id,position:z.number().int(),quoteMin:z.number().int(),quoteMax:z.number().int()})),
  REST_WAITLIST_OFFER: route('POST','/waitlist/:id/offer','reservation.manage',strict({id,manual:manual.optional(),override:reason.optional()}),booked),
  REST_WAITLIST_ACCEPT: route('POST','/waitlist/:id/accept','reservation.manage',strict({id,waiterId:id.nullable().optional()}),z.object({id,sessionId:id})),
  REST_WAITLIST_END: route('POST','/waitlist/:id/end','reservation.manage',strict({id,outcome:z.enum(['declined','cancelled','left']),reason}),saved),
  REST_GUEST_AVAILABILITY: route('POST','/guest/availability','booking.channel',strict({day,party:integer(200),accessible:boolean}),
    z.object({day:str, timeZone:str, times:alternative.array()})),
  REST_GUEST_HOLD: route('POST','/guest/holds','booking.channel',strict({start:localStart,offset:offset.optional(),party:integer(200),accessible:boolean,guest,notes:comment}),
    z.discriminatedUnion('outcome',[z.object({outcome:z.literal('held'), code:str, reference:str.nullable(), expiresAt:str, start:str, local:str, party:z.number().int()}),
      z.object({outcome:z.literal('unavailable'), reason:str, alternatives:alternative.array(), waitlist:boolean})])),
  REST_GUEST_CONFIRM: route('POST','/guest/confirm','booking.channel',strict({reference:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}),guestView),
  REST_GUEST_LOOKUP: route('POST','/guest/lookup','booking.channel',strict({reference:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}),guestView),
  REST_GUEST_CANCEL: route('POST','/guest/cancel','booking.channel',strict({reference:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}),guestView),
  REST_GUEST_WAITLIST: route('POST','/guest/waitlist','booking.channel',strict({party:integer(200),accessible:boolean,guest:strict({name,phone})}),
    z.object({position:z.number().int(),quoteMin:z.number().int(),quoteMax:z.number().int()})),
  // Guest-data governance. Disabled by default; counts only, never contact data.
  REST_RETENTION: route('GET','/guest-data/retention','guest.retention',none,z.object({
    policy:z.object({revision:z.number().int(), enabled:boolean, reservationDays:z.number().int().nullable(), waitlistDays:z.number().int().nullable(),
      approval:str, updatedAt:str.nullable()}),
    eligible:z.object({reservations:z.number().int(), waitlist:z.number().int()}),
    anonymised:z.object({reservations:z.number().int(), waitlist:z.number().int()})})),
  REST_RETENTION_SAVE: route('PUT','/guest-data/retention','guest.retention',strict({revision:z.number().int().min(0), enabled:boolean,
    reservationDays:z.number().int().min(1).max(3650).nullable(), waitlistDays:z.number().int().min(1).max(3650).nullable(), approval:text(240)}),
    z.object({revision:z.number().int()})),
  REST_RETENTION_APPLY: route('POST','/guest-data/retention/apply','guest.retention',strict({revision:z.number().int().min(1), limit:z.number().int().min(1).max(500)}),
    z.object({reservations:z.number().int(), waitlist:z.number().int()})),
  REST_ERASE_GUEST: route('POST','/guest-data/erasures','guest.retention',strict({kind:z.enum(['reservation','waitlist']), id, reason:text(240).min(3)}),
    z.object({kind:str, id, anonymised:boolean}))
} as const
export type RestaurantOperation = keyof typeof restaurantRoutes
export type RestaurantInput<K extends RestaurantOperation> = z.input<typeof restaurantRoutes[K]['input']>
export const restaurantOperations = Object.keys(restaurantRoutes) as RestaurantOperation[]
// Read-only POST operations: bodies keep search criteria and guest references out of URLs and logs.
export const restaurantQueries:readonly RestaurantOperation[] = ['REST_BILL_QUOTE','REST_AVAILABILITY','REST_GUEST_AVAILABILITY','REST_GUEST_LOOKUP']
export const restaurantWrites = restaurantOperations.filter(op => restaurantRoutes[op].method !== 'GET' && !restaurantQueries.includes(op))
