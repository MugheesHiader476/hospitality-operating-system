// Append-only upgrade from the Phase 1 catalog. The POS has exactly one local scope.
export const infrastructure = `
CREATE TABLE pos_sessions (
 id uuid PRIMARY KEY, digest bytea UNIQUE NOT NULL, userid integer NOT NULL REFERENCES users(userid),
 auth_version integer NOT NULL, device text NOT NULL, idle_seconds integer NOT NULL CHECK (idle_seconds BETWEEN 300 AND 28800),
 expires_at timestamptz NOT NULL, deadline timestamptz NOT NULL, revoked_at timestamptz
);
CREATE INDEX session_owner ON pos_sessions(userid);
CREATE TABLE pos_authority (
 scope text PRIMARY KEY CHECK(scope='local'), writer text CHECK(writer IN ('legacy','api')),
 head bigint NOT NULL DEFAULT 0
);
INSERT INTO pos_authority(scope) VALUES('local');
CREATE TABLE pos_outbox (
 seq bigint PRIMARY KEY, event_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), kind text NOT NULL,
 schema_version integer NOT NULL DEFAULT 1, entity text NOT NULL, entity_id text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), actor integer, correlation uuid NOT NULL,
 origin text NOT NULL, payload jsonb NOT NULL, attempts integer NOT NULL DEFAULT 0,
 available_at timestamptz NOT NULL DEFAULT now(), lease uuid, published_at timestamptz, failed_at timestamptz
);
CREATE INDEX pending_events ON pos_outbox(seq) WHERE published_at IS NULL;
CREATE TABLE pos_inbox (
 consumer text NOT NULL, event_id uuid NOT NULL REFERENCES pos_outbox(event_id),
 digest text NOT NULL, processed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(consumer,event_id)
);
-- Collect facts at commit after domain locks. No worker can observe rolled-back state.
CREATE FUNCTION pos_capture() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $body$
DECLARE
 topic text; aggregate text; ref text; details jsonb; sequence_no bigint;
 principal integer := nullif(current_setting('pos.actor',true),'')::integer;
BEGIN
 IF TG_TABLE_NAME='auditlogs' THEN
   topic := CASE NEW.action
    WHEN 'PRODUCT_CREATED' THEN 'product.created' WHEN 'PRODUCT_UPDATED' THEN 'product.updated'
    WHEN 'PRODUCT_ACTIVATED' THEN 'product.activated' WHEN 'PRODUCT_DEACTIVATED' THEN 'product.deactivated'
    WHEN 'SALE_COMPLETED' THEN 'sale.finalized' WHEN 'SALE_VOIDED' THEN 'sale.voided'
    WHEN 'DEBT_PAYMENT' THEN 'customer.repayment_recorded' WHEN 'SETTINGS_UPDATED' THEN 'settings.updated'
    WHEN 'USER_CREATED' THEN 'user.created' WHEN 'USER_UPDATED' THEN 'user.updated'
    WHEN 'PASSWORD_CHANGED' THEN 'user.updated' WHEN 'ACCOUNT_LOCKED' THEN 'user.updated'
    WHEN 'USER_UNLOCKED' THEN 'user.updated' END;
   IF topic IS NULL THEN RETURN NULL; END IF;
   aggregate:=lower(NEW.entityname); ref:=coalesce(NEW.entityid,'local'); principal:=NEW.userid;
   details:=jsonb_build_object('auditId',NEW.auditlogid);
   IF topic IN ('sale.finalized','sale.voided') THEN
     SELECT details || jsonb_build_object('currency','PKR','netMinor',(nettotal*100)::bigint::text)
       INTO details FROM sales WHERE saleid=NEW.entityid::int;
   END IF;
 ELSIF TG_TABLE_NAME='payments' THEN
   topic:='payment.allocated'; aggregate:='payment'; ref:=NEW.paymentid::text;
   details:=jsonb_build_object('saleId',NEW.saleid,'minor',(NEW.amount*100)::bigint::text,'currency','PKR');
 ELSE
   topic:='stock.moved'; aggregate:='product'; ref:=NEW.productid::text; principal:=NEW.userid;
   details:=jsonb_build_object('movementId',NEW.inventorytransactionid,'delta',NEW.quantitychange,'remaining',NEW.newstock);
 END IF;
 UPDATE pos_authority SET head=head+1 WHERE scope='local' RETURNING head INTO sequence_no;
 INSERT INTO pos_outbox(seq,kind,entity,entity_id,actor,correlation,origin,payload)
 VALUES (sequence_no,topic,aggregate,ref,principal,
  coalesce(nullif(current_setting('pos.correlation',true),'')::uuid, gen_random_uuid()),
  coalesce(nullif(current_setting('pos.source',true),''),'internal'),details);
 RETURN NULL;
END $body$;
CREATE CONSTRAINT TRIGGER capture_action AFTER INSERT ON auditlogs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pos_capture();
CREATE CONSTRAINT TRIGGER capture_payment AFTER INSERT ON payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pos_capture();
CREATE CONSTRAINT TRIGGER capture_stock AFTER INSERT ON inventorytransactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pos_capture();
`
export const extraRelations=['pos_sessions','pos_authority','pos_outbox','pos_inbox']
