BEGIN;
REVOKE UPDATE,DELETE ON docops_users FROM docops_runtime;
REVOKE UPDATE ON docops_sessions FROM docops_runtime;
REVOKE DELETE ON docops_rate_limits FROM docops_runtime;
-- Remove provider-inherited broad database privileges; app grants above suffice.
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'read_write') AND pg_has_role('docops_runtime','read_write','MEMBER') THEN
   REVOKE read_write FROM docops_runtime;
 END IF;
END $$;
COMMIT;
