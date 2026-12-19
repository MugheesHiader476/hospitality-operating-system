import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { AccessScope } from '../../../shared/types'
import type { LayoutDocument, RestaurantTwin } from '../../../shared/restaurant'
import { Button, Confirm, Field } from '../../design/primitives'
import {LayoutSettings} from './LayoutSettings'
import { Choose, Resource, clock, useCommands, useResource, useRevision } from './shared'

type Element = LayoutDocument['elements'][number]
type LiveTable = RestaurantTwin['tables'][number]
type Issue = {element:string|null; code:string; message:string}
const can = (grants:string[], grant:string) => grants.includes(grant)
const blank = ():LayoutDocument => ({width:2000, height:1200, unit:'cm', grid:10, scale:{source:'manual', note:'Not measured'}, elements:[]})

// Status words and glyphs carry meaning; colour only reinforces them.
export function liveStatus(t:LiveTable) {
  if (!t.active) return {tone:'unavailable', label:'Out of service', glyph:'■'}
  if (t.occupancy === 'occupied') return {tone:'occupied', label:t.departedAt ? 'Departing' : 'Occupied', glyph:'●'}
  if (t.blocked) return {tone:'unavailable', label:'Blocked for maintenance', glyph:'■'}
  if (t.readiness === 'dirty') return {tone:'dirty', label:'Needs cleaning', glyph:'▲'}
  if (t.readiness === 'cleaning') return {tone:'cleaning', label:'Cleaning', glyph:'◆'}
  if (t.claimedNow || (t.next && Date.parse(t.next.start) - Date.now() < 3600000)) return {tone:'reserved', label:'Reserved soon', glyph:'◐'}
  return {tone:'available', label:'Available', glyph:'○'}
}
const guestsLabel = (table:LiveTable) => table.guests===null?'Unrecorded':String(table.guests)
const minutes = (from:string|null) => from ? Math.max(0, Math.round((Date.now() - Date.parse(from)) / 60000)) : 0

export function FloorPlan({scope, grants}:{scope?:AccessScope; grants:string[]}) {
  const {revision, changed} = useRevision(scope)
  const twin = useResource<RestaurantTwin>('REST_TWIN', revision)
  const [floorId, setFloor] = useState<number>()
  const [editing, edit] = useState(false)
  const data = twin.data
  const floor = floorId ?? data?.floors[0]?.id
  useEffect(() => { if (data && floorId && !data.floors.some(f => f.id === floorId)) setFloor(undefined) }, [data, floorId])
  return <section className="rest-manage twin">
    <header className="rest-head"><div><p className="eyebrow">Digital restaurant twin</p><h2>{editing ? 'Layout editor' : 'Live floor'}</h2>
      {data && <p className="rest-meta" role="status">As of {clock(data.asOf,scope?.zone)} · staff-recorded state · no camera source connected</p>}</div>
      <div className="rest-actions">
        {data && data.floors.length > 0 && <Choose label="Floor" value={floor ?? ''} change={v => setFloor(Number(v))} options={data.floors.map(f => ({value:f.id, name:f.name}))}/>}
        <Button variant="quiet" onClick={changed}>Refresh</Button>
        {can(grants,'layout.edit') && <Button aria-pressed={editing} onClick={() => edit(!editing)}>{editing ? 'Back to live floor' : 'Edit layout'}</Button>}
      </div></header>
    <Resource error={twin.error} loading={!data} retry={changed}>
      {data && (editing && floor === undefined ? <NewFloor grants={grants} changed={changed}/> :
        editing ? <LayoutEditor timeZone={scope?.zone} key={floor + ':' + (data.layouts.find(l => l.floorId === floor)?.published?.version ?? 0)} twin={data} floorId={floor!} grants={grants} changed={changed}/> :
        floor === undefined ? <p className="empty">No floors yet.{can(grants,'layout.edit') ? ' Choose “Edit layout” to create one.' : ''}</p> :
        <LiveFloor timeZone={scope?.zone} twin={data} floorId={floor} grants={grants} changed={changed}/>)}
    </Resource>
    {data&&<LayoutSettings twin={data} floorId={floor} grants={grants} changed={changed}/>}
  </section>
}

