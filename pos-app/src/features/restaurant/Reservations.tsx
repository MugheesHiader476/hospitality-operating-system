import { useMemo, useState, type FormEvent } from 'react'
import {localDate,bookingTime} from '../../../shared/dates'
import type { AccessScope } from '../../../shared/types'
import type { RestaurantAvailability, RestaurantBooked, RestaurantReservation, RestaurantTwin } from '../../../shared/restaurant'
import { Button, Confirm, Dialog, Field } from '../../design/primitives'
import { Choose, Resource, clock, useCommands, useQuery, useRevision } from './shared'

type Grants = string[]
type Detail = RestaurantReservation & {history:{from:string|null; to:string; at:string; reason:string; channel:boolean}[];
  decision:{mode:string; chosen:unknown; candidates:unknown; considered:number; elapsedMs:number; truncated:boolean}|null}
type WaitEntry = {id:number; party:number; guestName:string; phone:string; notes:string; accessible:boolean; state:string; joinedAt:string; waited:number;
  quoteMin:number; quoteMax:number; offers:number; position:number|null; reservationId:number|null; offerExpiresAt:string|null; tables:string[]; source:string}
type Setup = {timeZone:string; policy:Record<string, number|Record<string,number>> & {revision:number}; hours:{weekday:number; opens:string; closes:string}[];
  calendar:{day:string; closed:boolean; opens:string|null; closes:string|null; reason:string}[]}
const can = (grants:Grants, grant:string) => grants.includes(grant)
// Every state is spelled out; colour only reinforces the word.
export const stateLabel:Record<string,string> = {held:'Held (unconfirmed)', confirmed:'Confirmed', arrived:'Checked in', seated:'Seated', completed:'Completed',
  cancelled:'Cancelled', expired:'Hold expired', no_show:'No-show'}
const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']

export function Reservations({scope, grants}:{scope?:AccessScope; grants:Grants}) {
  const {revision, changed} = useRevision(scope)
  const [tab, setTab] = useState<'day'|'book'|'waitlist'|'settings'>('day')
  const zone=scope?.zone
  const [day, setDay] = useState(()=>localDate(new Date(),zone))
  const tabs:[typeof tab, string, boolean][] = [['day','Day sheet',true],['book','New booking',can(grants,'reservation.manage')],
    ['waitlist','Waiting list',true],['settings','Hours & policy',can(grants,'reservation.configure')]]
  return <section className="rest-manage">
    <header className="rest-head"><div><p className="eyebrow">Reservations</p><h2>Bookings and waiting list</h2>
      <p className="rest-meta">Availability uses staff-recorded table states and configured durations. Times are branch local.</p></div>
      <div className="rest-actions"><div className="rest-actions" role="tablist" aria-label="Reservation views">{tabs.filter(t => t[2]).map(([id, label]) =>
        <Button key={id} role="tab" aria-selected={tab === id} variant={tab === id ? 'primary' : 'quiet'} onClick={() => setTab(id)}>{label}</Button>)}</div>
        <Button variant="quiet" onClick={changed}>Refresh</Button></div></header>
    {tab === 'day' && <DaySheet zone={zone} day={day} setDay={setDay} revision={revision} changed={changed} grants={grants}/>}
    {tab === 'book' && <NewBooking zone={zone} day={day} changed={() => {changed(); setTab('day')}} revision={revision}/>}
    {tab === 'waitlist' && <Waitlist zone={zone} revision={revision} changed={changed} grants={grants}/>}
    {tab === 'settings' && <BookingSettings zone={zone} revision={revision} changed={changed}/>}
  </section>
}

