import {infrastructure} from './v3'
import {createHash} from 'node:crypto'
import {withTx,type Db} from './database'
import {verifyInstalledSchema} from './migrations'

export const scopedTables=['products','customers','sales','saleitems','payments','inventorytransactions',
  'auditlogs','backuplogs','productbackups','settings','command_receipts','invoice_counters','pos_outbox','pos_inbox']
export const additions=['tenants','properties','branches','tenant_members','branch_roles','branch_members',
  'catalogue','devices','branch_streams','identity_audit']
const pair='tenant_id,branch_id'
const setting=(field:string)=>`nullif(current_setting('pos.${field}',true),'')::integer`
const tenant=setting('tenant'),branch=setting('branch')
const status="status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended'))"
const config="config jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(config)='object')"
const fk=(from:string,key:string,to:string,id=key)=>`ALTER TABLE ${from} ADD FOREIGN KEY(${pair},${key}) REFERENCES ${to}(${pair},${id});`
const capture=infrastructure.slice(infrastructure.indexOf('CREATE FUNCTION pos_capture'),infrastructure.indexOf('CREATE CONSTRAINT TRIGGER'))
  .replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION')
  .replace("UPDATE pos_authority SET head=head+1 WHERE scope='local'",
    'UPDATE branch_streams SET head=head+1 WHERE branch_id=NEW.branch_id AND tenant_id=NEW.tenant_id')
  .replace('INSERT INTO pos_outbox(seq','INSERT INTO pos_outbox(tenant_id,branch_id,seq')
  .replace('VALUES (sequence_no','VALUES (NEW.tenant_id,NEW.branch_id,sequence_no')
  .replace("WHEN 'USER_UNLOCKED'", "WHEN 'DEVICE_REGISTERED' THEN 'device.registered' WHEN 'DEVICE_REVOKED' THEN 'device.revoked' WHEN 'ACCESS_CHANGED' THEN 'access.changed' WHEN 'USER_UNLOCKED'")
