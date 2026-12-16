-- Apply as migration owner in a dedicated database after provisioning the writer.
-- Set psql variable runtime to an existing NOINHERIT, non-owner login.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"runtime";
GRANT SELECT ON roles,users,categories,products,customers,sales,saleitems,productbackups,
 payments,inventorytransactions,auditlogs,settings,backuplogs,invoice_counters,
 command_receipts,schema_migrations,pos_sessions,pos_authority,pos_outbox,pos_inbox TO :"runtime";
GRANT INSERT ON users,products,customers,sales,saleitems,productbackups,payments,
 inventorytransactions,auditlogs,settings,backuplogs,invoice_counters,command_receipts,
 pos_sessions,pos_outbox,pos_inbox TO :"runtime";
GRANT UPDATE ON users,products,customers,settings,invoice_counters TO :"runtime";
GRANT UPDATE(paidamount,paymentstatus,isvoided) ON sales TO :"runtime";
GRANT UPDATE(verifiedat) ON backuplogs TO :"runtime";
GRANT UPDATE(expires_at,revoked_at) ON pos_sessions TO :"runtime";
GRANT UPDATE(head) ON pos_authority TO :"runtime";
GRANT UPDATE(available_at,attempts,lease,published_at,failed_at) ON pos_outbox TO :"runtime";
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO :"runtime";
-- Set archive to a separate read-only login for pg_dump.
GRANT USAGE ON SCHEMA public TO :"archive";
GRANT SELECT ON roles,users,categories,products,customers,sales,saleitems,productbackups,
 payments,inventorytransactions,auditlogs,settings,backuplogs,invoice_counters,
 command_receipts,schema_migrations,pos_sessions,pos_authority,pos_outbox,pos_inbox TO :"archive";
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO :"archive";