function DaySheet({day, setDay, revision, changed, grants, zone}:{zone?:string;day:string; setDay:(d:string)=>void; revision:number; changed:()=>void; grants:Grants}) {
  const list = useQuery<{day:string; reservations:RestaurantReservation[]}>('REST_RESERVATIONS', revision, {day})
  const twin = useQuery<RestaurantTwin>('REST_TWIN', revision, {})
  const [open, setOpen] = useState<number>()
  const [filter, setFilter] = useState('active')
  const rows = (list.data?.reservations ?? []).filter(r => filter === 'all' || ['held','confirmed','arrived','seated'].includes(r.state))
  return <div className="rest-stack">
    <div className="rest-actions">
      <Field label="Date" type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)}/>
      <Choose label="Show" value={filter} change={setFilter} options={[{value:'active',name:'Upcoming and seated'},{value:'all',name:'All, including history'}]}/>
    </div>
    <Resource error={list.error} loading={!list.data} retry={changed}>
      {rows.length === 0 ? <p className="empty">No reservations for this day.</p> :
      <table className="twin-list"><caption>Reservations on {day}</caption>
        <thead><tr><th scope="col">Time</th><th scope="col">Guest</th><th scope="col">Party</th><th scope="col">Tables</th><th scope="col">State</th><th scope="col">Notes</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id} data-state={r.state}>
          <td>{r.local}</td>
          <th scope="row"><button className="linklike" onClick={() => setOpen(r.id)}>{r.guestName}</button> <small className="rest-meta">{r.code}</small></th>
          <td>{r.party}{r.accessible ? ' · accessible' : ''}</td><td>{r.names.join(' + ') || '—'}</td>
          <td><span className="rest-badge" data-state={r.state}>{stateLabel[r.state]}</span>{r.late && <strong className="rest-warn"> Late</strong>}{r.overstay && <strong className="rest-warn"> Over time</strong>}</td>
          <td>{[r.occasion, r.notes].filter(Boolean).join(' · ') || '—'}</td></tr>)}</tbody>
      </table>}
      {list.data && twin.data && <Timeline zone={zone} reservations={list.data.reservations} twin={twin.data}/>}
    </Resource>
    {open && <ReservationDrawer zone={zone} id={open} close={() => setOpen(undefined)} grants={grants} revision={revision} changed={changed} staff={twin.data}/>}
  </div>
}

// Visual summary. The table above carries the same information for keyboard and screen-reader users.
function Timeline({reservations, twin, zone}:{zone?:string;reservations:RestaurantReservation[]; twin:RestaurantTwin}) {
  const live = reservations.filter(r => ['held','confirmed','arrived','seated','completed'].includes(r.state))
  if (!live.length) return null
  const from = Math.min(...live.map(r => Date.parse(r.start))), to = Math.max(...live.map(r => Date.parse(r.end)))
  const span = Math.max(to - from, 3600000)
  const pct = (t:number) => ((t - from) / span * 100).toFixed(2) + '%'
  return <figure className="resv-timeline" aria-hidden="true">
    <figcaption className="rest-meta">Timeline {clock(new Date(from).toISOString(),zone)}–{clock(new Date(to).toISOString(),zone)}</figcaption>
    {twin.tables.filter(t => live.some(r => r.tables.includes(t.id))).map(t => <div key={t.id} className="resv-row"><span>{t.name}</span><div className="resv-track">
      {live.filter(r => r.tables.includes(t.id)).map(r => <span key={r.id} className="resv-bar" data-state={r.state}
        style={{left:pct(Date.parse(r.start)), width:`calc(${pct(Date.parse(r.end))} - ${pct(Date.parse(r.start))})`}}>{r.local} {r.guestName} ({r.party})</span>)}
    </div></div>)}
  </figure>
}

