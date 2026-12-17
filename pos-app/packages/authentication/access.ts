import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {get,all,withTx,control,type Db} from '../database/database'
import type {Context} from '../database/context'
import type {AccessScope,User} from '../../shared/types'
import {expired,denied} from '../contracts/problems'
import {effective} from '../permissions/policy'

const digest=(key:string)=>createHash('sha256').update(key).digest()
const active=` FROM branch_members m JOIN tenant_members tm USING(tenant_id,userid)
 JOIN branches b USING(tenant_id,branch_id) JOIN properties p USING(tenant_id,property_id)
 JOIN tenants t USING(tenant_id) JOIN branch_roles r ON r.tenant_id=m.tenant_id AND r.name=m.role_name
 WHERE tm.active AND m.active AND b.status='active' AND p.status='active' AND t.status='active'`
export async function choices(user:number,db:Pick<Db,'all'>={all}){
  return db.all(`SELECT m.tenant_id AS "tenantId",m.branch_id AS "branchId",t.display_name AS business,
    b.name AS branch,b.zone,t.profile,
    (t.profile<>'retail' AND EXISTS(SELECT 1 FROM schema_migrations WHERE version=5)) AS restaurant,
    CASE WHEN tm.is_owner THEN 'Owner' ELSE m.role_name END AS role
    ${active} AND m.userid=$1 ORDER BY m.branch_id`,[user]) as Promise<AccessScope[]>
}
export async function issueScoped(user:User,version:number,device:string,previous?:Context,selection?:{tenantId:number;branchId:number}){
  const token=randomBytes(32).toString('base64url')
  await withTx(async tx=>{
    const scopes=await choices(user.userId,tx)
    const selected=selection?scopes.find(x=>x.tenantId===selection.tenantId&&x.branchId===selection.branchId):scopes[0]
    if(!selected) throw denied()
    if(previous){
      const changed=await tx.run('UPDATE pos_sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL AND deadline>now()',[previous.sessionId])
      if(!changed.rowCount)throw expired()
      await tx.run("INSERT INTO auditlogs(userid,action,entityname,description) VALUES($1,'SCOPE_EXIT','Branch','Session moved')",[user.userId])
    }
    await setScope(tx,selected.tenantId,selected.branchId)
    const minutes=Number((await tx.get("SELECT settingvalue FROM settings WHERE settingkey='SessionTimeoutMinutes'"))?.settingvalue)
    const seconds=60*(Number.isInteger(minutes)&&minutes>=5&&minutes<=480?minutes:30)
    const result=await tx.run(`INSERT INTO pos_sessions(id,digest,userid,auth_version,device,idle_seconds,expires_at,deadline,tenant_id,branch_id)
      SELECT $1,$2,userid,auth_version,$5,$6,now()+make_interval(secs=>$6::integer),CASE WHEN $9::uuid IS NULL THEN now()+interval '12 hours' ELSE (SELECT deadline FROM pos_sessions WHERE id=$9) END,$7,$8
      FROM users WHERE userid=$3 AND auth_version=$4 AND status='Active'`,
      [randomUUID(),digest(token),user.userId,version,device,seconds,selected.tenantId,selected.branchId,previous?.sessionId??null])
    if(result.rowCount!==1) throw expired()
    await tx.run("INSERT INTO auditlogs(userid,action,entityname,description) VALUES($1,$2,'Session','Scoped session issued')",
      [user.userId,previous?'SCOPE_ENTER':'SESSION_STARTED'])
  })
  return token
}
export async function setScope(tx:Db,t:number,b:number){
  await tx.get("SELECT set_config('pos.tenant',$1,true),set_config('pos.branch',$2,true)",[String(t),String(b)])
}

export function scopedAuth(token:string,correlation:string,touch:boolean):Promise<Context>{
  return control(async()=>{
    const proof=digest(token)
    const row=await get(`SELECT s.id,s.device,s.expires_at,s.idle_seconds,u.userid,u.fullname,u.username,u.createdat,u.auth_version,m.role_name,m.denied,
      tm.is_owner,r.grants,m.tenant_id,m.branch_id,b.zone,roles.roleid
      ${active.replace(' WHERE tm.active',` JOIN users u ON u.userid=m.userid
      JOIN roles ON roles.rolename=CASE WHEN tm.is_owner OR m.role_name='Admin' THEN 'Admin' ELSE 'Cashier' END
      JOIN pos_sessions s ON (s.tenant_id,s.branch_id,s.userid)=(m.tenant_id,m.branch_id,m.userid)
      WHERE tm.active`)}
      AND s.digest=$1 AND s.auth_version=u.auth_version AND u.status='Active' AND s.revoked_at IS NULL
      AND least(s.expires_at,s.deadline)>clock_timestamp()`,[proof])
    if(!row)throw expired()
    if(touch&&Date.parse(row.expires_at)-Date.now()<(row.idle_seconds-2)*1000&&!await get(`UPDATE pos_sessions SET expires_at=least(deadline,now()+make_interval(secs=>idle_seconds))
      WHERE id=$1 AND revoked_at IS NULL AND least(expires_at,deadline)>now() RETURNING id`,[row.id]))throw expired()
    const scopes=await choices(row.userid)
    const activeScope=scopes.find(x=>x.branchId===row.branch_id)
    if(!activeScope)throw expired()
    const grants=effective(row.role_name,row.is_owner,row.grants,row.denied)
    const actor:User={userId:row.userid,username:row.username,fullName:row.fullname,roleId:row.roleid,
      roleName:row.is_owner||row.role_name==='Admin'?'Admin':'Cashier',createdAt:row.createdat,status:'Active',
      failedLoginAttempts:0,scopes,activeScope,permissions:grants}
    return {scope:'local',source:'api',actor,sessionId:row.id,device:row.device,correlation,grants,
      tenantId:row.tenant_id,branchId:row.branch_id,owner:row.is_owner,zone:row.zone,proof:proof.toString('hex'),authVersion:row.auth_version}
  })
}