const schema=`
CREATE TABLE tenants (
 tenant_id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,code text UNIQUE NOT NULL,legal_name text NOT NULL,
 display_name text NOT NULL,profile text NOT NULL CHECK(profile IN ('retail','restaurant','cafe','hotel')),
 profile_version int NOT NULL DEFAULT 1,currency text NOT NULL DEFAULT 'PKR' CHECK(currency='PKR'),
 contact text NOT NULL DEFAULT '',${status},${config}
);
CREATE TABLE properties (
 tenant_id int NOT NULL REFERENCES tenants,property_id int GENERATED ALWAYS AS IDENTITY,
 name text NOT NULL,address text NOT NULL DEFAULT '',${status},${config},PRIMARY KEY(tenant_id,property_id)
);
CREATE TABLE branches (
 tenant_id int NOT NULL,branch_id int GENERATED ALWAYS AS IDENTITY UNIQUE,property_id int NOT NULL,
 code text NOT NULL,name text NOT NULL,zone text NOT NULL,locale text NOT NULL,contact text NOT NULL DEFAULT '',
 ${status},${config},PRIMARY KEY(${pair}),UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,property_id) REFERENCES properties
);
CREATE TABLE tenant_members (
 tenant_id int NOT NULL REFERENCES tenants,userid int NOT NULL REFERENCES users,
 is_owner boolean NOT NULL DEFAULT false,active boolean NOT NULL DEFAULT true,PRIMARY KEY(tenant_id,userid)
);
CREATE TABLE branch_roles (
 tenant_id int NOT NULL REFERENCES tenants,name text NOT NULL,grants text[] NOT NULL,
 PRIMARY KEY(tenant_id,name)
);
CREATE TABLE branch_members (
 tenant_id int NOT NULL,branch_id int NOT NULL,userid int NOT NULL,role_name text NOT NULL,
 active boolean NOT NULL DEFAULT true,denied text[] NOT NULL DEFAULT '{}',preferences jsonb NOT NULL DEFAULT '{}',
 PRIMARY KEY(${pair},userid),FOREIGN KEY(${pair}) REFERENCES branches,
 FOREIGN KEY(tenant_id,userid) REFERENCES tenant_members,FOREIGN KEY(tenant_id,role_name) REFERENCES branch_roles
);
CREATE INDEX branch_user ON branch_members(userid,tenant_id,branch_id);
CREATE TABLE identity_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,userid int REFERENCES users,action text NOT NULL,
 at timestamptz NOT NULL DEFAULT now(),correlation uuid,tenant_id int,branch_id int,
 FOREIGN KEY(${pair}) REFERENCES branches MATCH FULL
);
CREATE TABLE devices (
 tenant_id int DEFAULT ${tenant} NOT NULL,branch_id int DEFAULT ${branch} NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),kind text NOT NULL CHECK(kind IN ('pos','manager','waiter','kitchen','edge','gateway','camera')),
 label text NOT NULL,last_seen timestamptz,revoked_at timestamptz,registered_by int NOT NULL,
 ${config},PRIMARY KEY(${pair},id),FOREIGN KEY(${pair},registered_by) REFERENCES branch_members
);
CREATE TABLE catalogue (
 tenant_id int DEFAULT ${tenant} NOT NULL REFERENCES tenants,catalogue_id uuid NOT NULL DEFAULT gen_random_uuid(),
 name text NOT NULL,categoryid integer NOT NULL,PRIMARY KEY(tenant_id,catalogue_id)
);
CREATE TABLE branch_streams (
 tenant_id int NOT NULL,branch_id int NOT NULL,head bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(${pair}),FOREIGN KEY(${pair}) REFERENCES branches
);
INSERT INTO tenants(code,legal_name,display_name,profile) VALUES(current_setting('mapping.code'),current_setting('mapping.name'),current_setting('mapping.name'),'retail');
INSERT INTO properties(tenant_id,name) VALUES(1,current_setting('mapping.name'));
INSERT INTO branches(tenant_id,property_id,code,name,zone,locale)
 VALUES(1,1,current_setting('mapping.branch'),current_setting('mapping.name'),current_setting('mapping.zone'),'en-PK');
INSERT INTO branch_streams SELECT 1,1,head FROM pos_authority;
INSERT INTO tenant_members SELECT 1,userid,userid=current_setting('mapping.owner')::int,true FROM users;
INSERT INTO branch_roles VALUES(1,'Admin',ARRAY[]::text[]),(1,'Cashier',ARRAY[]::text[]);
INSERT INTO branch_members(tenant_id,branch_id,userid,role_name) SELECT 1,1,userid,rolename FROM users JOIN roles USING(roleid);
ALTER TABLE pos_sessions ADD COLUMN tenant_id int NOT NULL DEFAULT 1,ADD COLUMN branch_id int NOT NULL DEFAULT 1;
ALTER TABLE pos_sessions ALTER tenant_id DROP DEFAULT,ALTER branch_id DROP DEFAULT;
ALTER TABLE pos_sessions ADD FOREIGN KEY(${pair},userid) REFERENCES branch_members;
UPDATE pos_sessions SET revoked_at=now() WHERE revoked_at IS NULL;
ALTER TABLE categories ADD COLUMN tenant_id int NOT NULL DEFAULT 1 REFERENCES tenants;
ALTER TABLE categories ALTER tenant_id SET DEFAULT ${tenant},DROP CONSTRAINT categories_categoryname_key,
 ADD UNIQUE(tenant_id,categoryname),ADD UNIQUE(tenant_id,categoryid);
ALTER TABLE catalogue ADD FOREIGN KEY(tenant_id,categoryid) REFERENCES categories(tenant_id,categoryid);
${scopedTables.map(name=>`
ALTER TABLE ${name} ADD COLUMN tenant_id int NOT NULL DEFAULT 1,ADD COLUMN branch_id int NOT NULL DEFAULT 1;
ALTER TABLE ${name} ALTER tenant_id SET DEFAULT ${tenant},ALTER branch_id SET DEFAULT ${branch},
 ADD FOREIGN KEY(${pair}) REFERENCES branches;
