const fs = require('node:fs')
const { execFileSync } = require('node:child_process')

// Never perform even a probe against an inherited app DSN.
function guard(env = process.env) {
  const id = env.POS_TEST_ID
  const dir = '/tmp/sspg-' + id
  if (!/^[a-f0-9]{24}$/.test(id || '') || env.POS_ENV !== 'test' ||
      env.POS_PG_HOST !== dir || env.POS_PG_PORT !== '5432' ||
      env.POS_PG_DB !== 'test_' + id || env.POS_PG_USER !== 'tester_' + id ||
      !env.POS_PG_PASSWORD || !env.POS_TEST_MARKER) throw Error('Test target refused')
  const stat = fs.lstatSync(dir)
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) ||
      !fs.lstatSync(dir + '/.s.PGSQL.5432').isSocket() ||
      fs.readFileSync(dir + '/identity', 'utf8') !== env.POS_TEST_MARKER) throw Error('Test directory refused')
  const result = execFileSync('psql', ['-XAtw', '-h', dir, '-p', '5432', '-U', env.POS_PG_USER, '-d', env.POS_PG_DB,
    '-c', "SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database() AND inet_server_addr() IS NULL AND current_setting('listen_addresses')='' AND current_user=pg_get_userbyid(datdba)"],
    { env: { PATH: env.PATH, PGPASSWORD: env.POS_PG_PASSWORD, PGOPTIONS: '-c default_transaction_read_only=on' }, timeout: 5000, stdio: ['ignore','pipe','pipe'] })
  if (result.toString().trim() !== env.POS_TEST_MARKER) throw Error('Database identity refused')
}
module.exports = guard