function ReservationDrawer({id, close, grants, revision, changed, staff, zone}:{zone?:string;id:number; close:()=>void; grants:Grants; revision:number; changed:()=>void; staff?:RestaurantTwin}) {
  const detail = useQuery<Detail>('REST_RESERVATION', revision, {id})
  const commands = useCommands(changed)
  const [ask, setAsk] = useState<'cancel'|'noshow'|'modify'|'reseat'>()
  const [reason, setReason] = useState('')
  const r = detail.data
  const manage = can(grants,'reservation.manage')
  return <Dialog title={r ? `${r.guestName} · ${r.code}` : 'Reservation'} close={close} drawer>
    <Resource error={detail.error} loading={!r} retry={changed}>{r && <div className="rest-stack">
      <dl className="rest-totals">
        <div><dt>State</dt><dd>{stateLabel[r.state]}{r.late ? ' · late' : ''}</dd></div>
        <div><dt>Time</dt><dd>{r.local} ({Math.round((Date.parse(r.end) - Date.parse(r.start)) / 60000)} min)</dd></div>
        <div><dt>Party</dt><dd>{r.party}{r.accessible ? ', accessible seating required' : ''}</dd></div>
        <div><dt>Tables</dt><dd>{r.names.join(' + ') || '—'}</dd></div>
        <div><dt>Phone</dt><dd>{r.phone || '—'}</dd></div>
        <div><dt>Source</dt><dd>{r.source}</dd></div>
      </dl>
      {r.holdExpiresAt && <p className="rest-warn" role="status">Hold expires at {clock(r.holdExpiresAt,zone)}. Confirm it or it is released automatically.</p>}
      {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
      {manage && <div className="rest-actions">
        {r.state === 'held' && <Button disabled={commands.busy} onClick={() => commands.run('REST_RESERVATION_CONFIRM', {id:r.id, version:r.version})}>Confirm</Button>}
        {r.state === 'confirmed' && <Button disabled={commands.busy} onClick={() => commands.run('REST_RESERVATION_ARRIVE', {id:r.id})}>Check in</Button>}
        {['confirmed','arrived'].includes(r.state) && <Button disabled={commands.busy} onClick={() => commands.run('REST_RESERVATION_SEAT', {id:r.id})}>Seat now</Button>}
        {['confirmed','arrived'].includes(r.state) && <Button variant="quiet" onClick={() => setAsk('reseat')}>Seat elsewhere…</Button>}
        {['held','confirmed'].includes(r.state) && <Button variant="quiet" onClick={() => setAsk('modify')}>Change…</Button>}
        {r.state === 'confirmed' && <Button variant="quiet" onClick={() => setAsk('noshow')}>Record no-show</Button>}
        {['held','confirmed','arrived'].includes(r.state) && <Button variant="danger" onClick={() => setAsk('cancel')}>Cancel booking</Button>}
      </div>}
      {r.decision && <section><h3 className="rest-sub">Why these tables</h3>
        <p className="rest-meta">{r.decision.mode === 'manual' ? 'Chosen manually by staff.' : `Best of ${r.decision.considered} resources by policy score`} · {r.decision.elapsedMs.toFixed(1)} ms</p>
        <ol className="rest-list">{(r.decision.candidates as {names:string[]; score:number; reasons:string[]}[]).map((c, i) =>
          <li key={i}><span>{c.names.join(' + ')} — score {c.score}</span><small>{c.reasons.join('; ')}</small></li>)}</ol></section>}
      <section><h3 className="rest-sub">History</h3><ol className="rest-list">{r.history.map((h, i) =>
        <li key={i}><span>{new Date(h.at).toLocaleString([], {timeZone:zone})} · {h.from ? stateLabel[h.from] + ' → ' : ''}{stateLabel[h.to]}{h.channel ? ' (guest)' : ''}</span>{h.reason && <small>{h.reason}</small>}</li>)}</ol></section>
      {(ask === 'cancel' || ask === 'noshow') && <Confirm title={ask === 'cancel' ? 'Cancel this booking' : 'Record a no-show'} action={ask === 'cancel' ? 'Cancel booking' : 'Record no-show'}
        cancel={() => setAsk(undefined)} confirm={async () => {
          if (reason.trim().length < 3) return
          const ok = ask === 'cancel' ? await commands.run('REST_RESERVATION_CANCEL', {id:r.id, version:r.version, reason}) : await commands.run('REST_RESERVATION_NO_SHOW', {id:r.id, reason})
          if (ok) setAsk(undefined)
        }}>
        <Field label="Reason" required minLength={3} value={reason} onChange={e => setReason(e.target.value)}/>
        <p className="rest-meta">No fee or deposit is charged; the tables are released immediately.</p></Confirm>}
      {ask === 'modify' && <Modify zone={zone} r={r} close={() => setAsk(undefined)} changed={changed}/>}
      {ask === 'reseat' && staff && <Reseat r={r} twin={staff} close={() => setAsk(undefined)} run={commands.run}/>}
    </div>}</Resource>
  </Dialog>
}

function Modify({r, close, changed, zone}:{zone?:string;r:RestaurantReservation; close:()=>void; changed:()=>void}) {
  const commands = useCommands(changed)
  const originalDay=localDate(new Date(r.start),zone)
  const [date, setDate] = useState(originalDay)
  const [time, setTime] = useState(r.local)
  const [offset,setOffset]=useState(bookingTime(originalDay,r.local,r.start).offset)
  const [party, setParty] = useState(r.party)
  const [reason, setReason] = useState('')
  const [result, setResult] = useState<RestaurantBooked>()
  const submit = async (e:FormEvent) => {
    e.preventDefault()
    const out = await commands.run<RestaurantBooked>('REST_RESERVATION_MODIFY', {id:r.id, version:r.version, start:`${date}T${time}`, ...(offset?{offset}:{}), party, accessible:r.accessible,
      zoneId:r.zoneId, notes:r.notes, occasion:r.occasion, reason})
    if (out?.outcome === 'unavailable') setResult(out); else if (out) close()
  }
  return <Dialog title="Change booking" close={close}>
    <form className="rest-editor" onSubmit={submit}>
      <Field label="Date" type="date" required value={date} onChange={e => {setDate(e.target.value);setOffset('')}}/>
      <Field label="Time" type="time" required step={300} value={time} onChange={e => {setTime(e.target.value);setOffset('')}}/>
      <Field label="UTC offset (optional for repeated times)" placeholder="+01:00" pattern="[+\-](0[0-9]|1[0-4]):[0-5][0-9]" value={offset} onChange={e=>setOffset(e.target.value)}/>
      <Field label="Party size" type="number" min={1} max={200} required value={party} onChange={e => setParty(Number(e.target.value))}/>
      <Field label="Reason for change" required minLength={3} value={reason} onChange={e => setReason(e.target.value)}/>
      {result?.outcome === 'unavailable' && <div role="alert" className="rest-error"><p>{result.reason} The original booking is unchanged.</p>
        {result.alternatives.length > 0 && <p>Free nearby: {result.alternatives.map(a => <button type="button" key={a.start} className="linklike" onClick={() => {setDate(localDate(new Date(a.start),zone));setTime(a.local);setOffset(bookingTime(localDate(new Date(a.start),zone),a.local,a.start).offset)}}>{a.local}</button>)}</p>}</div>}
      {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
      <footer><Button type="submit" disabled={commands.busy}>Save change</Button></footer>
    </form>
  </Dialog>
}

function Reseat({r, twin, close, run}:{r:RestaurantReservation; twin:RestaurantTwin; close:()=>void; run:ReturnType<typeof useCommands>['run']}) {
  const [table, setTable] = useState('')
  const [reason, setReason] = useState('')
  const free = twin.tables.filter(t => t.active && t.occupancy === 'vacant' && t.readiness === 'ready' && t.capacity >= r.party)
  return <Confirm title="Seat at a different table" action="Seat here" cancel={close} confirm={async () => {
    if (table && reason.trim().length >= 3 && await run('REST_RESERVATION_SEAT', {id:r.id, manual:{tables:[Number(table)], reason}})) close()
  }}>
    <Choose label="Table (vacant, clean, large enough)" value={table} change={setTable} empty="Choose a table" options={free.map(t => ({value:t.id, name:`${t.name} (${t.capacity})`}))}/>
    <Field label="Reason" required minLength={3} value={reason} onChange={e => setReason(e.target.value)}/>
  </Confirm>
}

function NewBooking({day, changed, revision, zone}:{zone?:string;day:string; changed:()=>void; revision:number}) {
  const twin = useQuery<RestaurantTwin>('REST_TWIN', revision, {})
  const commands = useCommands(() => {})
  const [form, setForm] = useState({day, party:2, minutes:'', accessible:false, zoneId:'', kind:'', name:'', phone:'', email:'', notes:'', occasion:'', source:'phone', hold:false})
  const [search, setSearch] = useState<RestaurantAvailability>()
  const [pick, setPick] = useState<{start:string; local:string; index:number}>()
  const [done, setDone] = useState<RestaurantBooked>()
  const set = (k:keyof typeof form, v:string|number|boolean) => {setForm(f => ({...f, [k]:v})); setSearch(undefined); setPick(undefined)}
  const want = {party:form.party, accessible:form.accessible, ...(form.zoneId ? {zoneId:Number(form.zoneId)} : {}), ...(form.kind ? {kind:form.kind} : {}),
    ...(form.minutes ? {minutes:Number(form.minutes)} : {})}
  const find = async (e:FormEvent) => {e.preventDefault(); setDone(undefined); setSearch(await commands.run<RestaurantAvailability>('REST_AVAILABILITY', {day:form.day, ...want}, false))}
  const slot = search?.slots.find(s => s.start === pick?.start)
  const book = async () => {
    if (!slot || !pick) return
    const option = slot.options[pick.index]
    const result = await commands.run<RestaurantBooked>('REST_RESERVATION_BOOK', {...bookingTime(form.day,slot.local,slot.start), ...want,
      guest:{name:form.name, phone:form.phone, ...(form.email ? {email:form.email} : {})}, notes:form.notes, occasion:form.occasion, source:form.source, hold:form.hold,
      ...(pick.index > 0 ? {manual:{tables:option.tables, reason:'Staff chose recommendation ' + (pick.index + 1)}} : {})}, false)
    if (result) { setDone(result); if (result.outcome !== 'unavailable') changed() }
  }
  const zones = useMemo(() => twin.data?.zones ?? [], [twin.data])
  return <div className="resv-book">
    <form className="panel rest-editor" onSubmit={find} aria-label="Search availability">
      <Field label="Date" type="date" required value={form.day} onChange={e => set('day', e.target.value)}/>
      <Field label="Party size" type="number" min={1} max={200} required value={form.party} onChange={e => set('party', Number(e.target.value))}/>
      <Field label="Duration override (minutes, optional)" type="number" min={15} max={600} step={15} value={form.minutes} onChange={e => set('minutes', e.target.value)}/>
      <label className="rest-check"><input type="checkbox" checked={form.accessible} onChange={e => set('accessible', e.target.checked)}/>Accessible seating required (hard requirement)</label>
      <Choose label="Preferred zone" value={form.zoneId} change={v => set('zoneId', v)} empty="No preference" options={zones.map(z => ({value:z.id, name:z.name}))}/>
      <Choose label="Preferred table type" value={form.kind} change={v => set('kind', v)} empty="No preference"
        options={['square','rectangle','round','booth','bar','counter','bench'].map(k => ({value:k, name:k}))}/>
      <footer><Button type="submit" disabled={commands.busy}>Find times</Button></footer>
    </form>
    <div className="panel">
      {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
      {!search && <p className="empty">Search to see confirmed-free times. Times shown are free for the whole stay including turnaround.</p>}
      {search && (search.slots.length === 0 ? <p className="empty">{search.closed ?? 'No table or approved combination is free that day.'} Offer the waiting list or another date.</p> :
        <fieldset className="resv-slots"><legend>Free times on {search.day} ({search.timeZone})</legend>
          {search.slots.map(s => <label key={s.start} className="resv-slot"><input type="radio" name="slot" checked={pick?.start === s.start}
            onChange={() => setPick({start:s.start, local:s.local, index:0})}/>{s.local}{search.slots.filter(x=>x.local===s.local).length>1?' (UTC'+bookingTime(search.day,s.local,s.start).offset+')':''}</label>)}</fieldset>)}
      {slot && <fieldset className="resv-options"><legend>Table recommendations for {slot.local}</legend>
        {slot.options.map((o, i) => <label key={i} className="resv-option"><input type="radio" name="option" checked={pick?.index === i} onChange={() => setPick({...pick!, index:i})}/>
          <strong>{o.names.join(' + ')}</strong> ({o.capacity} seats{i === 0 ? ', recommended' : ''}) <small>{o.reasons.join('; ')}</small></label>)}</fieldset>}
      {slot && <form className="rest-editor" onSubmit={e => {e.preventDefault(); void book()}} aria-label="Guest details">
        <Field label="Guest name" required maxLength={100} value={form.name} onChange={e => setForm(f => ({...f, name:e.target.value}))}/>
        <Field label="Phone" required pattern="\+?[0-9 \(\)\-]{6,24}" value={form.phone} onChange={e => setForm(f => ({...f, phone:e.target.value}))}/>
        <Field label="Email (optional)" type="email" value={form.email} onChange={e => setForm(f => ({...f, email:e.target.value}))}/>
        <Field label="Occasion (optional)" maxLength={60} value={form.occasion} onChange={e => setForm(f => ({...f, occasion:e.target.value}))}/>
        <Field label="Notes" maxLength={500} value={form.notes} onChange={e => setForm(f => ({...f, notes:e.target.value}))}/>
        <Choose label="Taken by" value={form.source} change={v => setForm(f => ({...f, source:v}))} options={[{value:'phone',name:'Phone'},{value:'staff',name:'In person'},{value:'walk_in',name:'Walk-in now'}]}/>
        <label className="rest-check"><input type="checkbox" checked={form.hold} onChange={e => setForm(f => ({...f, hold:e.target.checked}))}/>Hold only (confirm later)</label>
        <footer><Button type="submit" disabled={commands.busy}>{form.hold ? 'Place hold' : 'Confirm booking'}</Button></footer>
      </form>}
      {done && (done.outcome === 'unavailable' ? <div role="alert" className="rest-error"><p>{done.reason}</p>
        {done.alternatives.length > 0 && <p>Nearest free times: {done.alternatives.map(a => a.local).join(', ')}</p>}</div> :
        <p role="status" className="rest-ok">{done.outcome === 'held' ? 'Held' : 'Confirmed'}: {done.code} at {done.names.join(' + ')}.
          {done.expiresAt ? ` Hold expires ${clock(done.expiresAt,zone)}.` : ''} No confirmation message has been sent to the guest.</p>)}
    </div>
  </div>
}

function Waitlist({revision, changed, grants, zone}:{zone?:string;revision:number; changed:()=>void; grants:Grants}) {
  const list = useQuery<WaitEntry[]>('REST_WAITLIST', revision, {})
  const commands = useCommands(changed)
  const [form, setForm] = useState({party:2, name:'', phone:'', accessible:false, notes:''})
  const [override, setOverride] = useState<{id:number; reason:string}>()
  const [ending, setEnding] = useState<{id:number; outcome:'declined'|'cancelled'|'left'; reason:string}>()
  const manage = can(grants,'reservation.manage')
  const offer = async (id:number, reason?:string) => {
    const result = await commands.run<RestaurantBooked>('REST_WAITLIST_OFFER', {id, ...(reason ? {override:reason} : {})})
    if (result?.outcome === 'unavailable') window.alert(result.reason)
  }
  const active = (list.data ?? []).filter(w => ['waiting','offered'].includes(w.state))
  return <div className="rest-stack">
    {manage && <form className="panel rest-editor resv-inline" onSubmit={async e => {e.preventDefault()
      if (await commands.run('REST_WAITLIST_JOIN', {party:form.party, guest:{name:form.name, phone:form.phone}, accessible:form.accessible, notes:form.notes}))
        setForm({party:2, name:'', phone:'', accessible:false, notes:''})}} aria-label="Add to waiting list">
      <Field label="Party" type="number" min={1} max={200} required value={form.party} onChange={e => setForm(f => ({...f, party:Number(e.target.value)}))}/>
      <Field label="Name" required maxLength={100} value={form.name} onChange={e => setForm(f => ({...f, name:e.target.value}))}/>
      <Field label="Phone (optional)" value={form.phone} onChange={e => setForm(f => ({...f, phone:e.target.value}))}/>
      <label className="rest-check"><input type="checkbox" checked={form.accessible} onChange={e => setForm(f => ({...f, accessible:e.target.checked}))}/>Accessible</label>
      <Field label="Notes" maxLength={500} value={form.notes} onChange={e => setForm(f => ({...f, notes:e.target.value}))}/>
      <Button type="submit" disabled={commands.busy}>Add to list</Button></form>}
    {commands.error && <p role="alert" className="rest-error">{commands.error}{/earlier waiting party/i.test(commands.error) ? ' Use "Offer out of order" with a reason.' : ''}</p>}
    <Resource error={list.error} loading={!list.data} retry={changed}>
      {active.length === 0 ? <p className="empty">Nobody is waiting.</p> :
      <table className="twin-list"><caption>Waiting now, in join order</caption>
        <thead><tr><th scope="col">#</th><th scope="col">Party</th><th scope="col">Name</th><th scope="col">Waited</th><th scope="col">Estimate</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
        <tbody>{active.map(w => <tr key={w.id}>
          <td>{w.position}</td><td>{w.party}{w.accessible ? ' · accessible' : ''}</td><th scope="row">{w.guestName}{w.source === 'channel' ? ' (online)' : ''}</th>
          <td>{w.waited} min</td><td>{w.quoteMin}–{w.quoteMax} min (estimate)</td>
          <td>{w.state === 'offered' ? `Offered ${w.tables.join(' + ')} until ${w.offerExpiresAt ? clock(w.offerExpiresAt,zone) : '—'}` : 'Waiting'}</td>
          <td className="rest-actions">{manage && (w.state === 'waiting' ? <>
            <Button disabled={commands.busy} onClick={() => offer(w.id)}>Offer table</Button>
            <Button variant="quiet" onClick={() => setOverride({id:w.id, reason:''})}>Offer out of order…</Button>
            <Button variant="quiet" onClick={() => setEnding({id:w.id, outcome:'left', reason:''})}>Left</Button></> : <>
            <Button disabled={commands.busy} onClick={() => commands.run('REST_WAITLIST_ACCEPT', {id:w.id})}>Seat</Button>
            <Button variant="quiet" onClick={() => setEnding({id:w.id, outcome:'declined', reason:''})}>Declined</Button></>)}</td></tr>)}</tbody>
      </table>}
    </Resource>
    {override && <Confirm title="Offer out of queue order" action="Offer table" cancel={() => setOverride(undefined)} confirm={async () => {
      if (override.reason.trim().length >= 3) { await offer(override.id, override.reason); setOverride(undefined) } }}>
      <Field label="Reason (recorded in the audit history)" required minLength={3} value={override.reason} onChange={e => setOverride({...override, reason:e.target.value})}/></Confirm>}
    {ending && <Confirm title={ending.outcome === 'declined' ? 'Offer declined' : 'Party left'} action="Record" cancel={() => setEnding(undefined)} confirm={async () => {
      if (ending.reason.trim().length >= 3 && await commands.run('REST_WAITLIST_END', ending)) setEnding(undefined) }}>
      <Field label="Reason" required minLength={3} value={ending.reason} onChange={e => setEnding({...ending, reason:e.target.value})}/></Confirm>}
  </div>
}

function BookingSettings({revision, changed, zone}:{zone?:string;revision:number; changed:()=>void}) {
  const setup = useQuery<Setup>('REST_BOOKING_SETUP', revision, {})
  const commands = useCommands(changed)
  const [policy, setPolicy] = useState<Setup['policy']>()
  const [hours, setHours] = useState<Setup['hours']>()
  const [special, setSpecial] = useState({day:localDate(new Date(),zone), closed:true, opens:'', closes:'', reason:''})
  const p = policy ?? setup.data?.policy, h = hours ?? setup.data?.hours
  const fields:[string, string][] = [['slotMinutes','Slot interval (min)'],['defaultMinutes','Default stay (min)'],['largeParty','Large party from'],['largeMinutes','Large party stay (min)'],
    ['bufferMinutes','Turnaround buffer (min)'],['holdMinutes','Hold length (min)'],['horizonDays','Bookable days ahead'],['noticeMinutes','Online notice (min)'],
    ['lateMinutes','Late after (min)'],['noShowMinutes','No-show after (min)'],['protectMinutes','Walk-in protection (min)'],['offerMinutes','Waitlist offer (min)'],
    ['maxParty','Largest party'],['channelParty','Largest online party']]
  return <Resource error={setup.error} loading={!setup.data} retry={changed}>{p && h && <div className="rest-stack">
    {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
    <form className="panel rest-editor resv-grid" onSubmit={async e => {e.preventDefault()
      if (await commands.run('REST_BOOKING_POLICY_SAVE', p as Record<string,unknown>)) setPolicy(undefined)}} aria-label="Reservation policy">
      <h3 className="rest-sub">Policy (revision {p.revision}) · time zone {setup.data!.timeZone}</h3>
      {fields.map(([k, label]) => <Field key={k} label={label} type="number" required value={p[k] as number} onChange={e => setPolicy({...p, [k]:Number(e.target.value)})}/>)}
      <p className="rest-meta">Ranking weights (lower total wins): {Object.entries(p.weights as Record<string,number>).map(([k, v]) => `${k} ${v}`).join(', ')}. No fees or deposits are configured.</p>
      <footer><Button type="submit" disabled={commands.busy}>Save policy</Button></footer>
    </form>
    <form className="panel rest-editor" onSubmit={async e => {e.preventDefault(); if (await commands.run('REST_HOURS_SAVE', {hours:h})) setHours(undefined)}} aria-label="Weekly opening hours">
      <h3 className="rest-sub">Weekly hours (closing at or before opening means after midnight)</h3>
      {h.map((row, i) => <div key={i} className="rest-actions">
        <Choose label="Day" value={row.weekday} change={v => setHours(h.map((x, j) => j === i ? {...x, weekday:Number(v)} : x))} options={weekdays.map((d, n) => ({value:n, name:d}))}/>
        <Field label="Opens" type="time" required value={row.opens} onChange={e => setHours(h.map((x, j) => j === i ? {...x, opens:e.target.value} : x))}/>
        <Field label="Closes" type="time" required value={row.closes} onChange={e => setHours(h.map((x, j) => j === i ? {...x, closes:e.target.value} : x))}/>
        <Button type="button" variant="quiet" onClick={() => setHours(h.filter((_, j) => j !== i))}>Remove</Button></div>)}
      <div className="rest-actions"><Button type="button" variant="quiet" onClick={() => setHours([...h, {weekday:1, opens:'12:00', closes:'22:00'}])}>Add period</Button>
        <Button type="submit" disabled={commands.busy}>Save hours</Button></div>
    </form>
    <form className="panel rest-editor" onSubmit={async e => {e.preventDefault()
      await commands.run('REST_CALENDAR_SAVE', {day:special.day, closed:special.closed, opens:special.closed ? null : special.opens, closes:special.closed ? null : special.closes, reason:special.reason, remove:false})}}
      aria-label="Closures and special days">
      <h3 className="rest-sub">Closures and special days</h3>
      <ul className="rest-list">{setup.data!.calendar.map(c => <li key={c.day}><span>{c.day}: {c.closed ? 'Closed' : `${c.opens}–${c.closes}`} · {c.reason}</span>
        <Button variant="quiet" onClick={() => commands.run('REST_CALENDAR_SAVE', {day:c.day, closed:true, opens:null, closes:null, reason:'Removed', remove:true})}>Remove</Button></li>)}</ul>
      <Field label="Date" type="date" required value={special.day} onChange={e => setSpecial({...special, day:e.target.value})}/>
      <label className="rest-check"><input type="checkbox" checked={special.closed} onChange={e => setSpecial({...special, closed:e.target.checked})}/>Closed all day</label>
      {!special.closed && <><Field label="Opens" type="time" required value={special.opens} onChange={e => setSpecial({...special, opens:e.target.value})}/>
        <Field label="Closes" type="time" required value={special.closes} onChange={e => setSpecial({...special, closes:e.target.value})}/></>}
      <Field label="Reason" required minLength={3} value={special.reason} onChange={e => setSpecial({...special, reason:e.target.value})}/>
      <footer><Button type="submit" disabled={commands.busy}>Save day</Button></footer>
    </form>
  </div>}</Resource>
}
