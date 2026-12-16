export class Problem extends Error {
  constructor(readonly status:number, readonly code:string, message:string) {super(message)}
}
export const denied=()=>new Problem(403,'FORBIDDEN','This operation is not permitted.')
export const expired=()=>new Problem(401,'SESSION_EXPIRED','Please sign in again.')
export const invalid=()=>new Problem(422,'INVALID_INPUT','Check the request fields.')
export const unavailable=()=>new Problem(503,'UNAVAILABLE','Service unavailable. Check the original request before retrying.')

export function failed(message:string) {
  if (/sign in again/i.test(message)) return expired()
  if (/permission|not allowed/i.test(message)) return denied()
  if (/not found|does not exist/i.test(message)) return new Problem(404,'NOT_FOUND','Record not found.')
  if (/operation id already/i.test(message)) return new Problem(409,'KEY_CONFLICT','Operation ID already used with different details.')
  if (/refresh before/i.test(message)) return new Problem(412,'STALE_VERSION','Refresh the record and review the change.')
  if (/changed. review|tax changed/i.test(message)) return new Problem(409,'PRICE_CHANGED','Price or policy changed. Review the bill.')
  if (/unavailable or invalid quantity|negative stock|enough stock/i.test(message))
    return new Problem(409,'INSUFFICIENT_STOCK','Insufficient available stock.')
  if (/already|duplicate|not eligible|exists/i.test(message)) return new Problem(409,'CONFLICT',message)
  if (/payment|exceeds the current/i.test(message)) return new Problem(422,'INVALID_PAYMENT',message)
  if (/check the sale status|something went wrong|could not|internal error/i.test(message)) return unavailable()
  return new Problem(422,'INVALID_INPUT',message || 'Request refused.')
}
