import { useState } from 'react'
import type { AccessScope } from '../../../shared/types'
import type { RestaurantMenu, RestaurantStock, RestaurantRoom, RestaurantDashboard } from '../../../shared/restaurant'
import { Button, Dialog, Field } from '../../design/primitives'
import { Choose, EditorDialog, Resource, cash, choices, useCommands, useResource, useRevision, type Column } from './shared'
import type { RestaurantOperation } from '../../../shared/restaurant'

type Editing = {op:RestaurantOperation; title:string; columns:Column[]; record:Record<string,string|number|boolean|null>}
const can = (grants:string[], grant:string) => grants.includes(grant)

export function MenuManager({scope, grants}:{scope?:AccessScope; grants:string[]}) {
  const {revision, changed} = useRevision(scope)
  const menu = useResource<RestaurantMenu>('REST_MENU', revision)
  const stock = useResource<RestaurantStock>('REST_STOCK', revision, can(grants,'ingredient.manage') ? undefined : null)
  const commands = useCommands(changed)
  const [editing, edit] = useState<Editing>()
  const [recipeFor, setRecipe] = useState<RestaurantMenu['items'][number]>()
  const data = menu.data
  const manage = can(grants,'menu.manage')
  const ingredients = choices(stock.data?.ingredients ?? [])
  const menuColumns:Column[] = [{key:'name',label:'Name'},{key:'active',label:'Active',kind:'toggle'},
    {key:'starts',label:'Available from',kind:'time',optional:true},{key:'ends',label:'Available until',kind:'time',optional:true}]
  const itemColumns:Column[] = data ? [{key:'categoryId',label:'Category',kind:'select',options:choices(data.categories)},
    {key:'stationId',label:'Kitchen station',kind:'select',options:choices(data.stations)},{key:'name',label:'Name'},
    {key:'price',label:'Price',kind:'number',min:0.01,step:0.01},{key:'description',label:'Description',optional:true},
    {key:'serving',label:'Serving size',optional:true},{key:'dietary',label:'Dietary information (as verified)',optional:true},
    {key:'allergens',label:'Allergens (as verified)',optional:true},{key:'prep',label:'Preparation notes',optional:true},
    {key:'available',label:'Available',kind:'toggle'}] : []
  return <section className="rest-manage">
    <header className="rest-head"><div><p className="eyebrow">Menu engineering</p><h2>Menus, items and modifiers</h2></div>
      {manage && data && <div className="rest-actions">
        <Button variant="quiet" onClick={() => edit({op:'REST_MENU_SAVE', title:'New menu', columns:menuColumns, record:{name:'', active:true, starts:'', ends:''}})}>Menu</Button>
        <Button variant="quiet" disabled={!data.menus.length} onClick={() => edit({op:'REST_CATEGORY_SAVE', title:'New category', record:{name:'', active:true, menuId:data.menus[0]?.id ?? ''},
          columns:[{key:'menuId',label:'Menu',kind:'select',options:choices(data.menus)},{key:'name',label:'Name'},{key:'active',label:'Active',kind:'toggle'}]})}>Category</Button>
        {can(grants,'restaurant.configure') && <Button variant="quiet" onClick={() => edit({op:'REST_STATION_SAVE', title:'New kitchen station', record:{name:'', active:true},
          columns:[{key:'name',label:'Name'},{key:'active',label:'Active',kind:'toggle'}]})}>Station</Button>}
        <Button disabled={!data.categories.length || !data.stations.length} onClick={() => edit({op:'REST_ITEM_SAVE', title:'New menu item', columns:itemColumns,
          record:{categoryId:data.categories[0]?.id ?? '', stationId:data.stations[0]?.id ?? '', name:'', price:'', description:'', serving:'', dietary:'', allergens:'', prep:'', available:true}})}>Item</Button>
      </div>}
    </header>
    {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
    <Resource error={menu.error} loading={!data} retry={changed}>
      {data && <div className="rest-grid">
        <section className="panel"><h3>Menus</h3><ul className="rest-list">{data.menus.map(m => <li key={m.id}>
          <span><strong>{m.name}</strong> <small>{m.active ? 'Active' : 'Inactive'}{m.starts ? ` · ${m.starts}–${m.ends}` : ' · all day'}</small></span>
          {manage && <Button variant="quiet" onClick={() => edit({op:'REST_MENU_SAVE', title:'Edit menu', columns:menuColumns, record:{...m, starts:m.starts ?? '', ends:m.ends ?? ''}})}>Edit</Button>}</li>)}
          {!data.menus.length && <li className="empty">Create a menu first.</li>}</ul>
          <h3>Stations</h3><ul className="rest-list">{data.stations.map(s => <li key={s.id}><span>{s.name} <small>{s.active ? 'Active' : 'Inactive'}</small></span>
            {can(grants,'restaurant.configure') && <Button variant="quiet" onClick={() => edit({op:'REST_STATION_SAVE', title:'Edit station', record:{...s},
              columns:[{key:'name',label:'Name'},{key:'active',label:'Active',kind:'toggle'}]})}>Edit</Button>}</li>)}</ul>
        </section>
        <section className="panel rest-span"><h3>Items</h3>
          {data.categories.map(c => <div key={c.id} className="rest-category"><h4>{c.name} {!c.active && <small>(inactive)</small>}
            {manage && <Button variant="quiet" onClick={() => edit({op:'REST_CATEGORY_SAVE', title:'Edit category', record:{...c},
              columns:[{key:'menuId',label:'Menu',kind:'select',options:choices(data.menus)},{key:'name',label:'Name'},{key:'active',label:'Active',kind:'toggle'}]})}>Edit</Button>}</h4>
            <ul className="rest-list">{data.items.filter(i => i.categoryId === c.id).map(item => <li key={item.id}>
              <span><strong>{item.name}</strong> {cash(item.price)} <small>{item.station} · {item.orderable ? 'Orderable now' :
                !item.recipeId ? 'Needs a recipe' : !item.available ? 'Unavailable' : 'Not orderable (hours or stock)'}</small>
                {item.groups.map(g => <small key={g.id}>{g.name} ({g.min}–{g.max}): {g.options.map(o => o.name + (o.price ? ' +' + cash(o.price) : '')).join(', ') || 'no options'}</small>)}</span>
              <span className="rest-actions">
                {manage && <Button variant="quiet" onClick={() => edit({op:'REST_ITEM_SAVE', title:'Edit ' + item.name, columns:itemColumns,
                  record:{id:item.id, categoryId:item.categoryId, stationId:item.stationId, name:item.name, price:item.price, description:item.description,
                    serving:item.serving, dietary:item.dietary, allergens:item.allergens, prep:item.prep, available:item.available}})}>Edit</Button>}
                {manage && <Button variant="quiet" onClick={() => edit({op:'REST_GROUP_SAVE', title:'Modifier group for ' + item.name, record:{itemId:item.id, name:'', min:0, max:1},
                  columns:[{key:'itemId',label:'Item',kind:'number',readOnly:true},{key:'name',label:'Group name'},{key:'min',label:'Minimum picks',kind:'number',min:0,max:20},{key:'max',label:'Maximum picks',kind:'number',min:1,max:20}]})}>Modifier group</Button>}
                {manage && item.groups.length > 0 && <Button variant="quiet" onClick={() => edit({op:'REST_OPTION_SAVE', title:'Modifier option',
                  record:{groupId:item.groups[0].id, name:'', price:0, active:true, prep:'', ingredientId:'', delta:0, exclusion:''},
                  columns:[{key:'groupId',label:'Group',kind:'select',options:choices(item.groups)},{key:'name',label:'Name'},{key:'price',label:'Extra charge',kind:'number',min:0,step:0.01},
                    {key:'prep',label:'Kitchen note',optional:true},{key:'exclusion',label:'Exclusion tag (options sharing a tag cannot be combined)',optional:true},
                    {key:'ingredientId',label:'Adjusts ingredient',kind:'select',optional:true,empty:'None',options:ingredients},
                    {key:'delta',label:'Ingredient change per portion (base units, negative removes)',kind:'number',step:0.000001},
                    {key:'active',label:'Active',kind:'toggle'}]})}>Option</Button>}
                {can(grants,'recipe.manage') && <Button variant="quiet" onClick={() => setRecipe(item)}>Recipe</Button>}
              </span></li>)}</ul></div>)}
        </section>
      </div>}
    </Resource>
    {editing && <EditorDialog title={editing.title} columns={editing.columns} record={editing.record} busy={commands.busy} error={commands.error}
      close={() => edit(undefined)} save={async values => {if (await commands.run(editing.op, values)) edit(undefined)}}/>}
    {recipeFor && <RecipeEditor item={recipeFor} ingredients={stock.data?.ingredients ?? []} revision={revision} busy={commands.busy}
      close={() => setRecipe(undefined)} save={async input => {if (await commands.run('REST_RECIPE_SAVE', input)) setRecipe(undefined)}}/>}
  </section>
}

type Recipe = {cost:number; versions:{id:number; version:number; yieldCount:number; createdAt:string; ingredients:{ingredientId:number; amount:number}[]}[]}
function RecipeEditor({item, ingredients, revision, busy, close, save}:{item:RestaurantMenu['items'][number]; ingredients:RestaurantStock['ingredients'];
  revision:number; busy:boolean; close:()=>void; save:(input:Record<string,unknown>)=>void}) {
  const history = useResource<Recipe>('REST_RECIPE', revision, item.id)
  const latest = history.data?.versions[0]
  const [lines, setLines] = useState<{ingredientId:string; amount:string}[]>()
  const [yieldCount, setYield] = useState<string>()
  const rows = lines ?? latest?.ingredients.map(l => ({ingredientId:String(l.ingredientId), amount:String(l.amount)})) ?? [{ingredientId:'', amount:''}]
  const unit = (id:string) => ingredients.find(i => String(i.id) === id)?.unit ?? ''
  return <Dialog title={'Recipe for ' + item.name} close={() => !busy && close()}>
    <Resource error={history.error} loading={!history.data} retry={() => undefined}>
      <form className="rest-editor" onSubmit={e => {e.preventDefault(); save({itemId:item.id, yieldCount:Number(yieldCount ?? latest?.yieldCount ?? 1),
        ingredients:rows.map(r => ({ingredientId:Number(r.ingredientId), amount:Number(r.amount)}))})}}>
        <p className="rest-meta">{latest ? `Version ${latest.version}, cost ${cash(history.data!.cost)} per portion. Saving creates a new version; existing orders keep theirs.` : 'No recipe yet. Items need one to be orderable.'}</p>
        <Field label="Portions this recipe yields" type="number" min={1} max={10000} required value={yieldCount ?? latest?.yieldCount ?? 1} onChange={e => setYield(e.target.value)}/>
        {rows.map((row, i) => <div key={i} className="rest-row">
          <Choose label="Ingredient" value={row.ingredientId} required empty="Choose" options={choices(ingredients.filter(x => x.active))}
            change={v => setLines(rows.map((r, j) => j === i ? {...r, ingredientId:v} : r))}/>
          <Field label={'Amount ' + unit(row.ingredientId)} type="number" min={0.000001} step={0.000001} required value={row.amount}
            onChange={e => setLines(rows.map((r, j) => j === i ? {...r, amount:e.target.value} : r))}/>
          <Button variant="quiet" disabled={rows.length === 1} onClick={() => setLines(rows.filter((_, j) => j !== i))}>Remove</Button>
        </div>)}
        <Button variant="quiet" onClick={() => setLines([...rows, {ingredientId:'', amount:''}])}>Add ingredient</Button>
        <footer><Button variant="quiet" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" disabled={busy}>Save new version</Button></footer>
      </form>
    </Resource>
  </Dialog>
}

export function IngredientStock({scope, grants}:{scope?:AccessScope; grants:string[]}) {
  const {revision, changed} = useRevision(scope)
  const stock = useResource<RestaurantStock>('REST_STOCK', revision)
  const commands = useCommands(changed)
  const [editing, edit] = useState<Editing>()
  const columns:Column[] = [{key:'name',label:'Name'},{key:'category',label:'Category',optional:true},
    {key:'unit',label:'Base unit',kind:'select',options:[{value:'g',name:'grams'},{value:'ml',name:'millilitres'},{value:'each',name:'each'}]},
    {key:'purchaseUnit',label:'Purchase unit (e.g. kg, l, case)'},{key:'purchaseFactor',label:'Base units per purchase unit',kind:'number',min:0.000001,step:0.000001},
    {key:'cost',label:'Cost per base unit',kind:'number',min:0,step:0.01},{key:'minimum',label:'Low-stock threshold',kind:'number',min:0,step:0.000001},
    {key:'storage',label:'Storage',optional:true},{key:'active',label:'Active',kind:'toggle'}]
  const move = (kind:'receipt'|'adjustment'|'waste', i:RestaurantStock['ingredients'][number]) => edit({
    op:kind === 'waste' ? 'REST_WASTE' : 'REST_STOCK_MOVE', title:(kind === 'receipt' ? 'Receive ' : kind === 'waste' ? 'Record waste of ' : 'Adjust ') + i.name,
    record:{id:i.id, ...(kind === 'waste' ? {} : {kind, unit:kind === 'receipt' ? 'purchase' : 'stock'}), amount:'', reason:''},
    columns:[{key:'id',label:'Ingredient',kind:'number',readOnly:true},
      ...(kind === 'waste' ? [] : [{key:'unit',label:'Unit',kind:'select' as const,options:[{value:'purchase',name:i.purchaseUnit},{value:'stock',name:i.unit}]}]),
      {key:'amount',label:kind === 'adjustment' ? 'Change (negative to reduce)' : 'Quantity',kind:'number',step:0.000001},{key:'reason',label:'Reason'}]})
  return <section className="rest-manage">
    <header className="rest-head"><div><p className="eyebrow">Ingredient inventory</p><h2>Available, reserved and consumed</h2></div>
      <div className="rest-actions"><Button onClick={() => edit({op:'REST_INGREDIENT_SAVE', title:'New ingredient', columns,
        record:{name:'', category:'', unit:'g', purchaseUnit:'kg', purchaseFactor:1000, cost:0, minimum:0, storage:'', active:true}})}>Ingredient</Button></div></header>
    {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
    <Resource error={stock.error} loading={!stock.data} retry={changed}>
      <div className="scrolltable panel" tabIndex={0} role="region" aria-label="Ingredients"><table>
        <caption className="sr-only">Ingredient stock</caption>
        <thead><tr><th scope="col">Ingredient</th><th scope="col">On hand</th><th scope="col">Reserved</th><th scope="col">Available</th><th scope="col">Threshold</th><th scope="col">Cost</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{stock.data?.ingredients.map(i => {
          const available = Math.round((i.onHand - i.reserved) * 1e6) / 1e6
          return <tr key={i.id} data-low={i.active && available <= i.minimum || undefined}>
            <th scope="row">{i.name} <small>{i.active ? i.category : 'Inactive'}</small></th><td>{i.onHand} {i.unit}</td><td>{i.reserved} {i.unit}</td>
            <td>{available} {i.unit}{i.active && available <= i.minimum ? ' · low' : ''}</td><td>{i.minimum}</td><td>{cash(i.cost)}/{i.unit}</td>
            <td className="rest-actions">
              <Button variant="quiet" onClick={() => edit({op:'REST_INGREDIENT_SAVE', title:'Edit ' + i.name, columns, record:{id:i.id, name:i.name, category:i.category, unit:i.unit,
                purchaseUnit:i.purchaseUnit, purchaseFactor:i.purchaseFactor, cost:i.cost, minimum:i.minimum, storage:i.storage, active:i.active}})}>Edit</Button>
              {can(grants,'ingredient.adjust') && i.active && <Button variant="quiet" onClick={() => move('receipt', i)}>Receive</Button>}
              {can(grants,'ingredient.adjust') && i.active && <Button variant="quiet" onClick={() => move('adjustment', i)}>Adjust</Button>}
              {can(grants,'ingredient.waste') && i.active && <Button variant="danger" onClick={() => move('waste', i)}>Waste</Button>}
            </td></tr>
        })}</tbody></table>
        {!stock.data?.ingredients.length && <p className="empty">No ingredients recorded.</p>}</div>
      <section className="panel"><h3>Recent movements</h3><ul className="rest-list">{stock.data?.movements.slice(0, 40).map(m => {
        const name = stock.data!.ingredients.find(i => i.id === m.ingredientId)?.name
        return <li key={m.id}><span><strong>{m.kind.replace('_', ' ')}</strong> {name} {m.amount > 0 ? '+' : ''}{m.amount}</span>
          <small>{new Date(m.at).toLocaleString([], {timeZone:scope?.zone})} · on hand {m.onHand}, reserved {m.reserved}{m.reason ? ' · ' + m.reason : ''}</small></li>
      })}</ul></section>
    </Resource>
    {editing && <EditorDialog title={editing.title} columns={editing.columns} record={editing.record} busy={commands.busy} error={commands.error}
      close={() => edit(undefined)} save={async values => {
        const input=editing.op==='REST_STOCK_MOVE'?{...values,kind:editing.record.kind}:values
        if (await commands.run(editing.op, input)) edit(undefined)
      }}/>}
  </section>
}

export function RestaurantSetup({scope, grants}:{scope?:AccessScope; grants:string[]}) {
  const {revision, changed} = useRevision(scope)
  const room = useResource<RestaurantRoom>('REST_ROOM', revision)
  const config = useResource<{modes:string[]; hours:string}>('REST_CONFIG', revision)
  const report = useResource<RestaurantDashboard>('REST_REPORT', revision, can(grants,'restaurant.report') ? undefined : null)
  const commands = useCommands(changed)
  const [editing, edit] = useState<Editing>()
  const configure = can(grants,'restaurant.configure')
  const tableColumns:Column[] = [{key:'name',label:'Name'},{key:'capacity',label:'Approved seats',kind:'number',min:1,max:100},{key:'active',label:'In service',kind:'toggle'}]
  const r = report.data
  return <section className="rest-manage">
    <header className="rest-head"><div><p className="eyebrow">Restaurant</p><h2>Performance and configuration</h2></div></header>
    {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
    {r && <div className="rest-metrics" aria-label="Recorded restaurant totals">
      {([['Collected (all time)', cash(r.collected)], ['Dine-in settled (all time)', cash(r.dineIn)], ['Takeaway settled (all time)', cash(r.takeaway)], ['Open parties', r.activeSessions],
        ['Unpaid bills', r.unpaidBills], ['Low-stock ingredients', r.lowStock], ['Avg prep (min)', r.prepMinutes ?? '—'], ['Avg dining (min)', r.diningMinutes ?? '—'],
        ['Waste records', r.waste]] as const).map(([k, v]) => <div key={k} className="metric"><div>{k}</div><strong>{v}</strong></div>)}</div>}
    {report.error && <p role="alert">{report.error}</p>}
    {r && r.items.length > 0 && <section className="panel"><h3>Settled items</h3><ul className="rest-list">{r.items.map(i =>
      <li key={i.name}><span>{i.name}</span><span>{i.units} · {cash(i.sales)}</span></li>)}</ul></section>}
    <div className="rest-grid">
      <section className="panel"><h3>Service settings</h3>
        <Resource error={config.error} loading={!config.data} retry={changed}>
          {config.data && <form className="rest-editor" onSubmit={e => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            void commands.run('REST_CONFIGURE', {modes:form.getAll('modes'), hours:String(form.get('hours') ?? '')})
          }}>
            <fieldset disabled={!configure}><legend>Service modes</legend>
              {['dine-in','takeaway'].map(m => <label key={m} className="rest-check"><input type="checkbox" name="modes" value={m} defaultChecked={config.data!.modes.includes(m)}/>{m}</label>)}
              <Field label="Opening hours (shown to staff)" name="hours" maxLength={240} defaultValue={config.data.hours}/>
            </fieldset>
            {configure && <footer><Button type="submit" disabled={commands.busy}>Save settings</Button></footer>}
          </form>}
        </Resource>
      </section>
      <section className="panel"><h3>Tables</h3>
        {configure && <Button onClick={() => edit({op:'REST_TABLE_SAVE', title:'New table', columns:tableColumns, record:{name:'', capacity:4, active:true}})}>Add table</Button>}
        <ul className="rest-list">{room.data?.tables.map(t => <li key={t.id}><span><strong>{t.name}</strong> <small>{t.capacity} seats · {t.active ? t.readiness : 'out of service'}</small></span>
          {configure && <Button variant="quiet" onClick={() => edit({op:'REST_TABLE_SAVE', title:'Edit ' + t.name, columns:tableColumns, record:{id:t.id, name:t.name, capacity:t.capacity, active:t.active}})}>Edit</Button>}</li>)}</ul>
      </section>
    </div>
    {editing && <EditorDialog title={editing.title} columns={editing.columns} record={editing.record} busy={commands.busy} error={commands.error}
      close={() => edit(undefined)} save={async values => {if (await commands.run(editing.op, values)) edit(undefined)}}/>}
  </section>
}
