import Head from 'next/head'
import dynamic from 'next/dynamic'

const Workspace = dynamic(() => import('../lib/Workspace'), {
  ssr:false,
  loading:()=> <main className="panel" role="status">Connecting to SecureStore…</main>,
})

export default function Home() {
  return <>
    <Head><title>SecureStore POS</title><meta name="viewport" content="width=device-width, initial-scale=1"/></Head>
    <Workspace/>
  </>
}
