import {ArrowRight, KeyRound} from 'lucide-react'
import type {ReactNode} from 'react'
import {Brand, Theme} from '../design/primitives'

// An engraved flame. Curves are generated once, independent of application data.
export const engraving=<svg className="engraving" aria-hidden="true" viewBox="0 0 620 640" fill="none">
  <defs><linearGradient id="copper" x2="0" y2="1"><stop stopColor="#ffcc86"/><stop offset=".44" stopColor="#ff8141"/><stop offset="1" stopColor="#e1451a"/></linearGradient></defs>
  <g stroke="#f2a967" opacity=".27">
    {[190,223,228,270,300].map(r=><circle key={r} cx="310" cy="315" r={r} strokeWidth=".7"/>)}
    {Array.from({length:120},(_,i)=><path key={i} transform={`rotate(${i*3} 310 315)`} d={i%10?'M310 87v6':'M310 87v14'}/>)}
  </g>
  <g stroke="url(#copper)" strokeWidth="1.35">{Array.from({length:62},(_,i)=>{
    const t=i/61
    return <path key={i} d={`M${308+t*14} 527 C${55+t*344} ${406-t*88} ${337-t*134} ${287+t*40} ${278+t*51} ${63+282*t} C${531-158*t} ${262+t*194} ${179+328*t} ${303+108*t} ${472-t*140} ${258+87*t} Q${526-149*t} ${472-57*t} ${308+t*14} 527`}/>
  })}</g>
  {Array.from({length:58},(_,i)=><circle key={i} cx={105+i*97%410} cy={62+i*31%390} r={i%4===0?2:1} fill="#ff8646"/>)}
</svg>

export function Access({children,setup}:{children:ReactNode;setup:boolean}){
  return <main className="access">
    <section className="folio"><Brand/>{engraving}
      <div className="folio-caption"><div className="eyebrow">SecureStore &nbsp; / &nbsp; Point of sale</div>
        <div className="display">At the counter<span>.</span></div></div>
    </section>
    <section className="gate"><div className="row"><Brand/><Theme/></div>
      <div className="gate-form"><p className="eyebrow"><KeyRound size={14}/> Staff access</p>
      <h1>{setup?'Create admin':'Sign in'}<span>.</span></h1>
      <p className="hint">{setup?'Set up the first administrator for this installation.':'Enter your credentials to open your workspace.'}</p>
      {children}</div>
      <div className="meta">SecureStore POS &nbsp; <ArrowRight size={14}/> &nbsp; {setup?'Setup':'Staff login'}</div>
    </section>
  </main>
}
