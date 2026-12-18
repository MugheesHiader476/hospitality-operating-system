import bcrypt from 'bcryptjs'
import {passwordError} from '../security/password'
import {assignable,channelOnly,effective} from '../permissions/policy'
import type {Context} from '../database/context'
import {withTx,type Db} from '../database/database'
import {setScope} from '../authentication/access'
import {invalid,denied,Problem} from '../contracts/problems'
import type {Operation} from '../contracts/routes'
import {auditService} from './auditService'

const missing=()=>new Problem(404,'NOT_FOUND','Record not found.')
const data=(data:unknown)=>({success:true,data})
const ok={success:true}
const controlOps=['SCOPE_SWITCH','SCOPES','TENANT_REGISTER','TENANT_INFO','TENANT_EDIT','PROPERTIES_LIST','PROPERTY_EDIT',
  'PROPERTY_ADD','BRANCH_LIST','BRANCH_EDIT','BRANCH_ADD','ACCESS_ROLES','ROLE_SAVE','MEMBERSHIPS','MEMBERSHIP_SET','CONFIG','PREFERENCES']
export function usesControl(op:Operation){
  return controlOps.includes(op)||op.startsWith('AUTH_')||op.startsWith('USERS_')
}
async function newBranch(tx:Db,t:number,owner:number,p:Record<string,any>){
  const row=await tx.get(`INSERT INTO branches(tenant_id,property_id,code,name,zone,locale,contact,config)
    SELECT tenant_id,property_id,$3,$4,$5,$6,$7,$8 FROM properties
    WHERE tenant_id=$1 AND property_id=$2 AND status='active' RETURNING branch_id`,
    [t,p.propertyId,p.code,p.name,p.zone,p.locale,p.contact,p.config])
  if(!row)throw missing()
  const b=row.branch_id
  await setScope(tx,t,b)
  await tx.run('INSERT INTO branch_streams(tenant_id,branch_id) VALUES($1,$2)',[t,b])
  await tx.run("INSERT INTO branch_members(tenant_id,branch_id,userid,role_name) VALUES($1,$2,$3,'Admin')",[t,b,owner])
  const defaults={ShopName:p.name,ShopAddress:'',ShopPhone:p.contact,ShopEmail:'',Currency:'PKR',CurrencySymbol:'Rs',
    InvoicePrefix:'POS',TaxPercent:'0',CashierMaxDiscountPercent:'5',AdminMaxDiscountPercent:'100',SessionTimeoutMinutes:'30',
    ReceiptHeaderMessage:'Original sale receipt',ReceiptFooterMessage:'',ReceiptShowPhone:'true',ReceiptShowAddress:'true',
    LowStockThreshold:'10',BackupFolderPath:'Backups',BackupRetentionDays:'30',AutoBackupEnabled:'false',MinimumDataRetentionDays:'365'}
  await tx.run('INSERT INTO settings(settingkey,settingvalue) SELECT key,value FROM jsonb_each_text($1::jsonb)',[defaults])
  await auditService.log('BRANCH_CREATED','Branch','Branch initialized',owner,String(b),tx)
  return b
}
export async function organization(op:Operation,p:Record<string,any>,ctx:Context){
  const t=ctx.tenantId!,b=ctx.branchId!,actor=ctx.actor?.userId!
  if(op!=='TENANT_REGISTER'&&!b)throw denied()
  if(p.zone && !/^[A-Za-z]/.test(p.zone))throw invalid()
  return withTx(async tx=>{
    const audit=(action:string,entity:string,id?:string)=>auditService.log(action,entity,op,actor,id,tx)
    if(p.zone&&!await tx.get('SELECT 1 FROM pg_timezone_names WHERE name=$1',[p.zone])) throw invalid()
    switch(op){
      case 'TENANT_REGISTER':{
        const {username,plainPassword,fullName}=p.owner
        if(!/^[A-Za-z0-9._-]{3,50}$/.test(username)||passwordError(plainPassword)||fullName.trim().length<2)throw invalid()
        if(!await tx.get('SELECT 1 FROM tenant_members WHERE is_owner LIMIT 1')) throw denied()
        const tenantId=(await tx.get(`INSERT INTO tenants(code,display_name,legal_name,profile,contact,config)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING tenant_id`,[p.code,p.displayName,p.legalName,p.profile,p.contact,p.config]))!.tenant_id
        const id=(await tx.get(`INSERT INTO users(username,passwordhash,fullname,roleid)
          SELECT $1,$2,$3,roleid FROM roles WHERE rolename='Admin' RETURNING userid`,
          [username,await bcrypt.hash(plainPassword,12),fullName]))!.userid
        await tx.run("INSERT INTO branch_roles VALUES($1,'Admin','{}'),($1,'Cashier','{}')",[tenantId])
        await tx.run('INSERT INTO tenant_members(tenant_id,userid,is_owner) VALUES($1,$2,true)',[tenantId,id])
        const propertyId=(await tx.get('INSERT INTO properties(tenant_id,name) VALUES($1,$2) RETURNING property_id',[tenantId,p.displayName]))!.property_id
        const branchId=await newBranch(tx,tenantId,id,{...p,propertyId,name:p.displayName,code:'MAIN',config:{}})
        await tx.run("INSERT INTO categories(categoryname) VALUES('General')")
        await auditService.log('TENANT_CREATED','Tenant','Controlled provisioning',id,String(tenantId),tx)
        return data({tenantId,branchId})
      }
      case 'TENANT_INFO':return data(await tx.get(`SELECT tenant_id AS "tenantId",code,display_name AS "displayName",
        legal_name AS "legalName",contact,profile,currency,status,config FROM tenants WHERE tenant_id=$1`,[t]))
      case 'TENANT_EDIT':
        await tx.run('UPDATE tenants SET display_name=$2,legal_name=$3,contact=$4,config=$5 WHERE tenant_id=$1',
          [t,p.displayName,p.legalName,p.contact,p.config])
        await audit('TENANT_UPDATED','Tenant',String(t));return ok
      case 'PROPERTIES_LIST':return data(await tx.all('SELECT property_id AS "propertyId",name,address,status,config FROM properties WHERE tenant_id=$1 ORDER BY property_id',[t]))
      case 'PROPERTY_ADD':{
        const row=await tx.get('INSERT INTO properties(tenant_id,name,address,config) VALUES($1,$2,$3,$4) RETURNING property_id AS "propertyId"',[t,p.name,p.address,p.config])
        await audit('PROPERTY_CREATED','Property',String(row!.propertyId));return data(row)
      }
      case 'PROPERTY_EDIT':
        if(p.status==='suspended'&&await tx.get('SELECT 1 FROM branches WHERE tenant_id=$1 AND property_id=$2 AND branch_id=$3',[t,p.id,b]))throw denied()
        if(!(await tx.run('UPDATE properties SET name=$3,address=$4,config=$5,status=$6 WHERE tenant_id=$1 AND property_id=$2',
          [t,p.id,p.name,p.address,p.config,p.status])).rowCount)throw missing()
        if(p.status==='suspended')await tx.run(`UPDATE pos_sessions s SET revoked_at=now() FROM branches x
          WHERE x.tenant_id=$1 AND x.property_id=$2 AND s.tenant_id=x.tenant_id AND s.branch_id=x.branch_id AND s.revoked_at IS NULL`,[t,p.id])
        await audit('PROPERTY_UPDATED','Property',String(p.id));return ok
      case 'BRANCH_LIST':return data(await tx.all(`SELECT branch_id AS "branchId",property_id AS "propertyId",name,code,zone,locale,contact,config,status
        FROM branches WHERE tenant_id=$1 ORDER BY branch_id`,[t]))
      case 'BRANCH_ADD':return data({branchId:await newBranch(tx,t,actor,p)})
      case 'BRANCH_EDIT':
        if(p.id===b&&p.status!=='active')throw denied()
        if(!(await tx.run(`UPDATE branches SET name=$3,code=$4,zone=$5,locale=$6,contact=$7,config=$8,status=$9,property_id=$10
          WHERE tenant_id=$1 AND branch_id=$2 AND EXISTS(SELECT FROM properties WHERE tenant_id=$1 AND property_id=$10 AND status='active')`,
          [t,p.id,p.name,p.code,p.zone,p.locale,p.contact,p.config,p.status,p.propertyId])).rowCount)throw missing()
        if(p.status==='suspended')await tx.run('UPDATE pos_sessions SET revoked_at=now() WHERE tenant_id=$1 AND branch_id=$2 AND revoked_at IS NULL',[t,p.id])
        await audit('BRANCH_UPDATED','Branch',String(p.id));return ok
      case 'MEMBERSHIPS':return data(await tx.all(`SELECT userid AS "userId",username,m.role_name AS role,m.active,tm.is_owner AS owner,m.denied
        FROM branch_members m JOIN tenant_members tm USING(tenant_id,userid) JOIN users USING(userid)
        WHERE m.tenant_id=$1 AND m.branch_id=$2`,[t,b]))
      case 'MEMBERSHIP_SET':{
        if(!ctx.owner||p.denied.some((g:string)=>!assignable.includes(g)))throw denied()
        const user=await tx.get('SELECT userid FROM users WHERE lower(username)=lower($1) FOR UPDATE',[p.username])
        if(!user||!await tx.get('SELECT 1 FROM branch_roles WHERE tenant_id=$1 AND name=$2 FOR SHARE',[t,p.role]))throw missing()
        if(await tx.get('SELECT 1 FROM tenant_members WHERE tenant_id=$1 AND userid=$2 AND is_owner',[t,user.userid]))throw denied()
        await tx.run('INSERT INTO tenant_members(tenant_id,userid) VALUES($1,$2) ON CONFLICT DO NOTHING',[t,user.userid])
        await tx.run(`INSERT INTO branch_members(tenant_id,branch_id,userid,role_name,active,denied)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(tenant_id,branch_id,userid)
          DO UPDATE SET active=excluded.active,role_name=excluded.role_name,denied=excluded.denied`,[t,b,user.userid,p.role,p.active,p.denied])
        await tx.run('UPDATE pos_sessions SET revoked_at=now() WHERE tenant_id=$1 AND branch_id=$2 AND userid=$3 AND revoked_at IS NULL',[t,b,user.userid])
        await audit('ACCESS_CHANGED','Membership',String(user.userid));return ok
      }
      case 'PERMISSIONS':return data(assignable)
      case 'ACCESS_ROLES':return data((await tx.all('SELECT name,grants FROM branch_roles WHERE tenant_id=$1',[t]))
        .map(row=>({...row,grants:effective(row.name,false,row.grants,[])})))
      case 'ROLE_SAVE':
        if(!ctx.owner||['admin','cashier','owner'].includes(p.name.trim().toLowerCase())||
          // Owners delegate only grants they hold, except the customer channel grant, which no staff account holds.
          // A channel role holds that grant alone, so a staff account can never double as the anonymous guest channel.
          p.grants.some((g:string)=>!assignable.includes(g)||!ctx.grants.includes(g)&&!channelOnly.includes(g))||
          p.grants.some((g:string)=>channelOnly.includes(g))&&p.grants.some((g:string)=>!channelOnly.includes(g)))throw denied()
        await tx.run(`INSERT INTO branch_roles(tenant_id,name,grants) VALUES($1,$2,$3)
          ON CONFLICT(tenant_id,name) DO UPDATE SET grants=excluded.grants`,[t,p.name,p.grants])
        await tx.run(`UPDATE pos_sessions s SET revoked_at=now() FROM branch_members m
          WHERE (s.tenant_id,s.branch_id,s.userid)=(m.tenant_id,m.branch_id,m.userid)
          AND m.tenant_id=$1 AND m.role_name=$2 AND s.revoked_at IS NULL`,[t,p.name])
        await audit('ACCESS_CHANGED','Role',p.name);return ok
      case 'CONFIG':return data((await tx.get(`SELECT '{"timeFormat":"24h","retentionDays":365}'::jsonb ||
        t.config || p.config || b.config || m.preferences AS value FROM branches b JOIN tenants t USING(tenant_id)
        JOIN properties p USING(tenant_id,property_id) JOIN branch_members m USING(tenant_id,branch_id)
        WHERE m.tenant_id=$1 AND m.branch_id=$2 AND m.userid=$3`,[t,b,actor]))!.value)
      case 'PREFERENCES':
        await tx.run('UPDATE branch_members SET preferences=$4 WHERE tenant_id=$1 AND branch_id=$2 AND userid=$3',[t,b,actor,p])
        await audit('PREFERENCES_UPDATED','User',String(actor));return ok
      case 'DEVICES':return data(await tx.all('SELECT id,kind,label,last_seen AS "lastSeen",revoked_at AS "revokedAt",config FROM devices ORDER BY label'))
      case 'DEVICE_ADD':{
        const row=await tx.get('INSERT INTO devices(kind,label,config,registered_by) VALUES($1,$2,$3,$4) RETURNING id',[p.kind,p.label,p.config,actor])
        await audit('DEVICE_REGISTERED','Device',row!.id);return data(row)
      }
      case 'DEVICE_SEEN':case 'DEVICE_REVOKE':
        if(!(await tx.run(`UPDATE devices SET ${op==='DEVICE_SEEN'?'last_seen':'revoked_at'}=now() WHERE id=$1 AND revoked_at IS NULL`,[p.deviceId])).rowCount)throw missing()
        await audit(op==='DEVICE_SEEN'?'DEVICE_SEEN':'DEVICE_REVOKED','Device',p.deviceId);return ok
      case 'CATALOGUE':return data(await tx.all('SELECT catalogue_id AS "catalogueId",name,categoryid AS "categoryId" FROM catalogue ORDER BY name'))
      case 'CATEGORY_CREATE':{
        const row=await tx.get('INSERT INTO categories(categoryname) VALUES($1) RETURNING categoryid AS "categoryId"',[p.name])
        await audit('CATEGORY_CREATED','Category',String(row!.categoryId));return data(row)
      }
      default:throw denied()
    }
  })
}
