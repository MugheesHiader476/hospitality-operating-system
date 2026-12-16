import pg from 'pg'
import {execution,transactionTimes} from './context'
import { PublicError } from '../utils/safeErrors'
import { AsyncLocalStorage } from 'node:async_hooks'
import { logger } from '../utils/logger'

export function configuration(env = process.env) {
  const { POS_ENV: mode, POS_PG_HOST: host, POS_PG_DB: database, POS_PG_USER: user, POS_PG_PASSWORD: password } = env
  const port = Number(env.POS_PG_PORT)
  if (!mode || !['development','production','test'].includes(mode) ||
      !host || !/^(?:[a-zA-Z0-9.:-]+|\/[\w./-]+)$/.test(host) ||
      !database || !/^[\w-]+$/.test(database) || !user || !/^[\w-]+$/.test(user) ||
      !password || !password.trim() || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Explicit POS environment and PostgreSQL configuration required.')
  if (mode === 'production' && (Buffer.byteLength(password) < 16 || user.toLowerCase()==='postgres'))
    throw new Error('Use a dedicated PostgreSQL account and a strong production secret.')
  if (mode === 'test' && (!/^[a-f0-9]{24}$/.test(env.POS_TEST_ID || '') ||
      host !== '/tmp/sspg-' + env.POS_TEST_ID || database !== 'test_' + env.POS_TEST_ID ||
      user !== (env.POS_PREPARED==='yes'?'runtime_':'tester_') + env.POS_TEST_ID || port !== 5432 || !env.POS_TEST_MARKER))
    throw new Error('Unsafe test configuration.')
  const remote = !host.startsWith('/') && !['localhost','127.0.0.1','::1'].includes(host)
  return { host, port, database, user, password, ssl: remote ? { rejectUnauthorized: true } : false }
}

// Decimal columns are decoded only at the DTO boundary. Reject silent precision loss.
function decimal(value: string) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || Math.abs(numeric) > Number.MAX_SAFE_INTEGER / 100 ||
      (/^-?\d+\.\d{2}$/.test(value) && numeric.toFixed(2) !== value))
    throw new RangeError('Numeric result outside supported range')
  return numeric
}
const types = {
  getTypeParser(oid: number, format?: 'text' | 'binary') {
    if (format !== 'binary') {
      if (oid === pg.types.builtins.NUMERIC) return decimal
      if (oid === pg.types.builtins.INT8) return (value: string) => {
        const result = Number(value)
        if (!Number.isSafeInteger(result)) throw new RangeError('Invalid integer result')
        return result
      }
      if (oid === pg.types.builtins.DATE) return (value: string) => value
      if (oid === pg.types.builtins.TIMESTAMPTZ) return (value: string) => new Date(value).toISOString()
    }
    return pg.types.getTypeParser(oid, format)
  }
}

let pool: pg.Pool | undefined
const scope = new AsyncLocalStorage<Db>()

export function getDb(): pg.Pool {
  if (!pool) throw new Error('Database unavailable')
  return pool
}

export function initDb() {
  if (pool) return pool
  pool = new pg.Pool({
    ...configuration(), types, max: 12, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000,
    statement_timeout: 30000, idle_in_transaction_session_timeout: 30000,
    options: '-c search_path=public -c timezone=' + Intl.DateTimeFormat().resolvedOptions().timeZone
  })
  pool.on('connect', client => client.on('error', () => logger.error('PostgreSQL client disconnected')))
  pool.on('error', () => logger.error('PostgreSQL connection failed'))
  return pool
}

export async function closeDb() {
  const current = pool
  pool = undefined
  await current?.end()
}

type Row = Record<string, any>
export type QueryResult = { rows: Row[]; rowCount: number }
export type Db = {
  all: (sql: string, params?: unknown[]) => Promise<Row[]>
  get: (sql: string, params?: unknown[]) => Promise<Row | undefined>
  run: (sql: string, params?: unknown[]) => Promise<QueryResult>
}

function executor(query: (sql: string, params: unknown[]) => Promise<pg.QueryResult>): Db {
  return {
    all: async (sql, params=[]) => (await query(sql,params)).rows,
    get: async (sql, params=[]) => (await query(sql,params)).rows[0],
    run: async (sql, params=[]) => {
      const result = await query(sql,params)
      return { rows:result.rows, rowCount:result.rowCount ?? 0 }
    }
  }
}
const outside = executor((sql, params) => getDb().query(sql,params))
export const all: Db['all'] = (...args) => (scope.getStore() ?? outside).all(...args)
export const get: Db['get'] = (...args) => (scope.getStore() ?? outside).get(...args)
export const run: Db['run'] = (...args) => (scope.getStore() ?? outside).run(...args)

export async function withTx<T>(work: (tx: Db) => Promise<T>): Promise<T> {
  if (scope.getStore()) throw new Error('Nested transaction not allowed')
  const client = await getDb().connect()
  const started=performance.now()
  let broken = false
  try {
    await client.query('BEGIN')
    const tx = executor((sql,params) => client.query(sql,params))
    const context=execution.getStore()
    if (context && (context.operationId || context.write)) {
      await tx.get("SELECT set_config('pos.actor',$1,true),set_config('pos.correlation',$2,true),set_config('pos.source',$3,true)",
        [String(context.actor?.userId ?? ''),context.correlation,context.source])
      if (context.receipt?.kind==='USERS_UPDATE') await tx.get('SELECT pg_advisory_xact_lock(146008,2)')
      if (context.actor && context.sessionId) {
        const actor=await tx.get(`SELECT 1 FROM users u JOIN pos_sessions s USING(userid)
          WHERE u.userid=$1 AND u.status='Active' AND u.auth_version=s.auth_version AND s.id=$2
          AND s.revoked_at IS NULL AND least(s.deadline,s.expires_at)>now() FOR SHARE OF u,s`,
          [context.actor.userId,context.sessionId])
        if (!actor) throw new PublicError('Please sign in again.')
      }
    }
    // Administrative mutations return a simple success acknowledgement. Cache that
    // acknowledgement in the same transaction. Financial commands store richer results.
    const receipt=context?.receipt
    let duplicate=false
    if (receipt && context?.actor) {
      await tx.get('SELECT pg_advisory_xact_lock(hashtextextended($1,1))',[context.operationId])
      const previous=await tx.get('SELECT actor,kind,digest FROM command_receipts WHERE operation_id=$1',[context.operationId])
      if (previous && (previous.actor!==context.actor.userId || previous.kind!==receipt.kind || previous.digest!==receipt.digest))
        throw new PublicError('Operation ID already used with different details.')
      duplicate=!!previous
    }
    const result = duplicate ? undefined as T : await scope.run(tx, () => work(tx))
    if (receipt && context?.actor && !duplicate)
      await tx.run(`INSERT INTO command_receipts(operation_id,actor,kind,digest,outcome) VALUES($1,$2,$3,$4,'null')`,
        [context.operationId,context.actor.userId,receipt.kind,receipt.digest])
    const commit = await client.query('COMMIT')
    if (commit.command !== 'COMMIT') throw new Error('Transaction was aborted')
    return result
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { broken = true }
    throw error
  } finally {
    client.release(broken)
    transactionTimes.push(performance.now()-started)
    if (transactionTimes.length>2048) transactionTimes.shift()
  }
}
