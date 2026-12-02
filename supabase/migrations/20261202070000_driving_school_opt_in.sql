-- Organization presentation preference only: no role, membership, billing or school-data changes.
-- NULL preserves an existing explicit driving_connect_module connection; a new ordinary
-- organization without a school remains hidden. New registration stores its explicit choice.
ALTER TABLE public.organizations ADD COLUMN is_driving_school boolean DEFAULT NULL;
-- Existing rows keep NULL; every subsequently created organization must opt in explicitly.
ALTER TABLE public.organizations ALTER COLUMN is_driving_school SET DEFAULT false;
COMMENT ON COLUMN public.organizations.is_driving_school IS
  'Explicit driving-school organization choice; NULL inherits a previously connected school, false hides organization entry without deleting school data or participant rights.';

CREATE FUNCTION public.driving_guard_organization_preference()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Registration creates the organization before the owner's profile and role exist.
    -- NULL is reserved for rows that predate this migration, never for a new insert.
    NEW.is_driving_school := coalesce(NEW.is_driving_school, false);
    RETURN NEW;
  END IF;
  IF NEW.is_driving_school IS NOT DISTINCT FROM OLD.is_driving_school THEN
    RETURN NEW;
  END IF;
  IF NEW.is_driving_school IS NULL THEN
    RAISE EXCEPTION 'DRIVING_INVALID: укажите тип организации' USING ERRCODE='22023';
  END IF;
  -- Table settings.write permission alone must not bypass the existing owner guard.
  PERFORM public.driving_assert_manage(OLD.id);
  IF NOT public.can_access_organization(OLD.id, 'settings.write') THEN
    RAISE EXCEPTION 'DRIVING_FORBIDDEN: изменить тип может владелец организации' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.driving_guard_organization_preference() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER driving_school_preference_insert_guard
  BEFORE INSERT ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.driving_guard_organization_preference();
CREATE TRIGGER driving_school_preference_update_guard
  BEFORE UPDATE OF is_driving_school ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.driving_guard_organization_preference();

CREATE OR REPLACE FUNCTION public.driving_module_status(_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_connected boolean; v_preference boolean; v_can_manage boolean;
BEGIN
  IF NOT (public.driving_can_read(_organization_id) OR public.driving_is_member(_organization_id)) THEN
    RAISE EXCEPTION 'DRIVING_FORBIDDEN: нет доступа к модулю автошколы' USING ERRCODE = '42501';
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.driving_schools WHERE organization_id = _organization_id)
    INTO v_connected;
  SELECT is_driving_school INTO v_preference FROM public.organizations WHERE id = _organization_id;
  v_can_manage := public.driving_can_manage(_organization_id);
  RETURN jsonb_build_object('installed', true, 'connected', v_connected,
    'can_manage', v_can_manage, 'organization_id', _organization_id,
    'enabled', coalesce(v_preference, v_connected),
    'preference_explicit', v_preference IS NOT NULL,
    'can_configure', v_can_manage AND public.can_access_organization(_organization_id, 'settings.write'));
END;
$function$;

CREATE FUNCTION public.driving_set_module_preference(_organization_id uuid, _enabled boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  -- Same school/account lock order and owner authorization as the existing connect action.
  PERFORM pg_advisory_xact_lock(hashtextextended('driving:' || _organization_id::text, 0));
  PERFORM public.driving_assert_manage(_organization_id);
  IF NOT public.can_access_organization(_organization_id, 'settings.write') THEN
    RAISE EXCEPTION 'DRIVING_FORBIDDEN: изменить тип может владелец организации' USING ERRCODE='42501';
  END IF;
  IF _enabled IS NULL THEN
    RAISE EXCEPTION 'DRIVING_INVALID: укажите тип организации' USING ERRCODE='22023';
  END IF;
  UPDATE public.organizations SET is_driving_school = _enabled WHERE id = _organization_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DRIVING_NOT_FOUND: организация не найдена' USING ERRCODE='P0002';
  END IF;
  RETURN public.driving_module_status(_organization_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.driving_set_module_preference(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driving_set_module_preference(uuid,boolean) TO authenticated;
