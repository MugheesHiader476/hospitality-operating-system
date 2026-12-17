import { cents } from '../../shared/money'
import type { Db } from '../database/database'
import type { RestaurantInput as Input, RestaurantOperation } from '../contracts/restaurant'
import { conflict, fact, invalid, missing, requireGrant, save, stockShortage, type RestaurantContext } from './support'

const effectiveMenu = `m.active AND c.active AND i.available AND s.active AND
  (m.starts IS NULL OR CASE WHEN m.starts<m.ends THEN localtime>=m.starts AND localtime<m.ends
  ELSE localtime>=m.starts OR localtime<m.ends END)`

export async function menus(tx: Db, ctx: RestaurantContext) {
  const manages = ['menu.manage','recipe.manage','restaurant.configure'].some(grant=>ctx.grants.includes(grant))
  return {
    menus:await tx.all(`SELECT id,name,active,to_char(starts,'HH24:MI') AS starts,to_char(ends,'HH24:MI') AS ends
      FROM rest_menus WHERE active OR $1 ORDER BY name LIMIT 200`,[manages]),
    categories:await tx.all('SELECT id,menu_id AS "menuId",name,active FROM rest_categories WHERE active OR $1 ORDER BY name LIMIT 500',[manages]),
    stations:await tx.all('SELECT id,name,active FROM rest_stations WHERE active OR $1 ORDER BY name LIMIT 100',[manages]),
    items:await tx.all(`SELECT i.id,i.revision,i.category_id AS "categoryId",i.station_id AS "stationId",i.name,i.description,i.serving,i.dietary,
      i.allergens,i.prep,i.available,c.name AS category,s.name AS station,i.price/100.0 AS price,r.id AS "recipeId",
      (${effectiveMenu} AND r.id IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM rest_recipe_lines rl JOIN rest_ingredients ing ON ing.id=rl.ingredient_id
        WHERE rl.recipe_id=r.id AND (NOT ing.active OR ing.on_hand-ing.reserved<ceil(rl.amount/r.yield_count*1000000)/1000000)
      )) AS orderable,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id',g.id,'itemId',i.id,'name',g.name,'min',g.min_picks,'max',g.max_picks,
        'options',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.id,'groupId',g.id,'name',o.name,
          'price',o.price/100.0,'active',o.active,'prep',o.prep,'exclusion',o.exclusion) ORDER BY o.id)
          FROM rest_modifier_options o WHERE o.group_id=g.id AND (o.active OR $1)),'[]')) ORDER BY g.id)
        FROM rest_modifier_groups g WHERE g.item_id=i.id),'[]') AS groups
      FROM rest_items i JOIN rest_categories c ON c.id=i.category_id JOIN rest_menus m ON m.id=c.menu_id
      JOIN rest_stations s ON s.id=i.station_id LEFT JOIN LATERAL
        (SELECT id,yield_count FROM rest_recipes WHERE item_id=i.id ORDER BY version DESC LIMIT 1) r ON true
      WHERE $1 OR (${effectiveMenu}) ORDER BY c.name,i.name LIMIT 1000`,[manages])
  }
}

type CatalogWrite = Extract<RestaurantOperation,'REST_MENU_SAVE'|'REST_CATEGORY_SAVE'|'REST_STATION_SAVE'|'REST_ITEM_SAVE'|
  'REST_GROUP_SAVE'|'REST_OPTION_SAVE'|'REST_INGREDIENT_SAVE'|'REST_RECIPE_SAVE'>
