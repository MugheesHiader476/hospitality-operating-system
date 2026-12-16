import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {scopedAuth} from './access'
import {get,withTx,scoped} from '../database/database'
import {permissions} from '../permissions/policy'
import {expired} from '../contracts/problems'
import {auditService} from '../pos-core/auditService'
import type {Context} from '../database/context'
import type {User} from '../../shared/types'

const digest=(token:string)=>createHash('sha256').update(token).digest()
export function sameSecret(actual?:string,expected?:string) {
  return !!expected && expected.length>=32 && !!actual && timingSafeEqual(digest(actual),digest(expected))
}

export async function issue(user:User,version:number,device:string) {
  const token=randomBytes(32).toString('base64url')
  await withTx(async tx=>{
    const row=await tx.get("SELECT settingvalue FROM settings WHERE settingkey='SessionTimeoutMinutes'")
    const minutes=Number(row?.settingvalue)
    const seconds=60*(Number.isInteger(minutes)&&minutes>=5&&minutes<=480?minutes:30)
    const result=await tx.run(`INSERT INTO pos_sessions(id,digest,userid,auth_version,device,idle_seconds,expires_at,deadline)
      SELECT $1,$2,userid,auth_version,$5,$6,now()+make_interval(secs=>$6::integer),now()+interval '12 hours'
      FROM users WHERE userid=$3 AND auth_version=$4 AND status='Active'`,
      [randomUUID(),digest(token),user.userId,version,device,seconds])
    if (result.rowCount!==1) throw expired()
    await auditService.log('SESSION_STARTED','Session','Session issued',user.userId,undefined,tx)
  })
  return token
}

export async function authenticate(token:string|undefined,source:Context['source'],correlation:string,touch=true):Promise<Context> {
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) throw expired()
  if(scoped())return scopedAuth(token,correlation,touch)
  const row=await get(`SELECT s.id,s.device,s.expires_at,s.deadline,u.userid,u.username,u.fullname,u.roleid,
    r.rolename,u.createdat FROM pos_sessions s JOIN users u USING(userid) JOIN roles r USING(roleid)
    WHERE s.digest=$1 AND s.auth_version=u.auth_version AND u.status='Active' AND s.revoked_at IS NULL
      AND least(s.expires_at,s.deadline)>clock_timestamp()`,[digest(token)])
  if (!row || Math.min(Date.parse(row.expires_at),Date.parse(row.deadline))<=Date.now()) throw expired()
  if (touch && !await get(`UPDATE pos_sessions SET expires_at=least(deadline,now()+make_interval(secs=>idle_seconds))
    WHERE id=$1 AND revoked_at IS NULL AND least(expires_at,deadline)>now() RETURNING id`,[row.id])) throw expired()
  const actor:User={userId:row.userid,username:row.username,fullName:row.fullname,roleId:row.roleid,roleName:row.rolename,
    status:'Active',failedLoginAttempts:0,createdAt:row.createdat}
  return {scope:'local',source,actor,sessionId:row.id,device:row.device,correlation,grants:permissions(actor.roleName)}
}
export async function revoke(context:Context) {
  await withTx(async tx=>{
    await tx.run('UPDATE pos_sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',[context.sessionId])
    await auditService.log('SESSION_REVOKED','Session','Session closed',context.actor!.userId,undefined,tx)
  })
  return {success:true,message:'Signed out successfully.'}
}
