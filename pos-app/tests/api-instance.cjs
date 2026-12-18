// A second, independent API process against the same guarded disposable database (multi-instance checks).
// The parent ran the full guard as the database owner; this child runs as the runtime role, so it re-checks the
// private socket directory and marker before connecting.
const fs=require('node:fs')
const env=process.env
const dir='/tmp/sspg-'+env.POS_TEST_ID
if(!/^[a-f0-9]{24}$/.test(env.POS_TEST_ID||'')||env.POS_ENV!=='test'||env.POS_PG_HOST!==dir||env.POS_PREPARED!=='yes'||
  fs.readFileSync(dir+'/identity','utf8')!==env.POS_TEST_MARKER) throw Error('Test target refused')
require('../services/core-api/dist/services/core-api/main').start({quiet:true}).then(server=>{
  process.stdout.write(JSON.stringify({base:server.base})+'\n')
  process.stdin.on('end',async()=>{await server.close();process.exit(0)})
  process.stdin.resume()
},error=>{console.error(error.message);process.exit(1)})
