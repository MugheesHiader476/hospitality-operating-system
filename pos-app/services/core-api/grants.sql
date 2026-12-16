-- Fresh non-owner NOINHERIT logins. Never attach these roles to each other.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"runtime", :"control";
GRANT EXECUTE ON FUNCTION pos_access(),pos_lock(),pos_visible(int) TO :"runtime", :"control";
GRANT SELECT ON roles,schema_migrations,pos_authority TO :"runtime", :"control";
GRANT SELECT ON categories,products,customers,sales,saleitems,productbackups,payments,inventorytransactions,
 auditlogs,settings,backuplogs,invoice_counters,command_receipts,pos_outbox,pos_inbox,branch_streams,catalogue,devices TO :"runtime";
GRANT SELECT(userid,username,fullname,roleid,status,createdat,lastloginat,failedloginattempts) ON users TO :"runtime";
GRANT INSERT ON products,customers,sales,saleitems,productbackups,payments,inventorytransactions,auditlogs,settings,
 backuplogs,invoice_counters,command_receipts,pos_outbox,pos_inbox,catalogue,devices,categories TO :"runtime";
GRANT UPDATE ON products,customers,settings,invoice_counters TO :"runtime";
GRANT UPDATE(paidamount,paymentstatus,isvoided) ON sales TO :"runtime";
GRANT UPDATE(verifiedat) ON backuplogs TO :"runtime";
GRANT UPDATE(last_seen,revoked_at) ON devices TO :"runtime";
GRANT UPDATE(head) ON branch_streams TO :"runtime", :"control";
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO :"runtime", :"control";
-- Identity, provisioning and event delivery. No access to checkout, payment or customer rows.
GRANT SELECT,INSERT,UPDATE ON users,pos_sessions,tenants,properties,branches,tenant_members,
 branch_members,branch_roles TO :"control";
GRANT SELECT,INSERT ON categories,settings,identity_audit,branch_streams,command_receipts,auditlogs,pos_outbox TO :"control";
GRANT SELECT ON pos_inbox TO :"control";
GRANT UPDATE(available_at,attempts,lease,published_at,failed_at) ON pos_outbox TO :"control";