type CatalogInput<K extends CatalogWrite> = Input<K>
async function bump(tx: Db, itemId: number) {
  if (!(await tx.run('UPDATE rest_items SET revision=revision+1 WHERE id=$1',[itemId])).rowCount) throw missing()
}
export const catalogWriters = {
  async REST_MENU_SAVE(tx:Db, p:CatalogInput<'REST_MENU_SAVE'>, ctx:RestaurantContext){
    if ((p.starts===null)!==(p.ends===null) || (p.starts!==null && p.starts===p.ends)) throw invalid('Set both availability times or clear both.')
    const id=await save(tx,'rest_menus',p.id,[p.name,p.active,p.starts,p.ends])
    await fact(tx,ctx,'restaurant.menu_saved',id)
    return {id}
  },
  async REST_CATEGORY_SAVE(tx:Db, p:CatalogInput<'REST_CATEGORY_SAVE'>, ctx:RestaurantContext){
    const id=await save(tx,'rest_categories',p.id,[p.menuId,p.name,p.active])
    await fact(tx,ctx,'restaurant.category_saved',id)
    return {id}
  },
  async REST_STATION_SAVE(tx:Db, p:CatalogInput<'REST_STATION_SAVE'>, ctx:RestaurantContext){
    const id=await save(tx,'rest_stations',p.id,[p.name,p.active])
    await fact(tx,ctx,'restaurant.station_saved',id)
    return {id}
  },
  async REST_ITEM_SAVE(tx:Db, p:CatalogInput<'REST_ITEM_SAVE'>, ctx:RestaurantContext){
    const id=await save(tx,'rest_items',p.id,[p.categoryId,p.stationId,p.name,p.description,p.serving,p.dietary,p.allergens,p.prep,p.available,cents(p.price)])
    await fact(tx,ctx,'restaurant.item_saved',id)
    return {id}
  },
  async REST_GROUP_SAVE(tx:Db, p:CatalogInput<'REST_GROUP_SAVE'>, ctx:RestaurantContext){
    if (p.min>p.max) throw invalid('Maximum selections must be at least the minimum.')
    if (p.id && !(await tx.get('SELECT 1 FROM rest_modifier_groups WHERE id=$1 AND item_id=$2',[p.id,p.itemId]))) throw missing()
    const id=await save(tx,'rest_modifier_groups',p.id,[p.itemId,p.name,p.min,p.max])
    await bump(tx,p.itemId)
    await fact(tx,ctx,'restaurant.modifier_group_saved',id)
    return {id}
  },
  async REST_OPTION_SAVE(tx:Db, p:CatalogInput<'REST_OPTION_SAVE'>, ctx:RestaurantContext){
    if (p.delta!==0) requireGrant(ctx,'recipe.manage')
    if (!p.ingredientId && p.delta!==0) throw invalid('Select the ingredient adjusted by this option.')
    if (p.id) {
      const previous=await tx.get('SELECT delta FROM rest_modifier_options WHERE id=$1 AND group_id=$2',[p.id,p.groupId])
      if (!previous) throw missing()
      if (previous.delta!==0) requireGrant(ctx,'recipe.manage')
    }
    const group=await tx.get('SELECT item_id FROM rest_modifier_groups WHERE id=$1',[p.groupId])
    if (!group) throw missing()
    const id=await save(tx,'rest_modifier_options',p.id,[p.groupId,p.name,cents(p.price),p.active,p.prep,p.ingredientId,p.delta,p.exclusion])
    await bump(tx,group.item_id)
    await fact(tx,ctx,'restaurant.modifier_saved',id)
    return {id}
  },
  async REST_INGREDIENT_SAVE(tx:Db, p:CatalogInput<'REST_INGREDIENT_SAVE'>, ctx:RestaurantContext){
    const conversions:Record<string,{unit:string;factor:number}> = {
      g:{unit:'g',factor:1},kg:{unit:'g',factor:1000},ml:{unit:'ml',factor:1},l:{unit:'ml',factor:1000},each:{unit:'each',factor:1}
    }
    const standard=conversions[p.purchaseUnit.toLowerCase()]
    if (standard && (standard.unit!==p.unit || standard.factor!==p.purchaseFactor))
      throw invalid('Use the standard conversion for this purchase unit.')
    if (p.id && !(await tx.get('SELECT 1 FROM rest_ingredients WHERE id=$1 AND unit=$2',[p.id,p.unit])))
      throw invalid('The base unit is fixed after ingredient creation.')
    const id=await save(tx,'rest_ingredients',p.id,[p.name,p.category,p.unit,p.purchaseUnit,p.purchaseFactor,p.storage,p.active,cents(p.cost),p.minimum])
    await fact(tx,ctx,'restaurant.ingredient_saved',id)
    return {id}
  },
  async REST_RECIPE_SAVE(tx:Db, p:CatalogInput<'REST_RECIPE_SAVE'>, ctx:RestaurantContext){
    const ids=p.ingredients.map(line=>line.ingredientId)
    if (new Set(ids).size!==ids.length) throw invalid('Use one recipe line per ingredient.')
    if ((await tx.all('SELECT id FROM rest_ingredients WHERE active AND id=ANY($1::int[])',[ids])).length!==ids.length) throw missing()
    await bump(tx,p.itemId)
    const row=await tx.get(`INSERT INTO rest_recipes(item_id,version,yield_count,created_by)
      SELECT $1,coalesce(max(version),0)+1,$2,$3 FROM rest_recipes WHERE item_id=$1 RETURNING id`,
    [p.itemId,p.yieldCount,ctx.actor.userId])
    for (const line of p.ingredients) await tx.run('INSERT INTO rest_recipe_lines(recipe_id,ingredient_id,amount) VALUES($1,$2,$3)',[row!.id,line.ingredientId,line.amount])
    await fact(tx,ctx,'restaurant.recipe_version_created',row!.id)
    return {id:row!.id}
  }
}

