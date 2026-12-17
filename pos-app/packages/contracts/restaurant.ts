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
const table = strict({...named,capacity:integer(100)})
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

export const restaurantGrants = ['restaurant.view','restaurant.configure','menu.manage','recipe.manage','ingredient.manage',
  'ingredient.adjust','ingredient.waste','dining.manage','dining.clean','order.write','order.cancel',
  'kitchen.work','delivery.confirm','delivery.correct','bill.issue','bill.split','bill.pay','restaurant.report'] as const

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
  REST_REPORT: route('GET','/report','restaurant.report',none,dashboard)
} as const
export type RestaurantOperation = keyof typeof restaurantRoutes
export type RestaurantInput<K extends RestaurantOperation> = z.input<typeof restaurantRoutes[K]['input']>
export const restaurantOperations = Object.keys(restaurantRoutes) as RestaurantOperation[]
export const restaurantWrites = restaurantOperations.filter(op => restaurantRoutes[op].method !== 'GET' && op!=='REST_BILL_QUOTE')
