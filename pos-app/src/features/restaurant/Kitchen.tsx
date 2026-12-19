import { useEffect, useState } from 'react'
import type { AccessScope } from '../../../shared/types'
import type { RestaurantTicket } from '../../../shared/restaurant'
import { Button } from '../../design/primitives'
import { Choose, Resource, clock, useCommands, useResource, useRevision } from './shared'

const next = {queued:['accepted','Accept'], accepted:['preparing','Start'], preparing:['ready','Ready']} as const
const label:Record<string,string> = {queued:'New', accepted:'Accepted', preparing:'Preparing', ready:'Ready', collected:'Collected', cancelled:'Cancelled'}

// Minute ticker so elapsed timers advance without refetching.
function useMinute() {
  const [now, set] = useState(Date.now())
  useEffect(() => {const t = window.setInterval(() => set(Date.now()), 30000); return () => clearInterval(t)}, [])
  return now
}

export function KitchenDisplay({scope}:{scope?:AccessScope}) {
  const {revision, changed} = useRevision(scope)
  const tickets = useResource<RestaurantTicket[]>('REST_KITCHEN', revision)
  const commands = useCommands(changed)
  const [station, setStation] = useState('')
  const now = useMinute()
  const stations = [...new Map((tickets.data ?? []).map(t => [t.stationId, t.station])).entries()]
  const shown = (tickets.data ?? []).filter(t => !station || String(t.stationId) === station)
  return <section className="rest-kitchen">
    <header className="rest-head"><div><p className="eyebrow">Kitchen display</p><h2>{shown.length} open tickets</h2></div>
      <div className="rest-actions"><Choose label="Station" value={station} change={setStation} empty="All stations"
        options={stations.map(([value, name]) => ({value, name}))}/>
        <Button variant="quiet" onClick={changed}>Refresh</Button></div></header>
    {commands.error && <p role="alert" className="rest-error">{commands.error}</p>}
    <Resource error={tickets.error} loading={!tickets.data} retry={changed}>
      <ol className="rest-tickets">{shown.map(ticket => {
        const age = Math.round((now - new Date(ticket.createdAt).getTime()) / 60000)
        return <li key={ticket.id} data-late={age >= 20 || undefined}>
          <header><strong>{ticket.mode === 'takeaway' ? 'Takeaway' : ticket.tableName ?? 'Unseated'} · #{ticket.orderId}</strong>
            <span>{ticket.station} · {clock(ticket.createdAt,scope?.zone)} · <b>{age} min</b>{age >= 20 ? ' (late)' : ''}</span></header>
          <ul>{ticket.lines.map(line => {
            const step = next[line.status as keyof typeof next]
            return <li key={line.id} data-status={line.status}>
              <div><strong>{line.name}</strong>
                {line.options.map(o => <small key={o.id}>{o.name}{o.prep ? ' — ' + o.prep : ''}</small>)}
                {line.instructions && <small>“{line.instructions}”</small>}
                {line.prep && <small className="rest-meta">{line.prep}</small>}</div>
              <span className="rest-status">{label[line.status] ?? line.status}</span>
              {step && <Button disabled={commands.busy} variant={step[0] === 'ready' ? 'primary' : 'quiet'}
                onClick={() => commands.run('REST_KITCHEN_STEP', {id:line.id, stage:step[0]})}>{step[1]}</Button>}
            </li>
          })}</ul>
        </li>
      })}</ol>
      {!shown.length && <p className="empty">No tickets waiting.</p>}
    </Resource>
  </section>
}
