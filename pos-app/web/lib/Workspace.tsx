import {useEffect,useState} from 'react'
import type {User} from '../../shared/types'
import POSPage from '../../src/pages/POSPage'
import {BrowserTransport} from './browser'

export default function Workspace(){
  const [restored,setRestored]=useState<{user:User|null}>()
  useEffect(()=>{
    const transport=new BrowserTransport()
    window.api=transport.api
    let mounted=true
    transport.restore().then(user=>{if(mounted)setRestored({user})})
    return ()=>{mounted=false;transport.dispose();if(window.api===transport.api)delete window.api}
  },[])
  if(!restored)return <main role="status" className="panel">Checking your session…</main>
  return <POSPage initialUser={restored.user} browser/>
}