CREATE INDEX ${name}_scope ON ${name}(${pair});`).join('\n')}
ALTER TABLE products ADD COLUMN catalogue_id uuid NOT NULL DEFAULT gen_random_uuid();
INSERT INTO catalogue SELECT tenant_id,catalogue_id,productname,categoryid FROM products;
ALTER TABLE products ADD UNIQUE(${pair},productid),ADD UNIQUE(${pair},catalogue_id),
 ADD FOREIGN KEY(tenant_id,catalogue_id) REFERENCES catalogue,ADD FOREIGN KEY(tenant_id,categoryid) REFERENCES categories(tenant_id,categoryid);
CREATE FUNCTION pos_catalogue() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 INSERT INTO catalogue(tenant_id,catalogue_id,name,categoryid) VALUES(NEW.tenant_id,NEW.catalogue_id,NEW.productname,NEW.categoryid)
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER register_catalogue BEFORE INSERT ON products FOR EACH ROW EXECUTE FUNCTION pos_catalogue();
DROP INDEX pos_active_name;
DROP INDEX pos_barcode;
CREATE UNIQUE INDEX pos_active_name ON products(${pair},lower(productname),coalesce(lower(brand),'')) WHERE isactive;
CREATE UNIQUE INDEX pos_barcode ON products(${pair},barcode) WHERE barcode IS NOT NULL AND barcode<>'';
ALTER TABLE customers DROP CONSTRAINT customers_accountnumber_key,ADD UNIQUE(${pair},accountnumber),ADD UNIQUE(${pair},customerid);
ALTER TABLE sales DROP CONSTRAINT sales_invoicenumber_key,ADD UNIQUE(${pair},invoicenumber),ADD UNIQUE(${pair},saleid);
CREATE INDEX scoped_sales_day ON sales(${pair},saledate);
CREATE INDEX scoped_movements ON inventorytransactions(${pair},productid,createdat);
CREATE INDEX scoped_audits ON auditlogs(${pair},createdat);
ALTER TABLE settings DROP CONSTRAINT settings_settingkey_key,ADD UNIQUE(${pair},settingkey);
ALTER TABLE invoice_counters DROP CONSTRAINT invoice_counters_pkey,ADD PRIMARY KEY(${pair},prefix);
ALTER TABLE command_receipts DROP CONSTRAINT command_receipts_pkey,ADD PRIMARY KEY(${pair},operation_id);
ALTER TABLE pos_outbox DROP CONSTRAINT pos_outbox_pkey,ADD PRIMARY KEY(${pair},seq),ADD UNIQUE(${pair},event_id);
CREATE INDEX scoped_pending ON pos_outbox(${pair},seq) WHERE published_at IS NULL;
${fk('pos_inbox','event_id','pos_outbox')}
${fk('sales','customerid','customers')}
${['saleitems','payments','inventorytransactions'].map(t=>fk(t,'saleid','sales')).join('\n')}
${['saleitems','inventorytransactions','productbackups'].map(t=>fk(t,'productid','products')).join('\n')}
${['sales','inventorytransactions','auditlogs'].map(t=>fk(t,'userid','branch_members')).join('\n')}
${['productbackups','backuplogs'].map(t=>fk(t,'createdbyuserid','branch_members','userid')).join('\n')}
${fk('command_receipts','actor','branch_members','userid')}
${fk('pos_outbox','actor','branch_members','userid')}
ALTER TABLE backuplogs ADD COLUMN branch_export boolean NOT NULL DEFAULT false;
${capture}
`
const control="has_table_privilege(current_user,'public.identity_audit','INSERT')"
const proof=`
 FROM pos_sessions s JOIN users u USING(userid)
 JOIN branch_members m USING(tenant_id,branch_id,userid)
 JOIN tenant_members tm USING(tenant_id,userid) JOIN branches b USING(tenant_id,branch_id)
 JOIN properties p USING(tenant_id,property_id) JOIN tenants t USING(tenant_id)
 WHERE s.digest=decode(nullif(current_setting('pos.proof',true),''),'hex')
 AND s.auth_version=u.auth_version AND u.status='Active' AND tm.active AND m.active
 AND s.revoked_at IS NULL AND least(s.expires_at,s.deadline)>statement_timestamp()
 AND t.status='active' AND b.status='active' AND p.status='active'
 AND s.tenant_id=${tenant} AND s.branch_id=${branch}`