export async function recipeHistory(tx:Db,id:number) {
  if (!await tx.get('SELECT 1 FROM rest_items WHERE id=$1',[id])) throw missing()
  const versions=await tx.all(`SELECT r.id,r.version,r.yield_count AS "yieldCount",r.created_at AS "createdAt",
    (SELECT jsonb_agg(jsonb_build_object('ingredientId',l.ingredient_id,'amount',l.amount) ORDER BY l.ingredient_id)
      FROM rest_recipe_lines l WHERE l.recipe_id=r.id) AS ingredients
    FROM rest_recipes r WHERE r.item_id=$1 ORDER BY r.version DESC LIMIT 50`,[id])
  const cost=await tx.get(`SELECT coalesce(round(sum(l.amount*i.cost)/nullif($2,0)),0)/100 AS cost FROM rest_recipe_lines l
    JOIN rest_ingredients i ON i.id=l.ingredient_id WHERE l.recipe_id=$1`,[versions[0]?.id??null,versions[0]?.yieldCount??1])
  return {versions, cost:cost!.cost}
}

export async function inventory(tx:Db) {
  return {
    ingredients:await tx.all(`SELECT id,name,category,unit,purchase_unit AS "purchaseUnit",purchase_factor AS "purchaseFactor",
      storage,active,cost/100.0 AS cost,minimum,on_hand AS "onHand",reserved FROM rest_ingredients ORDER BY name LIMIT 1000`),
    movements:await tx.all(`SELECT id,ingredient_id AS "ingredientId",line_id AS "lineId",kind,amount,on_hand AS "onHand",
      reserved,reason,at FROM rest_movements ORDER BY id DESC LIMIT 200`)
  }
}

export async function stockMove(tx:Db,ctx:RestaurantContext,id:number,kind:'receipt'|'adjustment'|'waste',amount:number,unit:'stock'|'purchase',reason:string) {
  if (!amount || (kind!=='adjustment' && amount<=0)) throw invalid('Enter a valid stock movement quantity.')
  const signed=kind==='waste'?-amount:amount
  const row=await tx.get(`WITH movement AS (
    SELECT id,$2::numeric*(CASE WHEN $3='purchase' THEN purchase_factor ELSE 1 END) AS delta
    FROM rest_ingredients WHERE id=$1 AND active
  ) UPDATE rest_ingredients i SET on_hand=i.on_hand+m.delta FROM movement m
    WHERE i.id=m.id AND m.delta=round(m.delta,6) AND i.on_hand+m.delta>=i.reserved
    RETURNING i.id,i.on_hand,i.reserved,m.delta`,[id,signed,unit])
  if (!row) {
    if (!await tx.get('SELECT 1 FROM rest_ingredients WHERE id=$1 AND active',[id])) throw missing()
    throw stockShortage()
  }
  const m=await tx.get(`INSERT INTO rest_movements(ingredient_id,kind,amount,on_hand,reserved,reason,actor)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[id,kind,row.delta,row.on_hand,row.reserved,reason,ctx.actor.userId])
  await fact(tx,ctx,kind==='receipt'?'restaurant.inventory_received':kind==='waste'?'restaurant.waste_recorded':'restaurant.inventory_adjusted',m!.id,reason)
  return {id:m!.id}
}

export async function currentItem(tx:Db,id:number) {
  const item=await tx.get(`SELECT i.*, r.id AS recipe_id,r.yield_count FROM rest_items i JOIN rest_categories c ON c.id=i.category_id
    JOIN rest_menus m ON m.id=c.menu_id JOIN rest_stations s ON s.id=i.station_id JOIN LATERAL
    (SELECT id,yield_count FROM rest_recipes WHERE item_id=i.id ORDER BY version DESC LIMIT 1) r ON true
    WHERE i.id=$1 AND ${effectiveMenu}`,[id])
  if (!item) throw conflict('Menu item is unavailable or has no active recipe.')
  return item
}
