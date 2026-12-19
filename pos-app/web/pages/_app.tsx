import type {AppProps} from 'next/app'
import '../../src/index.css'
import '../../src/design/foundation.css'
import '../../src/design/shell.css'
import '../../src/design/management.css'
import '../../src/design/restaurant.css'

export default function WebApp({Component,pageProps}:AppProps) {
  return <div id="root"><Component {...pageProps}/></div>
}