function NewFloor({grants, changed}:{grants:string[]; changed:()=>void}) {
  const commands = useCommands(changed)
  const [name, setName] = useState('Ground floor')
  if (!can(grants,'layout.edit')) return null
  return <form className="panel rest-editor" onSubmit={e => {e.preventDefault(); void commands.run('REST_FLOOR_SAVE', {name, active:true, sort:0})}}>
    <Field label="Floor name" required value={name} onChange={e => setName(e.target.value)}/>
    {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
    <footer><Button type="submit" disabled={commands.busy}>Create floor</Button></footer>
  </form>
}

function LiveFloor({twin, floorId, grants, changed,timeZone}:{timeZone?:string;twin:RestaurantTwin; floorId:number; grants:string[]; changed:()=>void}) {
  const commands = useCommands(changed)
  const [selected, select] = useState<number>()
  const [zone, setZone] = useState('')
  const published = twin.layouts.find(l => l.floorId === floorId)?.published
  const doc = published?.document
  const byId = new Map(twin.tables.map(t => [t.id, t]))
  const placed = (doc?.elements ?? []).filter(e => e.type === 'table' && e.tableId && byId.has(e.tableId) && (!zone || String(e.zoneId ?? '') === zone))
  const current = selected ? byId.get(selected) : undefined
  const zones = twin.zones.filter(z => z.floorId === floorId)
  if (!doc) return <p className="empty">This floor has no published layout yet.</p>
  return <div className="twin-live">
    <div className="twin-stage">
      {zones.length > 0 && <Choose label="Zone" value={zone} change={setZone} empty="All zones" options={zones.map(z => ({value:z.id, name:z.name}))}/>}
      <svg className="twin-canvas" viewBox={`0 0 ${doc.width} ${doc.height}`} role="group" aria-label={`Published layout version ${published!.version}`}>
        <rect width={doc.width} height={doc.height} className="twin-floor"/>
        {doc.elements.filter(e => e.type !== 'table').map(e => <Shape key={e.id} element={e}/>)}
        {placed.map(e => {
          const t = byId.get(e.tableId!)!, status = liveStatus(t)
          return <g key={e.id} className="twin-table" data-tone={status.tone} tabIndex={0} role="button" aria-pressed={selected === t.id}
            aria-label={`${t.name}, ${status.label}, ${guestsLabel(t)} guests, ${t.capacity} seats`}
            onClick={() => select(t.id)} onKeyDown={k => {if (k.key === 'Enter' || k.key === ' ') {k.preventDefault(); select(t.id)}}}>
            <Shape element={e}/>
            <text x={e.x} y={e.y - 6} textAnchor="middle">{status.glyph} {t.name}</text>
            <text x={e.x} y={e.y + 22} textAnchor="middle" className="twin-small">{t.occupancy === 'occupied' ? `${guestsLabel(t)}/${t.capacity}` : `${t.capacity} seats`}</text>
          </g>
        })}
      </svg>
      <ul className="twin-legend" aria-label="Legend">{[['available','○ Available'],['occupied','● Occupied'],['dirty','▲ Needs cleaning'],['cleaning','◆ Cleaning'],['reserved','◐ Reserved soon'],['unavailable','■ Out of service']]
        .map(([tone, text]) => <li key={tone} data-tone={tone}>{text}</li>)}</ul>
    </div>
    <aside className="panel twin-panel" aria-live="polite">
      {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
      {current ? <TableDetail timeZone={timeZone} table={current} grants={grants} busy={commands.busy} run={commands.run}/> : <p className="empty">Select a table for details.</p>}
    </aside>
    <table className="twin-list">
      <caption>Tables on this floor (list alternative to the plan)</caption>
      <thead><tr><th scope="col">Table</th><th scope="col">Status</th><th scope="col">Guests</th><th scope="col">Kitchen</th><th scope="col">Billing</th><th scope="col">Seated</th></tr></thead>
      <tbody>{placed.map(e => byId.get(e.tableId!)!).map(t => <tr key={t.id}>
        <th scope="row"><button className="linklike" onClick={() => select(t.id)}>{t.name}</button></th><td>{liveStatus(t).label}</td>
        <td>{guestsLabel(t)}/{t.capacity}</td><td>{t.items.kitchen} cooking · {t.items.ready} ready</td>
        <td>{t.billing.unbilled} unbilled · {t.billing.pending} unpaid</td><td>{t.openedAt ? minutes(t.openedAt) + ' min' : '—'}</td></tr>)}</tbody>
    </table>
  </div>
}

function TableDetail({table, grants, busy, run,timeZone}:{timeZone?:string;table:LiveTable; grants:string[]; busy:boolean; run:ReturnType<typeof useCommands>['run']}) {
  const [confirm, setConfirm] = useState(false)
  const [reason, setReason] = useState('')
  const s = liveStatus(table)
  return <div className="rest-editor">
    <h3>{table.name} <small className="rest-meta">{table.kind}{table.accessible ? ' · accessible seating' : ''}</small></h3>
    <dl className="rest-totals">
      <div><dt>Status</dt><dd>{s.glyph} {s.label}</dd></div>
      <div><dt>Staff-recorded occupancy</dt><dd>{table.occupancy}</dd></div>
      <div><dt>Physical observation</dt><dd>Unavailable</dd></div>
      <div><dt>Recorded guests</dt><dd>{guestsLabel(table)} / {table.capacity} seats</dd></div>
      <div><dt>Reservation</dt><dd>{table.claimedNow ? 'Active claim' : table.next?.state ?? 'None scheduled'}</dd></div>
      <div><dt>Dining session</dt><dd>{table.sessionId ? table.departedAt ? 'Departure recorded' : 'Open' : 'None'}</dd></div>
      <div><dt>Dining</dt><dd>{table.openedAt ? minutes(table.openedAt) + ' min' : '—'}</dd></div>
      <div><dt>Readiness</dt><dd>{table.readiness}</dd></div>
      <div><dt>Cleaning</dt><dd>{table.readiness==='ready'?'Ready':table.readiness}</dd></div>
      <div><dt>Draft order items</dt><dd>{table.items.draft}</dd></div>
      <div><dt>In kitchen</dt><dd>{table.items.kitchen}</dd></div>
      <div><dt>Ready / collected / served</dt><dd>{table.items.ready} / {table.items.collected} / {table.items.served}</dd></div>
      <div><dt>Unbilled</dt><dd>{table.billing.unbilled}</dd></div>
      <div><dt>Unpaid bills</dt><dd>{table.billing.pending}</dd></div>
      <div><dt>Settled bills</dt><dd>{table.billing.settled}</dd></div>
      <div><dt>Next booking</dt><dd>{table.next ? `${clock(table.next.start,timeZone)} · ${table.next.party} guests (${table.next.code})` : 'None in the next 24 h'}</dd></div>
    </dl>
    <p className="rest-meta">Source: {table.source} · Verification: {table.verification} · last change {table.lastChange ? clock(table.lastChange,timeZone) : 'unrecorded'}. Use the Service floor for orders, bills and seating.</p>
    {!table.active && can(grants,'dining.manage') && <Button disabled={busy} onClick={() => run('REST_TABLE_SERVICE', {id:table.id, active:true, reason:'Returned to service'})}>Return to service</Button>}
    {table.active && table.occupancy === 'vacant' && can(grants,'dining.manage') && <Button variant="quiet" disabled={busy} onClick={() => setConfirm(true)}>Mark unavailable</Button>}
    {table.active && table.readiness !== 'ready' && table.occupancy === 'vacant' && can(grants,'dining.clean') &&
      <Button variant="quiet" disabled={busy} onClick={() => run('REST_CLEAN', {id:table.id, stage:table.readiness === 'dirty' ? 'cleaning' : 'ready'})}>
        {table.readiness === 'dirty' ? 'Start cleaning' : 'Cleaning complete'}</Button>}
    {confirm && <Confirm title={'Take ' + table.name + ' out of service'} action="Mark unavailable" cancel={() => setConfirm(false)}
      confirm={async () => {if (reason.trim().length >= 3 && await run('REST_TABLE_SERVICE', {id:table.id, active:false, reason})) setConfirm(false)}}>
      <Field label="Reason" required minLength={3} value={reason} onChange={e => setReason(e.target.value)}/></Confirm>}
  </div>
}

function Shape({element:e, selected=false}:{element:Element; selected?:boolean}) {
  const transform = `rotate(${e.rotation} ${e.x} ${e.y})`
  const cls = 'twin-shape twin-' + e.type + (selected ? ' selected' : '')
  if (e.points) return <polygon className={cls} points={e.points.map(p => p.join(',')).join(' ')}/>
  if (e.shape === 'round') return <ellipse className={cls} cx={e.x} cy={e.y} rx={e.w / 2} ry={e.h / 2} transform={transform}/>
  return <g><rect className={cls} x={e.x - e.w / 2} y={e.y - e.h / 2} width={e.w} height={e.h} transform={transform} rx={e.type === 'table' ? 6 : 0}/>
    {e.label && e.type !== 'table' && <text x={e.x} y={e.y + 5} textAnchor="middle" className="twin-small">{e.label}</text>}</g>
}

const palette:{type:Element['type']; label:string; w:number; h:number; shape:Element['shape']}[] = [
  {type:'chair', label:'Chair', w:45, h:45, shape:'round'}, {type:'bench', label:'Bench', w:160, h:50, shape:'rect'},
  {type:'wall', label:'Wall', w:400, h:15, shape:'rect'}, {type:'partition', label:'Partition', w:200, h:10, shape:'rect'},
  {type:'door', label:'Door', w:90, h:15, shape:'rect'}, {type:'entrance', label:'Entrance', w:160, h:80, shape:'rect'}, {type:'exit',label:'Exit',w:160,h:80,shape:'rect'},
  {type:'service', label:'Service station', w:150, h:80, shape:'rect'}, {type:'kitchen', label:'Kitchen', w:400, h:250, shape:'rect'},
  {type:'waiting', label:'Waiting area', w:250, h:150, shape:'rect'}, {type:'restricted', label:'Restricted', w:200, h:150, shape:'rect'},
  {type:'decor', label:'Decor', w:80, h:80, shape:'round'}]

function LayoutEditor({twin, floorId, grants, changed,timeZone}:{timeZone?:string;twin:RestaurantTwin; floorId:number; grants:string[]; changed:()=>void}) {
  const commands = useCommands(changed)
  const layout = twin.layouts.find(l => l.floorId === floorId)
  const [doc, setDoc] = useState<LayoutDocument>(() => layout?.draft ?? layout?.published?.document ?? blank())
  const [base, setBase] = useState(layout?.revision ?? 0)
  const [past, setPast] = useState<LayoutDocument[]>([])
  const [future, setFuture] = useState<LayoutDocument[]>([])
  const [selection, setSelection] = useState<string[]>([])
  const [zoom, setZoom] = useState(0.5)
  const [snap, setSnap] = useState(true)
  const [issues, setIssues] = useState<Issue[]>()
  const [dirty, setDirty] = useState(false)
  const [restoreVersion, setRestore] = useState<number>()
  const drag = useRef<{start:[number,number]; origin:Map<string,[number,number]>}>(undefined)
  const svg = useRef<SVGSVGElement>(null)
  const viewport=useRef<HTMLDivElement>(null)
  const fit=()=>{if(viewport.current)setZoom(Math.max(.05,Math.min(2,(viewport.current.clientWidth-2)/doc.width)))}
  useEffect(()=>{fit()},[])
  const versions = useResource<{id:number;version:number;publishedAt:string;restoredFrom:number|null;digest:string}[]>('REST_LAYOUT_VERSIONS', layout?.revision ?? 0, layout ? floorId : null)
  const placedTables = new Set(doc.elements.filter(e => e.type === 'table').map(e => e.tableId))
  const zones=twin.zones.filter(z=>z.floorId===floorId)
  const unplaced = twin.tables.filter(t => !placedTables.has(t.id)&&(!t.zoneId||zones.some(z=>z.id===t.zoneId)))
  const chosen = doc.elements.filter(e => selection.includes(e.id))
  const round = (v:number) => Math.round((snap ? Math.round(v / doc.grid) * doc.grid : v) * 100) / 100
  const commit = (next:LayoutDocument) => {setPast(p => [...p.slice(-49), doc]); setFuture([]); setDoc(next); setDirty(true); setIssues(undefined)}
  const update = (ids:string[], change:(e:Element)=>Element) => commit({...doc, elements:doc.elements.map(e => ids.includes(e.id) ? change(e) : e)})
  const undo = () => {if (past.length) {setFuture(f => [doc, ...f]); setDoc(past[past.length - 1]); setPast(p => p.slice(0, -1)); setDirty(true)}}
  const redo = () => {if (future.length) {setPast(p => [...p, doc]); setDoc(future[0]); setFuture(f => f.slice(1)); setDirty(true)}}
  const add = (e:Omit<Element,'id'|'x'|'y'|'rotation'|'source'>) => {
    const id = e.type + '-' + crypto.randomUUID().slice(0, 8)
    commit({...doc, elements:[...doc.elements, {...e, id, x:round(doc.width / 2), y:round(doc.height / 2), rotation:0, source:'manual'} as Element]})
    setSelection([id])
  }
  const remove = () => {commit({...doc, elements:doc.elements.filter(e => !selection.includes(e.id))}); setSelection([])}
  const duplicate = () => {
    const copies = chosen.filter(e => e.type !== 'table').map(e => ({...e, id:e.type + '-' + crypto.randomUUID().slice(0, 8), x:round(e.x + doc.grid * 3), y:round(e.y + doc.grid * 3)}))
    if (copies.length) {commit({...doc, elements:[...doc.elements, ...copies]}); setSelection(copies.map(c => c.id))}
  }
  const align = (edge:'left'|'top') => {
    const target = Math.min(...chosen.map(e => edge === 'left' ? e.x - e.w / 2 : e.y - e.h / 2))
    update(selection, e => edge === 'left' ? {...e, x:round(target + e.w / 2)} : {...e, y:round(target + e.h / 2)})
  }
  const distribute = () => {
    const sorted = [...chosen].sort((a, b) => a.x - b.x)
    if (sorted.length < 3) return
    const step = (sorted[sorted.length - 1].x - sorted[0].x) / (sorted.length - 1)
    const positions = new Map(sorted.map((e, i) => [e.id, round(sorted[0].x + step * i)]))
    update(selection, e => ({...e, x:positions.get(e.id) ?? e.x}))
  }
  const point = (event:{clientX:number; clientY:number}):[number,number] => {
    const box = svg.current!.getBoundingClientRect()
    return [(event.clientX - box.left) / box.width * doc.width, (event.clientY - box.top) / box.height * doc.height]
  }
  const startDrag = (event:ReactPointerEvent, id:string) => {
    event.stopPropagation()
    const ids = event.shiftKey ? (selection.includes(id) ? selection.filter(x => x !== id) : [...selection, id]) : selection.includes(id) ? selection : [id]
    setSelection(ids)
    ;(event.target as SVGElement).setPointerCapture?.(event.pointerId)
    drag.current = {start:point(event), origin:new Map(doc.elements.filter(e => ids.includes(e.id)).map(e => [e.id, [e.x, e.y]]))}
    setPast(p => [...p.slice(-49), doc]); setFuture([])
  }
  const moveDrag = (event:ReactPointerEvent) => {
    if (!drag.current) return
    const [x, y] = point(event), [sx, sy] = drag.current.start, origin = drag.current.origin
    setDoc(d => ({...d, elements:d.elements.map(e => origin.has(e.id) ? {...e, x:Math.max(0, round(origin.get(e.id)![0] + x - sx)), y:Math.max(0, round(origin.get(e.id)![1] + y - sy))} : e)}))
    setDirty(true); setIssues(undefined)
  }
  const keys = (k:KeyboardEvent) => {
    const mod = k.ctrlKey || k.metaKey
    if (mod && k.key.toLowerCase() === 'z') {k.preventDefault(); return k.shiftKey ? redo() : undo()}
    if (mod && k.key.toLowerCase() === 'y') {k.preventDefault(); return redo()}
    if (mod && k.key.toLowerCase() === 'd') {k.preventDefault(); return duplicate()}
    if (!selection.length) return
    const delta = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]}[k.key]
    if (delta) {k.preventDefault(); const step = doc.grid * (k.shiftKey ? 5 : 1); update(selection, e => ({...e, x:Math.max(0, e.x + delta[0] * step), y:Math.max(0, e.y + delta[1] * step)}))}
    if (k.key === 'Delete' || k.key === 'Backspace') {k.preventDefault(); remove()}
    if (k.key.toLowerCase() === 'r' && !mod) {k.preventDefault(); update(selection, e => ({...e, rotation:(e.rotation + (k.shiftKey ? 345 : 15)) % 360}))}
    if (k.key === 'Escape') setSelection([])
  }
  const save = async () => {
    const result = await commands.run<{id:number; revision:number; issues:Issue[]}>('REST_LAYOUT_DRAFT', {id:floorId, revision:base, document:doc}, false)
    if (result) {setBase(result.revision); setIssues(result.issues); setDirty(false)}
  }
  const publish = async () => {
    if (await commands.run('REST_LAYOUT_PUBLISH', {id:floorId, revision:base})) changed()
  }
  const single = chosen.length === 1 ? chosen[0] : undefined
  const numeric = (key:'x'|'y'|'w'|'h'|'rotation', label:string, min = 0) => single &&
    <Field label={label} type="number" min={min} step={key === 'rotation' ? 15 : doc.grid} value={single[key]}
      onChange={e => {const v = Number(e.target.value); if (Number.isFinite(v) && v >= min) update([single.id], x => ({...x, [key]:key === 'rotation' ? ((v % 360) + 360) % 360 : v}))}}/>
  return <div className="twin-editor" onKeyDown={keys}>
    <div className="rest-actions twin-toolbar" role="toolbar" aria-label="Layout tools">
      <Button variant="quiet" disabled={!past.length} onClick={undo} title="Ctrl+Z">Undo</Button>
      <Button variant="quiet" disabled={!future.length} onClick={redo} title="Ctrl+Y">Redo</Button>
      <Button variant="quiet" onClick={() => setZoom(z => Math.min(2, z + 0.1))}>Zoom in</Button>
      <Button variant="quiet" onClick={() => setZoom(z => Math.max(0.05, z - 0.1))}>Zoom out</Button>
      <Button variant="quiet" onClick={fit}>Fit plan</Button>
      <label className="rest-check"><input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)}/>Snap to {doc.grid} cm grid</label>
      <Button variant="quiet" disabled={chosen.length < 2} onClick={() => align('left')}>Align left</Button>
      <Button variant="quiet" disabled={chosen.length < 2} onClick={() => align('top')}>Align top</Button>
      <Button variant="quiet" disabled={chosen.length < 3} onClick={distribute}>Distribute</Button>
      <Button variant="quiet" disabled={!chosen.some(e => e.type !== 'table')} onClick={duplicate} title="Ctrl+D">Duplicate</Button>
      <Button variant="danger" disabled={!selection.length} onClick={remove}>Delete</Button>
      <Button disabled={commands.busy || !dirty} onClick={save}>Save draft</Button>
      {can(grants,'layout.publish') && <Button disabled={commands.busy || dirty || !layout && base === 0 || (issues?.length ?? 0) > 0} onClick={publish}
        title={dirty ? 'Save the draft first' : undefined}>Publish</Button>}
    </div>
    {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
    <p className="rest-meta" role="status">Draft revision {base}{dirty ? ' · unsaved changes' : ''}. Coordinates are floor-plan centimetres ({doc.scale.source}). Keys: arrows move, R rotates, Delete removes, Ctrl+D duplicates, Ctrl+Z undo.</p>
    <div className="twin-workspace">
      <div className="twin-palette">
        <h3 className="rest-sub">Registered tables</h3>
        {unplaced.map(t => <Button key={t.id} variant="quiet" onClick={() => add({type:'table', tableId:t.id, w:t.capacity > 4 ? 180 : 90, h:90,
          shape:t.kind === 'round' ? 'round' : 'rect', ...(t.zoneId ? {zoneId:t.zoneId} : {})})}>{t.name} ({t.capacity})</Button>)}
        {!unplaced.length && <p className="rest-meta">All tables are placed.</p>}
        <h3 className="rest-sub">Zone areas</h3>
        {zones.map(z=><Button key={z.id} variant="quiet" onClick={()=>add({type:'zone',zoneId:z.id,label:z.name.slice(0,60),w:250,h:150,shape:'rect'})}>{z.name} area</Button>)}
        <h3 className="rest-sub">Elements</h3>
        {palette.map(p => <Button key={p.type} variant="quiet" onClick={() => add({type:p.type, w:p.w, h:p.h, shape:p.shape, label:p.label})}>{p.label}</Button>)}
      </div>
      <div ref={viewport} className="twin-scroll" role="region" tabIndex={0} aria-label="Layout canvas. Select elements with the list or by clicking.">
        <svg ref={svg} className="twin-canvas editing" width={doc.width * zoom} height={doc.height * zoom} viewBox={`0 0 ${doc.width} ${doc.height}`}
          onPointerMove={moveDrag} onPointerUp={() => {drag.current = undefined}} onPointerDown={() => setSelection([])}>
          <defs><pattern id="grid" width={doc.grid * 10} height={doc.grid * 10} patternUnits="userSpaceOnUse">
            <path d={`M ${doc.grid * 10} 0 L 0 0 0 ${doc.grid * 10}`} className="twin-grid"/></pattern></defs>
          <rect width={doc.width} height={doc.height} className="twin-floor" fill="url(#grid)"/>
          {doc.elements.map(e => <g key={e.id} onPointerDown={ev => startDrag(ev, e.id)} className="twin-handle">
            <Shape element={e} selected={selection.includes(e.id)}/>
            {e.type === 'table' && <text x={e.x} y={e.y + 5} textAnchor="middle">{twin.tables.find(t => t.id === e.tableId)?.name ?? '?'}</text>}
          </g>)}
        </svg>
      </div>
      <aside className="twin-inspector panel">
        <h3 className="rest-sub">Elements ({doc.elements.length})</h3>
        <ul className="rest-list twin-elements">{doc.elements.map(e => <li key={e.id}>
          <label className="rest-check"><input type="checkbox" checked={selection.includes(e.id)} onChange={ev => setSelection(s => ev.target.checked ? [...s, e.id] : s.filter(x => x !== e.id))}/>
            {e.type === 'table' ? twin.tables.find(t => t.id === e.tableId)?.name ?? 'Unknown table' : e.label ?? e.type}</label>
          {issues?.some(i => i.element === e.id) && <small role="note">⚠ {issues.filter(i => i.element === e.id).map(i => i.message).join(' ')}</small>}</li>)}</ul>
        {single && <div className="rest-editor">
          <h3 className="rest-sub">Selected: {single.type}</h3>
          {numeric('x','Centre X (cm)')}{numeric('y','Centre Y (cm)')}{numeric('w','Width (cm)',1)}{numeric('h','Depth (cm)',1)}{numeric('rotation','Rotation (°)')}
          <Choose label="Element zone" value={single.zoneId??''} change={v=>update([single.id],e=>({...e,zoneId:v?Number(v):undefined}))}
            empty={single.type==='zone'?undefined:'No zone'} options={zones.map(z=>({value:z.id,name:z.name}))}/>
          <Choose label="Geometry source" value={single.source} change={v => update([single.id], x => ({...x, source:v as Element['source']}))}
            options={[{value:'manual',name:'Manually configured'},{value:'estimated',name:'Estimated'},{value:'measured',name:'Measured on site'}]}/>
          {single.type !== 'table' && <label className="rest-check"><input type="checkbox" checked={!!single.overlap} onChange={e => update([single.id], x => ({...x, overlap:e.target.checked || undefined}))}/>Approved overlap</label>}
          {single.type === 'table' && <p className="rest-meta">Approved capacity {twin.tables.find(t => t.id === single.tableId)?.capacity} seats is set in Restaurant setup. Chairs drawn here do not change it.</p>}
        </div>}
        {issues && <p className="rest-meta" role="status">{issues.length ? `${issues.length} validation problem(s). Publishing is blocked.` : 'Draft validated: no problems.'}</p>}
        <h3 className="rest-sub">Published versions</h3>
        <ul className="rest-list">{(versions.data ?? []).map(v => <li key={v.id}><span>v{v.version} · {new Date(v.publishedAt).toLocaleString([], {timeZone})}{v.restoredFrom ? ` (restored v${v.restoredFrom})` : ''}</span>
          {can(grants,'layout.publish') && v.version !== versions.data?.[0]?.version && <Button variant="quiet" disabled={dirty || commands.busy} onClick={() => setRestore(v.version)}>Restore</Button>}</li>)}
          {!versions.data?.length && <li className="empty">Not published yet.</li>}</ul>
      </aside>
    </div>
    {restoreVersion && <Confirm title={'Restore version ' + restoreVersion} action="Publish as new version" cancel={() => setRestore(undefined)}
      confirm={async () => {if (await commands.run('REST_LAYOUT_RESTORE', {id:floorId, version:restoreVersion, revision:base, reason:'Restored from version ' + restoreVersion})) {setRestore(undefined)}}}>
      History is kept. The old layout becomes a new published version.</Confirm>}
  </div>
}

