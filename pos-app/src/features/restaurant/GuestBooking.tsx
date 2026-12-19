import {localDate,bookingTime} from '../../../shared/dates'
import { useState, type FormEvent } from 'react'
import { Button, Field } from '../../design/primitives'
import { useCommands } from './shared'
import { stateLabel } from './Reservations'

// Customer booking flow for the restricted booking-channel principal (kiosk or a future Phase 11 website front end).
// It shows times only: no table names, floor plan, staff or other guests' data ever reach this screen.
type Times = {day:string; timeZone:string; times:{start:string; local:string}[]}
type Held = {outcome:'held'; code:string; reference:string|null; expiresAt:string; start:string; local:string; party:number}
  | {outcome:'unavailable'; reason:string; alternatives:{start:string; local:string}[]; waitlist:boolean}
type View = {code:string; state:string; start:string; local:string; party:number; name:string}

export function GuestBooking({zone}:{zone?:string}) {
  const commands = useCommands(() => {})
  const [step, setStep] = useState<'search'|'details'|'review'|'held'|'done'|'manage'>('search')
  const [query, setQuery] = useState({day:localDate(new Date(),zone), party:2, accessible:false})
  const [times, setTimes] = useState<Times>()
  const [time, setTime] = useState('')
  const slot=times?.times.find(t=>t.start===time)
  const [guest, setGuest] = useState({name:'', phone:'', email:''})
  const [held, setHeld] = useState<Held>()
  const [view, setView] = useState<View>()
  const [reference, setReference] = useState('')
  const search = async (e:FormEvent) => {
    e.preventDefault()
    const found = await commands.run<Times>('REST_GUEST_AVAILABILITY', query, false)
    if (found) { setTimes(found); setTime('') }
  }
  const hold = async () => {
    if(!slot)return
    const result = await commands.run<Held>('REST_GUEST_HOLD', {...bookingTime(query.day,slot.local,slot.start), party:query.party, accessible:query.accessible,
      guest:{name:guest.name, phone:guest.phone, ...(guest.email ? {email:guest.email} : {})}, notes:''}, false)
    if (!result) return
    setHeld(result)
    if (result.outcome === 'held') { setReference(result.reference ?? ''); setStep('held') }
  }
  const confirm = async () => {
    const result = await commands.run<View>('REST_GUEST_CONFIRM', {reference}, false)
    if (result) { setView(result); setStep('done') }
  }
  const lookup = async (e:FormEvent) => {
    e.preventDefault()
    const result = await commands.run<View>('REST_GUEST_LOOKUP', {reference:reference.trim()}, false)
    if (result) setView(result)
  }
  const cancel = async () => {
    const result = await commands.run<View>('REST_GUEST_CANCEL', {reference:reference.trim()}, false)
    if (result) setView(result)
  }
  const waitlist = async () => {
    const result = await commands.run<{position:number; quoteMin:number; quoteMax:number}>('REST_GUEST_WAITLIST',
      {party:query.party, accessible:query.accessible, guest:{name:guest.name, phone:guest.phone}}, false)
    if (result) window.alert(`You are number ${result.position} on the waiting list. Estimated ${result.quoteMin}–${result.quoteMax} minutes; this is an estimate, not a guarantee.`)
  }
  return <section className="rest-manage guest-booking">
    <header className="rest-head"><div><p className="eyebrow">Book a table</p><h2>{step === 'manage' ? 'Manage your booking' : 'Reserve a table'}</h2></div>
      <div className="rest-actions"><Button variant="quiet" onClick={() => {setStep(step === 'manage' ? 'search' : 'manage'); setView(undefined)}}>
        {step === 'manage' ? 'Make a new booking' : 'I have a booking reference'}</Button></div></header>
    {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
    {step === 'search' && <form className="panel rest-editor" onSubmit={search} aria-label="Find a time">
      <Field label="Date" type="date" required min={localDate(new Date(),zone)} value={query.day} onChange={e => {setQuery({...query, day:e.target.value}); setTimes(undefined);setTime('')}}/>
      <Field label="Guests" type="number" min={1} max={50} required value={query.party} onChange={e => {setQuery({...query, party:Number(e.target.value)}); setTimes(undefined);setTime('')}}/>
      <label className="rest-check"><input type="checkbox" checked={query.accessible} onChange={e => {setQuery({...query, accessible:e.target.checked}); setTimes(undefined);setTime('')}}/>
        I need step-free, accessible seating</label>
      <footer><Button type="submit" disabled={commands.busy}>Show available times</Button></footer>
      {times && (times.times.length === 0 ? <p className="empty" role="status">No tables are available that day for this party. Try another date or call the restaurant.</p> :
        <fieldset className="resv-slots"><legend>Available times ({times.timeZone})</legend>
          {times.times.map(t => <label key={t.start} className="resv-slot"><input type="radio" name="time" checked={time === t.start} onChange={() => setTime(t.start)}/>{t.local}{times.times.filter(x=>x.local===t.local).length>1?' (UTC'+bookingTime(times.day,t.local,t.start).offset+')':''}</label>)}
        </fieldset>)}
      {slot && <Button type="button" onClick={() => setStep('details')}>Continue with {slot?.local}</Button>}
    </form>}
    {step === 'details' && <form className="panel rest-editor" onSubmit={e => {e.preventDefault(); setStep('review')}} aria-label="Your details">
      <p className="rest-meta">We only ask for what is needed to hold your table.</p>
      <Field label="Name" required maxLength={100} autoComplete="name" value={guest.name} onChange={e => setGuest({...guest, name:e.target.value})}/>
      <Field label="Phone" required autoComplete="tel" pattern="\+?[0-9 \(\)\-]{6,24}" value={guest.phone} onChange={e => setGuest({...guest, phone:e.target.value})}/>
      <Field label="Email (optional)" type="email" autoComplete="email" value={guest.email} onChange={e => setGuest({...guest, email:e.target.value})}/>
      <footer><Button type="button" variant="quiet" onClick={() => setStep('search')}>Back</Button><Button type="submit">Review</Button></footer>
    </form>}
    {step === 'review' && <div className="panel rest-editor">
      <h3 className="rest-sub">Check your booking</h3>
      <dl className="rest-totals"><div><dt>Date</dt><dd>{query.day}</dd></div><div><dt>Time</dt><dd>{slot?.local}</dd></div>
        <div><dt>Guests</dt><dd>{query.party}{query.accessible ? ', accessible seating' : ''}</dd></div><div><dt>Name</dt><dd>{guest.name}</dd></div></dl>
      {held?.outcome === 'unavailable' && <div role="alert" className="rest-error"><p>{held.reason}</p>
        {held.alternatives.length > 0 && <p>Other times: {held.alternatives.map(a => <button key={a.start} className="linklike" onClick={() => {const day=localDate(new Date(a.start),zone)
          setQuery(q=>({...q,day}));setTimes({day,timeZone:zone??times?.timeZone??'UTC',times:[a]});setTime(a.start);setHeld(undefined)}}>{a.local}</button>)}</p>}
        {held.waitlist && <Button variant="quiet" onClick={waitlist}>Join the waiting list instead</Button>}</div>}
      <footer><Button variant="quiet" onClick={() => setStep('details')}>Back</Button><Button disabled={commands.busy} onClick={hold}>Hold this table</Button></footer>
    </div>}
    {step === 'held' && held?.outcome === 'held' && <div className="panel rest-editor" role="status">
      <h3 className="rest-sub">Held until {new Date(held.expiresAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit',timeZone:zone})}</h3>
      <p>Your table is held but <strong>not yet confirmed</strong>. Booking {held.code} at {held.local} for {held.party}.</p>
      {held.reference ? <p>Your private reference (shown once, keep it to manage your booking): <code className="guest-ref">{held.reference}</code></p> :
        <p className="rest-warn">This hold was already created from this device and its reference cannot be shown again. It will lapse automatically; please start again.</p>}
      <footer><Button disabled={commands.busy || !held.reference} onClick={confirm}>Confirm booking</Button></footer>
    </div>}
    {step === 'done' && view && <div className="panel rest-editor" role="status">
      <h3 className="rest-sub">Booking {stateLabel[view.state].toLowerCase()}</h3>
      <p>{view.name}, your table for {view.party} on {localDate(new Date(view.start),zone)} at {view.local} is {stateLabel[view.state].toLowerCase()}. Code {view.code}.</p>
      <p className="rest-meta">No email or text message has been sent. Keep your reference to manage the booking.</p>
    </div>}
    {step === 'manage' && <form className="panel rest-editor" onSubmit={lookup} aria-label="Find your booking">
      <Field label="Booking reference" required pattern="[A-Za-z0-9_\-]{43}" autoComplete="off" value={reference} onChange={e => setReference(e.target.value)}/>
      <footer><Button type="submit" disabled={commands.busy}>Find booking</Button></footer>
      {view && <div role="status"><p>{view.code}: {stateLabel[view.state]} · {view.local} on {localDate(new Date(view.start),zone)} for {view.party}.</p>
        {['held','confirmed'].includes(view.state) && <Button variant="danger" type="button" disabled={commands.busy} onClick={cancel}>Cancel this booking</Button>}</div>}
    </form>}
  </section>
}