const policies=`
CREATE FUNCTION pos_access() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT s.branch_id ${proof}
$$;
CREATE FUNCTION pos_lock() RETURNS integer LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT s.userid ${proof} FOR SHARE OF s,u,m,tm,t,p,b
$$;
CREATE FUNCTION pos_visible(target int) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT FROM branch_members WHERE userid=target AND branch_id=pos_access())
$$;
REVOKE ALL ON FUNCTION pos_access(),pos_lock(),pos_visible(int) FROM PUBLIC;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible_users ON users USING (${control} OR pos_visible(userid)) WITH CHECK (${control});
${[...scopedTables,'branch_streams','devices','categories','catalogue'].map(name=>{
  const scoped=!['categories','catalogue'].includes(name)
  const condition=`tenant_id=${tenant} AND ${scoped?'branch_id='+branch+' AND ':''}(${control} OR (select pos_access())=${branch})`
  return `ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON ${name} USING (${condition}) WITH CHECK (${condition});`
}).join('\n')}
`
const sql=schema+policies
const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
export const v4Checksum=hash(sql)
export async function fingerprintV4(tx:Pick<Db,'all'>){
  const rows=await tx.all(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
    (SELECT jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum)
     FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
     WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) cols,
    (SELECT jsonb_agg(pg_get_constraintdef(k.oid) ORDER BY pg_get_constraintdef(k.oid)) FROM pg_constraint k WHERE k.conrelid=c.oid) constraints,
    (SELECT jsonb_agg(pg_get_indexdef(i.indexrelid) ORDER BY pg_get_indexdef(i.indexrelid)) FROM pg_index i WHERE i.indrelid=c.oid AND i.indisvalid) indexes,
    (SELECT jsonb_agg(jsonb_build_array(t.tgenabled,pg_get_triggerdef(t.oid)) ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal) triggers,
    (SELECT jsonb_agg(jsonb_build_array(p.policyname,p.cmd,p.qual,p.with_check) ORDER BY p.policyname) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=c.relname) policies
    FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' ORDER BY c.relname`)
  const functions=await tx.all("SELECT pg_get_functiondef(oid) AS body FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'pos_%' ORDER BY proname")
  return hash(JSON.stringify({rows,functions}))
}
export async function verifyV4(tx:Pick<Db,'all'>){
  await verifyInstalledSchema(tx,true)
  const [row]=await tx.all('SELECT checksum,schema_hash FROM schema_migrations WHERE version=4')
  if(row?.checksum!==v4Checksum || row.schema_hash!==await fingerprintV4(tx)) throw Error('Phase 3 schema drift')
}
export type Mapping={code:string;name:string;branch:string;zone:string;owner:number}
export async function migrateOwnership(mapping:Mapping){
  if(process.env.POS_ENV!=='test' || !mapping || !/^[A-Z0-9-]{2,30}$/.test(mapping.code) ||
    !/^[A-Z0-9-]{2,30}$/.test(mapping.branch) || !mapping.name.trim()) throw Error('Reviewed ownership mapping required')
  return withTx(async tx=>{
    await tx.get('SELECT pg_advisory_xact_lock(146008,1)')
    const prior=await tx.get('SELECT version FROM schema_migrations WHERE version=4')
    if(prior) {
      await verifyV4(tx)
      if(!await tx.get(`SELECT 1 FROM branches b JOIN tenants t USING(tenant_id)
        WHERE b.branch_id=1 AND b.tenant_id=1 AND b.code=$1 AND t.code=$2 AND t.legal_name=$3 AND b.zone=$4
          AND coalesce((SELECT userid FROM tenant_members WHERE tenant_id=1 AND is_owner AND active),0)=$5`,
        [mapping.branch,mapping.code,mapping.name,mapping.zone,mapping.owner]))
        throw Error('Ownership mapping mismatch')
      return
    }
    await verifyInstalledSchema(tx)
    if(!await tx.get('SELECT 1 FROM pg_timezone_names WHERE name=$1',[mapping.zone])) throw Error('Invalid mapping timezone')
    if((await tx.get('SELECT 1 FROM users LIMIT 1'))?
      !await tx.get("SELECT 1 FROM users JOIN roles USING(roleid) WHERE userid=$1 AND rolename='Admin' AND status='Active'",[mapping.owner]):
      mapping.owner!==0) throw Error('Invalid owner mapping')
    for(const [field,value] of Object.entries(mapping))
      await tx.get("SELECT set_config($1,$2,true)",['mapping.'+field,String(value)])
    await tx.run(sql)
    await tx.run('INSERT INTO schema_migrations(version,checksum,schema_hash) VALUES(4,$1,$2)',[v4Checksum,await fingerprintV4(tx)])
  })
}
