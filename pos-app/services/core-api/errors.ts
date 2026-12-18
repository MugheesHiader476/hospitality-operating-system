import {Problem,invalid,unavailable} from '../../packages/contracts/problems'

// SF-P5-01. Pure classification of thrown errors into sanitized client problems.
// Only genuinely transient failures are retryable (503 + Retry-After). Permanent defects such as a missing
// privilege or an undefined column are 500s that operators must fix; a retry would fail the same way.
// The client never sees SQL, constraint names, key values or driver messages. The protected log record
// carries the SQLSTATE, constraint and table names only: never err.detail, which holds key values (e.g. emails).

export type Classified = {problem:Problem; retryable:boolean; log?:{kind:string; sqlstate?:string; constraint?:string; table?:string}}

const transientSocket = new Set(['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','ENOTCONN','EHOSTUNREACH','ENETUNREACH','EAI_AGAIN'])
const configuration = () => new Problem(500,'CONFIGURATION','The service is misconfigured. Contact the administrator; retrying will not help.')
const internal = () => new Problem(500,'INTERNAL','The operation could not be completed.')
const concurrency = () => new Problem(503,'CONCURRENT_UPDATE','A concurrent change prevented this operation. It was not applied; retry with the same request ID.')

function sqlstate(error:any):string|undefined {
  const code = error?.code
  return typeof code==='string' && /^[0-9A-Z]{5}$/.test(code) ? code : undefined
}

export function classify(error:any):Classified {
  if (error instanceof Problem) return {problem:error, retryable:error.status===503}
  if (error?.name==='PublicError' && error.message==='Please sign in again.')
    return {problem:new Problem(401,'SESSION_EXPIRED','Please sign in again.'), retryable:false}
  const status = error?.statusCode ?? error?.status
  const state = sqlstate(error)
  if (state) {
    const log = {kind:'database', sqlstate:state, constraint:typeof error.constraint==='string'?error.constraint:undefined,
      table:typeof error.table==='string'?error.table:undefined}
    const cls = state.slice(0,2)
    // Integrity: permanent for this request.
    if (state==='23505') return {problem:new Problem(409,'CONFLICT','A matching record already exists.'), retryable:false, log}
    // Exclusion violation: a physical table already carries an overlapping claim (booking conflict).
    if (state==='23P01') return {problem:new Problem(409,'TABLE_TAKEN','That table is already committed for an overlapping time.'), retryable:false, log}
    if (state==='23503') return {problem:new Problem(422,'INVALID_REFERENCE','A referenced record does not exist in this branch.'), retryable:false, log}
    if (cls==='23' || cls==='22') return {problem:invalid(), retryable:false, log}
    // Transaction conflicts: the transaction rolled back, so a retry with the same idempotency key is safe.
    if (state==='40001' || state==='40P01' || state==='55P03') return {problem:concurrency(), retryable:true, log}
    if (cls==='40') return {problem:concurrency(), retryable:true, log}
    // Connection interruption, server shutdown, resource exhaustion, cancelled statement.
    if (cls==='08' || cls==='53' || ['57P01','57P02','57P03','57014'].includes(state)) return {problem:unavailable(), retryable:true, log}
    // Privilege, authentication to the database, undefined objects, syntax: deployment or code defects.
    if (state==='42501' || cls==='28' || cls==='3D' || cls==='42' || cls==='0A' || cls==='XX' || cls==='58')
      return {problem:configuration(), retryable:false, log}
    return {problem:internal(), retryable:false, log}
  }
  if (typeof error?.code==='string' && transientSocket.has(error.code)) return {problem:unavailable(), retryable:true, log:{kind:'socket', sqlstate:error.code}}
  if (status===404) return {problem:new Problem(404,'NOT_FOUND','Resource not found.'), retryable:false}
  if (status===413) return {problem:new Problem(413,'TOO_LARGE','Request too large.'), retryable:false}
  if (status===400) return {problem:new Problem(400,'MALFORMED','Invalid request body.'), retryable:false}
  // node-postgres pool/connection failures and a closed or not-yet-open pool carry no SQLSTATE.
  if (/^Database unavailable$|cannot use a pool after calling end|connection terminated|timeout exceeded when trying to connect|connection (?:refused|reset)|client has encountered a connection error|Connection terminated unexpectedly/i.test(error?.message ?? ''))
    return {problem:unavailable(), retryable:true, log:{kind:'connection'}}
  return {problem:internal(), retryable:false, log:{kind:'internal'}}
}
