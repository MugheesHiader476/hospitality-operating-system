import { useMemo, useState } from 'react'
import type { AccessScope } from '../../../shared/types'
import type { RestaurantBill, RestaurantMenu, RestaurantOrder, RestaurantRoom } from '../../../shared/restaurant'
import { Button, Confirm, Dialog, Field } from '../../design/primitives'
import { Choose, Resource, cash, choices, clock, useCommands, useResource, useRevision, type Commands } from './shared'

type Room = RestaurantRoom
type Session = Room['sessions'][number]
type Table = Room['tables'][number]
type Item = RestaurantMenu['items'][number]
type Line = RestaurantOrder['lines'][number]

const can = (grants:string[], grant:string) => grants.includes(grant)
const elapsed = (from:string) => Math.max(0, Math.round((Date.now() - new Date(from).getTime()) / 60000))

// Each readiness/occupancy state has a text label and glyph so status never relies on colour alone.
export function tableState(table:Table) {
  if (!table.active) return {tone:'unavailable', label:'Out of service', glyph:'■'}
  if (table.sessionId) return {tone:'occupied', label:'Occupied', glyph:'●'}
  if (table.readiness === 'dirty') return {tone:'dirty', label:'Needs cleaning', glyph:'▲'}
  if (table.readiness === 'cleaning') return {tone:'cleaning', label:'Cleaning', glyph:'◆'}
  return {tone:'available', label:'Ready', glyph:'○'}
}

