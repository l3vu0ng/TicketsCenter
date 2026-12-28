-- Minimal PostgreSQL invariant triggers (apply after `pnpm db:push` or via migration)

-- 1. Append-only protection for audit_logs
CREATE OR REPLACE FUNCTION tc_prevent_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION tc_prevent_audit_mutation();

-- 2. Protect last active MANAGER of an organization
CREATE OR REPLACE FUNCTION tc_protect_last_manager() RETURNS trigger AS $$
DECLARE
  remaining_managers integer;
BEGIN
  IF OLD.role = 'MANAGER' AND OLD.active = true THEN
    IF TG_OP = 'DELETE' OR NEW.role <> 'MANAGER' OR NEW.active = false THEN
      SELECT COUNT(*) INTO remaining_managers
      FROM organization_members om
      JOIN users u ON u.id = om.user_id
      WHERE om.organization_id = OLD.organization_id
        AND om.role = 'MANAGER'
        AND om.active = true
        AND u.status = 'ACTIVE'
        AND om.id <> OLD.id;
      IF remaining_managers = 0 THEN
        RAISE EXCEPTION 'Cannot remove or demote the last active MANAGER of organization %', OLD.organization_id;
      END IF;
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_protect_last_manager ON organization_members;
CREATE TRIGGER trg_protect_last_manager
BEFORE UPDATE OR DELETE ON organization_members
FOR EACH ROW EXECUTE FUNCTION tc_protect_last_manager();

-- 3. Protect published/cancelled event layout (zone name/type/capacity & seat insert/delete)
CREATE OR REPLACE FUNCTION tc_protect_published_zone_layout() RETURNS trigger AS $$
DECLARE
  ev_status text;
BEGIN
  SELECT status INTO ev_status FROM events WHERE id = COALESCE(NEW.event_id, OLD.event_id);
  IF ev_status IN ('PUBLISHED', 'CANCELLED') THEN
    IF TG_OP = 'DELETE' OR TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'Cannot add or remove zones after event is %', ev_status;
    END IF;
    IF NEW.name <> OLD.name OR NEW.type <> OLD.type OR NEW.capacity IS DISTINCT FROM OLD.capacity THEN
      RAISE EXCEPTION 'Only zone price and runtime quantities may change after event is %', ev_status;
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_protect_published_zone_layout ON zones;
CREATE TRIGGER trg_protect_published_zone_layout
BEFORE INSERT OR UPDATE OR DELETE ON zones
FOR EACH ROW EXECUTE FUNCTION tc_protect_published_zone_layout();