export function ServiceFloor({scope, grants}:{scope?:AccessScope; grants:string[]}) {
  const {revision, changed} = useRevision(scope)
  const room = useResource<Room>('REST_ROOM', revision)
  const menu = useResource<RestaurantMenu>('REST_MENU', revision)
  const commands = useCommands(changed)
  const [selected, select] = useState<number>()
  const [opening, open] = useState<{tableId?:number}>()
  const sessions = room.data?.sessions ?? []
  const active = sessions.filter(s => !s.closedAt)
  const current = sessions.find(s => s.id === selected)
  return <section className="rest-floor">
    <div className="rest-column">
      <header className="rest-head"><div><p className="eyebrow">Dining room</p><h2>Tables</h2></div>
        {can(grants,'dining.manage') && <div className="rest-actions">
          <Button onClick={() => open({})}>Walk-in or takeaway</Button></div>}
      </header>
      {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
      <Resource error={room.error} loading={!room.data} retry={changed}>
        <ul className="rest-tables" aria-label="Tables">
          {room.data?.tables.map(table => {
            const state = tableState(table)
            const party = sessions.find(s => s.id === table.sessionId)
            return <li key={table.id} data-tone={state.tone}>
              <button aria-pressed={!!party && party.id === selected} onClick={() => party ? select(party.id) :
                table.active && table.readiness === 'ready' && can(grants,'dining.manage') ? open({tableId:table.id}) : undefined}>
                <strong>{table.name}</strong>
                <span className="rest-state"><span aria-hidden="true">{state.glyph}</span> {state.label}</span>
                <small>{party ? `${party.guests} of ${table.capacity} seats · ${elapsed(party.openedAt)} min` : `${table.capacity} seats`}</small>
              </button>
              {!party && table.active && table.readiness !== 'ready' && can(grants,'dining.clean') &&
                <Button variant="quiet" disabled={commands.busy} onClick={() => commands.run('REST_CLEAN',
                  {id:table.id, stage:table.readiness === 'dirty' ? 'cleaning' : 'ready'})}>
                  {table.readiness === 'dirty' ? 'Start cleaning' : 'Mark ready'}</Button>}
            </li>
          })}
          {!room.data?.tables.length && <li className="empty">No tables are configured for this branch.</li>}
        </ul>
        <h3 className="rest-sub">Open parties</h3>
        <ul className="rest-sessions" aria-label="Open parties">
          {active.map(s => <li key={s.id}><button aria-pressed={s.id === selected} onClick={() => select(s.id)}>
            <strong>{s.mode === 'takeaway' ? 'Takeaway #' + s.id : s.tableName ?? 'Unseated party #' + s.id}</strong>
            <span>{s.guests} guests · opened {clock(s.openedAt,scope?.zone)}{s.departedAt ? ' · departed' : ''}</span></button></li>)}
          {!active.length && <li className="empty">No open parties.</li>}
        </ul>
      </Resource>
    </div>
    <div className="rest-column wide">
      {current ? <SessionPanel timeZone={scope?.zone} key={current.id} session={current} room={room.data!} menu={menu.data} grants={grants}
        commands={commands} revision={revision}/> :
        <p className="empty rest-placeholder">Select an open party or a ready table.</p>}
    </div>
    {opening && <OpenSession tables={room.data?.tables ?? []} staff={room.data?.staff ?? []} tableId={opening.tableId}
      busy={commands.busy} close={() => open(undefined)} save={async input => {
        const result = await commands.run('REST_SESSION_OPEN', input)
        if (result) {open(undefined); select(result.id)}
      }}/>}
  </section>
}

function OpenSession({tables, staff, tableId, busy, close, save}:{tables:Table[]; staff:{id:number;name:string}[]; tableId?:number;
  busy:boolean; close:()=>void; save:(input:Record<string,unknown>)=>void}) {
  const [mode, setMode] = useState(tableId ? 'dine-in' : 'takeaway')
  const [guests, setGuests] = useState('2')
  const [table, setTable] = useState(tableId ? String(tableId) : '')
  const [waiter, setWaiter] = useState('')
  const ready = tables.filter(t => t.active && t.readiness === 'ready' && !t.sessionId)
  return <Dialog title="Open a party" close={() => !busy && close()}>
    <form className="rest-editor" onSubmit={e => {e.preventDefault(); save({mode, guests:Number(guests),
      ...(mode === 'dine-in' && table ? {tableId:Number(table)} : {}), ...(waiter ? {waiterId:Number(waiter)} : {})})}}>
      <Choose label="Service" value={mode} change={setMode} options={[{value:'dine-in',name:'Dine-in'},{value:'takeaway',name:'Takeaway'}]}/>
      <Field label="Guests" type="number" min={1} max={100} required value={guests} onChange={e => setGuests(e.target.value)}/>
      {mode === 'dine-in' && <Choose label="Table" value={table} change={setTable} empty="Seat later"
        options={ready.map(t => ({value:t.id, name:`${t.name} (${t.capacity} seats)`}))}/>}
      {staff.length > 0 && <Choose label="Waiter" value={waiter} change={setWaiter} empty="Unassigned" options={choices(staff)}/>}
      <footer><Button variant="quiet" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" disabled={busy}>Open</Button></footer>
    </form>
  </Dialog>
}

function SessionPanel({session, room, menu, grants, commands, revision,timeZone}:{timeZone?:string;session:Session; room:Room; menu?:RestaurantMenu;
  grants:string[]; commands:Commands; revision:number}) {
  const orders = useResource<RestaurantOrder[]>('REST_ORDERS', revision, session.id)
  const showBills = can(grants,'bill.issue') || can(grants,'bill.pay')
  const bills = useResource<RestaurantBill[]>('REST_BILLS', revision, showBills ? session.id : null)
  const [tab, setTab] = useState<'orders'|'bills'>('orders')
  const [composer, compose] = useState(false)
  const [seat, setSeat] = useState(false)
  const [confirm, setConfirm] = useState<'depart'|'close'>()
  const lines = (orders.data ?? []).flatMap(o => o.lines)
  const outstanding = lines.filter(l => !['served','cancelled'].includes(l.status)).length
  const waiter = room.staff.find(s => s.id === session.waiterId)?.name
  const closed = !!session.closedAt
  return <article className="rest-session" aria-label="Party details">
    <header className="rest-head">
      <div><p className="eyebrow">{session.mode === 'takeaway' ? 'Takeaway' : session.tableName ?? 'Not seated'} · party #{session.id}</p>
        <h2>{session.guests} guests</h2>
        <p className="rest-meta">Opened {clock(session.openedAt,timeZone)} · {elapsed(session.openedAt)} min{waiter ? ' · ' + waiter : ''}
          {session.departedAt ? ' · departed ' + clock(session.departedAt,timeZone) : ''}</p></div>
      {!closed && can(grants,'dining.manage') && <div className="rest-actions">
        {session.mode === 'dine-in' && !session.departedAt && <Button variant="quiet" onClick={() => setSeat(true)}>{session.tableId ? 'Transfer or guests' : 'Seat party'}</Button>}
        {!session.departedAt && <Button variant="quiet" disabled={commands.busy || outstanding > 0}
          title={outstanding ? 'Serve or cancel outstanding food first' : undefined} onClick={() => setConfirm('depart')}>Record departure</Button>}
        {session.departedAt && <Button disabled={commands.busy} onClick={() => setConfirm('close')}>Close session</Button>}
      </div>}
    </header>
    <div role="tablist" className="rest-tabs">
      <button role="tab" aria-selected={tab === 'orders'} onClick={() => setTab('orders')}>Orders</button>
      {showBills && <button role="tab" aria-selected={tab === 'bills'} onClick={() => setTab('bills')}>Bills</button>}
    </div>
    {tab === 'orders' ? <Resource error={orders.error} loading={!orders.data} retry={() => undefined}>
      {!closed && !session.departedAt && can(grants,'order.write') && <div className="rest-actions">
        <Button onClick={() => compose(true)} disabled={session.mode === 'dine-in' && !session.tableId}>New order</Button>
        <Button variant="quiet" disabled={commands.busy} onClick={() => commands.run('REST_SERVICE', {id:session.id, kind:'bill_requested', reason:'Guest asked for the bill'})}>Bill requested</Button>
        <Button variant="quiet" disabled={commands.busy} onClick={() => commands.run('REST_SERVICE', {id:session.id, kind:'assistance', reason:'Guest requested assistance'})}>Assistance</Button>
      </div>}
      {(orders.data ?? []).map(order => <OrderCard timeZone={timeZone} key={order.id} order={order} grants={grants} commands={commands} closed={closed}/>)}
      {!orders.data?.length && <p className="empty">No orders yet.</p>}
    </Resource> : <Bills session={session} bills={bills.data} error={bills.error} lines={lines} grants={grants} commands={commands}/>}
    {composer && menu && <Composer menu={menu} busy={commands.busy} close={() => compose(false)} save={async lines => {
      if (await commands.run('REST_ORDER_CREATE', {sessionId:session.id, lines})) compose(false)}}/>}
    {seat && <SeatParty session={session} tables={room.tables} busy={commands.busy} close={() => setSeat(false)} save={async input => {
      if (await commands.run('REST_SESSION_SEAT', {id:session.id, ...input})) setSeat(false)}}/>}
    {confirm && <Confirm title={confirm === 'depart' ? 'Record departure' : 'Close session'}
      action={confirm === 'depart' ? 'Guests have left' : 'Close'} cancel={() => setConfirm(undefined)}
      confirm={async () => {await commands.run(confirm === 'depart' ? 'REST_SESSION_DEPART' : 'REST_SESSION_CLOSE', {id:session.id}); setConfirm(undefined)}}>
      {confirm === 'depart' ? 'This frees the table for cleaning. It does not settle bills.' : 'Every non-cancelled item must be on a settled bill.'}
    </Confirm>}
  </article>
}

function SeatParty({session, tables, busy, close, save}:{session:Session; tables:Table[]; busy:boolean; close:()=>void;
  save:(input:{tableId:number;guests:number;reason:string})=>void}) {
  const [table, setTable] = useState(String(session.tableId ?? ''))
  const [guests, setGuests] = useState(String(session.guests))
  const [reason, setReason] = useState(session.tableId ? '' : 'Seated')
  const options = tables.filter(t => t.active && (t.id === session.tableId || (t.readiness === 'ready' && !t.sessionId)))
  return <Dialog title={session.tableId ? 'Transfer table or change guests' : 'Seat party'} close={() => !busy && close()}>
    <form className="rest-editor" onSubmit={e => {e.preventDefault(); save({tableId:Number(table), guests:Number(guests), reason})}}>
      <Choose label="Table" value={table} change={setTable} required options={options.map(t => ({value:t.id, name:`${t.name} (${t.capacity} seats)`}))}/>
      <Field label="Guests" type="number" min={1} max={100} required value={guests} onChange={e => setGuests(e.target.value)}/>
      <Field label="Reason" required minLength={3} value={reason} onChange={e => setReason(e.target.value)}/>
      <footer><Button variant="quiet" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" disabled={busy || !table}>Save</Button></footer>
    </form>
  </Dialog>
}

const stageLabel:Record<Line['status'],string> = {draft:'Draft', queued:'Sent to kitchen', accepted:'Accepted', preparing:'Preparing',
  ready:'Ready to collect', collected:'Collected', served:'Served', cancelled:'Cancelled'}

function OrderCard({order, grants, commands, closed,timeZone}:{timeZone?:string;order:RestaurantOrder; grants:string[]; commands:Commands; closed:boolean}) {
  const [cancel, setCancel] = useState<Line>()
  const [reason, setReason] = useState('')
  const draft = !order.submittedAt
  return <section className="rest-order" aria-label={'Order ' + order.id}>
    <header><h3>Order #{order.id}</h3><span className="rest-meta">{draft ? 'Draft, not sent' : 'Sent ' + clock(order.submittedAt!,timeZone)}</span>
      {draft && !closed && can(grants,'order.write') && <Button disabled={commands.busy || !order.lines.some(l => l.status === 'draft')}
        onClick={() => commands.run('REST_ORDER_SUBMIT', {id:order.id})}>Send to kitchen</Button>}</header>
    <ul>{order.lines.map(line => <li key={line.id} data-status={line.status}>
      <div><strong>{line.name}</strong> <span className="rest-meta">{line.course}</span>
        {line.options.length > 0 && <small>{line.options.map(o => o.name).join(', ')}</small>}
        {line.instructions && <small>“{line.instructions}”</small>}</div>
      <span className="rest-status">{stageLabel[line.status]}{line.billed ? ' · billed' : ''}</span>
      <span className="rest-money">{cash(line.price)}</span>
      {!closed && <span className="rest-actions">
        {line.status === 'ready' && can(grants,'delivery.confirm') && <Button variant="quiet" disabled={commands.busy}
          onClick={() => commands.run('REST_DELIVERY', {id:line.id, stage:'collected'})}>Collected</Button>}
        {line.status === 'collected' && can(grants,'delivery.confirm') && <Button disabled={commands.busy}
          onClick={() => commands.run('REST_DELIVERY', {id:line.id, stage:'served'})}>Served</Button>}
        {line.status === 'served' && !line.billed && can(grants,'delivery.correct') && <Button variant="quiet" disabled={commands.busy}
          onClick={() => {setReason(''); setCancel({...line, status:'served'})}}>Undo served</Button>}
        {['draft','queued','accepted','preparing','ready'].includes(line.status) && can(grants,'order.cancel') &&
          <Button variant="danger" disabled={commands.busy} onClick={() => {setReason(''); setCancel(line)}}>Cancel</Button>}
      </span>}
    </li>)}</ul>
    {cancel && <Dialog title={cancel.status === 'served' ? 'Correct serving record' : 'Cancel ' + cancel.name} close={() => setCancel(undefined)}>
      <form className="rest-editor" onSubmit={async e => {
        e.preventDefault()
        const done = await commands.run(cancel.status === 'served' ? 'REST_DELIVERY_CORRECT' : 'REST_ITEM_CANCEL', {id:cancel.id, reason})
        if (done) setCancel(undefined)
      }}>
        {['preparing','ready'].includes(cancel.status) && <p className="rest-warning" role="note">Ingredients were already used. They are recorded as waste, not returned to stock.</p>}
        <Field label="Reason" required minLength={3} value={reason} onChange={e => setReason(e.target.value)}/>
        <footer><Button variant="quiet" onClick={() => setCancel(undefined)}>Keep</Button><Button type="submit" variant="danger" disabled={commands.busy}>Confirm</Button></footer>
      </form>
    </Dialog>}
  </section>
}

type Draft = {key:string; item:Item; options:number[]; quantity:number; course:string; instructions:string}
function Composer({menu, busy, close, save}:{menu:RestaurantMenu; busy:boolean; close:()=>void; save:(lines:unknown[])=>void}) {
  const [category, setCategory] = useState('')
  const [lines, setLines] = useState<Draft[]>([])
  const [picking, pick] = useState<Item>()
  const items = menu.items.filter(i => i.orderable && (!category || String(i.categoryId) === category))
  const total = lines.reduce((sum, line) => sum + line.quantity * (line.item.price +
    line.item.groups.flatMap(g => g.options).filter(o => line.options.includes(o.id)).reduce((s, o) => s + o.price, 0)), 0)
  return <Dialog title="New order" drawer close={() => !busy && close()}>
    <div className="rest-composer">
      <Choose label="Category" value={category} change={setCategory} empty="All categories" options={choices(menu.categories)}/>
      <ul className="rest-menu" aria-label="Menu items">{items.map(item => <li key={item.id}>
        <button onClick={() => item.groups.length ? pick(item) : setLines(l => [...l, {key:crypto.randomUUID(), item, options:[], quantity:1, course:'Main', instructions:''}])}>
          <strong>{item.name}</strong><span>{cash(item.price)}</span>{item.allergens && <small>Allergens: {item.allergens}</small>}</button></li>)}
        {!items.length && <li className="empty">No orderable items. Check menu hours, recipes and ingredient stock.</li>}
      </ul>
      <h3 className="rest-sub">Draft</h3>
      <ul className="rest-draft">{lines.map(line => <li key={line.key}>
        <span>{line.item.name}{line.options.length ? ' · ' + line.item.groups.flatMap(g => g.options).filter(o => line.options.includes(o.id)).map(o => o.name).join(', ') : ''}</span>
        <Field label="Qty" type="number" min={1} max={25} value={line.quantity} onChange={e => setLines(all => all.map(l => l.key === line.key ? {...l, quantity:Math.max(1, Number(e.target.value))} : l))}/>
        <Field label="Note" maxLength={500} value={line.instructions} onChange={e => setLines(all => all.map(l => l.key === line.key ? {...l, instructions:e.target.value} : l))}/>
        <Button variant="quiet" aria-label={'Remove ' + line.item.name} onClick={() => setLines(all => all.filter(l => l.key !== line.key))}>Remove</Button>
      </li>)}{!lines.length && <li className="empty">Tap items to add them.</li>}</ul>
      <p className="rest-meta">Estimate {cash(total)} before tax and discounts. The server calculates the bill.</p>
      <footer><Button variant="quiet" disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={busy || !lines.length} onClick={() => save(lines.map(l => ({itemId:l.item.id, revision:l.item.revision,
          quantity:l.quantity, options:l.options, course:l.course, instructions:l.instructions})))}>Save draft order</Button></footer>
    </div>
    {picking && <Modifiers item={picking} close={() => pick(undefined)} add={options => {
      setLines(l => [...l, {key:crypto.randomUUID(), item:picking, options, quantity:1, course:'Main', instructions:''}]); pick(undefined)}}/>}
  </Dialog>
}

function Modifiers({item, close, add}:{item:Item; close:()=>void; add:(options:number[])=>void}) {
  const [chosen, choose] = useState<number[]>([])
  const problems = item.groups.filter(g => {
    const n = g.options.filter(o => chosen.includes(o.id)).length
    return n < g.min || n > g.max
  })
  return <Dialog title={item.name} close={close}>
    <form className="rest-editor" onSubmit={e => {e.preventDefault(); if (!problems.length) add(chosen)}}>
      {item.groups.map(group => <fieldset key={group.id}><legend>{group.name} <small>({group.min === group.max ? group.min : `${group.min}–${group.max}`} required)</small></legend>
        {group.options.filter(o => o.active).map(o => <label key={o.id} className="rest-check">
          <input type={group.max === 1 ? 'radio' : 'checkbox'} name={'group' + group.id} checked={chosen.includes(o.id)} onChange={e => choose(c => {
            const others = group.max === 1 ? c.filter(id => !group.options.some(g => g.id === id)) : c.filter(id => id !== o.id)
            return e.target.checked ? [...others, o.id] : others
          })}/>{o.name}{o.price ? ' +' + cash(o.price) : ''}</label>)}
      </fieldset>)}
      {problems.length > 0 && <p className="rest-meta" role="status">Complete: {problems.map(p => p.name).join(', ')}</p>}
      <footer><Button variant="quiet" onClick={close}>Cancel</Button><Button type="submit" disabled={problems.length > 0}>Add</Button></footer>
    </form>
  </Dialog>
}

function Bills({session, bills, error, lines, grants, commands}:{session:Session; bills?:RestaurantBill[]; error:string; lines:Line[];
  grants:string[]; commands:Commands}) {
  const [split, setSplit] = useState<number[]>([])
  const [discount, setDiscount] = useState('')
  const [paying, pay] = useState<RestaurantBill>()
  const unbilled = useMemo(() => lines.filter(l => l.status === 'served' && !l.billed), [lines])
  const issue = (selection?:number[]) => commands.run('REST_BILL_ISSUE', {id:session.id, ...(selection ? {lines:selection} : {}),
    ...(discount ? {discount:Number(discount)} : {})}).then(() => setSplit([]))
  return <Resource error={error} loading={!bills} retry={() => undefined}>
    {can(grants,'bill.issue') && !session.closedAt && <section className="rest-order">
      <header><h3>Served, not billed</h3><span className="rest-meta">{unbilled.length} items</span></header>
      <ul>{unbilled.map(l => <li key={l.id}>
        {can(grants,'bill.split') && <label className="rest-check"><input type="checkbox" checked={split.includes(l.id)}
          onChange={e => setSplit(s => e.target.checked ? [...s, l.id] : s.filter(id => id !== l.id))}/><span className="sr-only">Include {l.name}</span></label>}
        <div><strong>{l.name}</strong>{l.options.length > 0 && <small>{l.options.map(o => o.name).join(', ')}</small>}</div>
        <span className="rest-money">{cash(l.price)}</span></li>)}
        {!unbilled.length && <li className="empty">Items appear here after they are served.</li>}</ul>
      <div className="rest-actions">
        <Field label="Discount %" type="number" min={0} max={100} step={0.01} value={discount} onChange={e => setDiscount(e.target.value)}/>
        <Button disabled={commands.busy || !unbilled.length} onClick={() => issue()}>Bill all served items</Button>
        {can(grants,'bill.split') && <Button variant="quiet" disabled={commands.busy || !split.length} onClick={() => issue(split)}>Bill selected ({split.length})</Button>}
      </div>
    </section>}
    {(bills ?? []).map(bill => <section key={bill.id} className="rest-order rest-bill" aria-label={'Bill ' + bill.invoice}>
      <header><h3>{bill.invoice}</h3><span className="rest-status">{bill.due > 0 ? (bill.paid > 0 ? 'Part paid' : 'Unpaid') : 'Settled'}</span>
        {bill.due > 0 && can(grants,'bill.pay') && <Button disabled={commands.busy} onClick={() => pay(bill)}>Take cash</Button>}</header>
      <ul>{bill.items.map(i => <li key={i.id}><span>{i.name}</span><span className="rest-money">{cash(i.total)}</span></li>)}</ul>
      <dl className="rest-totals">{([['Subtotal',bill.subtotal],['Discount',-bill.discount],['Tax',bill.tax],['Total',bill.total],['Paid',bill.paid],['Due',bill.due]] as const)
        .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{cash(v)}</dd></div>)}</dl>
    </section>)}
    {paying && <Payment bill={paying} busy={commands.busy} close={() => pay(undefined)} pay={async tender => {
      const result = await commands.run<RestaurantBill>('REST_PAYMENT', {id:paying.id, tender, expectedDue:paying.due})
      if (result) pay(undefined)
      return result
    }}/>}
  </Resource>
}

function Payment({bill, busy, close, pay}:{bill:RestaurantBill; busy:boolean; close:()=>void; pay:(tender:number)=>Promise<RestaurantBill|undefined>}) {
  const [tender, setTender] = useState(String(bill.due))
  const change = Math.max(0, Math.round((Number(tender) - bill.due) * 100) / 100)
  return <Dialog title={'Cash for ' + bill.invoice} close={() => !busy && close()}>
    <form className="rest-editor" onSubmit={e => {e.preventDefault(); void pay(Number(tender))}}>
      <p>Due <strong>{cash(bill.due)}</strong>. A smaller amount records a part payment.</p>
      <Field label="Cash received" type="number" min={0.01} step={0.01} required autoFocus value={tender} onChange={e => setTender(e.target.value)}/>
      <p className="rest-meta" role="status">Change to return {cash(change)}</p>
      <footer><Button variant="quiet" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" disabled={busy || !(Number(tender) > 0)}>Record cash</Button></footer>
    </form>
  </Dialog>
}
