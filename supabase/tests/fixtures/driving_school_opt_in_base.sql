
\set ON_ERROR_STOP on
CREATE SCHEMA auth; CREATE SCHEMA billing_access_private;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF; END$$;
CREATE TYPE public.app_role AS ENUM ('admin','organization','student','company','sales_manager');
CREATE TYPE public.driving_member_role AS ENUM ('student','instructor');
-- Local session-claim plumbing only; no real JWTs or production session changes.
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('peer.actor',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('peer.role',true),''),'anon') $$;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz);
CREATE TABLE public.organizations(id uuid PRIMARY KEY,name text NOT NULL,subscription_plan text DEFAULT 'free',is_paid boolean DEFAULT false,paid_until timestamptz);
CREATE TABLE public.profiles(user_id uuid PRIMARY KEY,organization_id uuid,blocked_at timestamptz,archived_at timestamptz);
CREATE TABLE public.user_roles(user_id uuid,role public.app_role);
CREATE TABLE public.org_staff(user_id uuid,organization_id uuid,role text,sections_access jsonb DEFAULT '[]',expires_at timestamptz);
CREATE TABLE public.account_deletion_revocations(user_id uuid);
CREATE TABLE billing_access_private.active_holds(organization_id uuid);
CREATE TABLE public.driving_schools(id uuid DEFAULT gen_random_uuid(),organization_id uuid,name text,timezone text DEFAULT 'Europe/Moscow',created_by uuid);
CREATE TABLE public.driving_memberships(id uuid PRIMARY KEY,organization_id uuid,user_id uuid,role public.driving_member_role,student_id uuid,instructor_id uuid);
CREATE TABLE public.driving_membership_revocations(membership_id uuid);
CREATE TABLE public.driving_students(id uuid,organization_id uuid,user_id uuid,active boolean);
CREATE TABLE public.driving_instructors(id uuid,organization_id uuid,user_id uuid,active boolean);

-- Exact actual readonly definition: billing_access_private.actor_allowed(uuid)
CREATE OR REPLACE FUNCTION billing_access_private.actor_allowed(p_actor uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT NOT EXISTS(SELECT 1 FROM public.account_deletion_revocations r WHERE r.user_id=p_actor)
 AND(
  p_actor IS NULL
  OR EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=p_actor AND ur.role='admin'::public.app_role)
  OR NOT EXISTS(SELECT 1 FROM public.profiles p JOIN billing_access_private.active_holds h ON h.organization_id=p.organization_id
     WHERE p.user_id=p_actor)
 )
$function$
;

-- Exact actual readonly definition: billing_access_private.target_allowed(uuid,uuid)
CREATE OR REPLACE FUNCTION billing_access_private.target_allowed(p_organization_id uuid, p_actor uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT billing_access_private.actor_allowed(p_actor) AND(
  EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=p_actor AND ur.role='admin'::public.app_role)
  OR NOT EXISTS(SELECT 1 FROM billing_access_private.active_holds h WHERE h.organization_id=p_organization_id)
 )
$function$
;

-- Exact actual readonly definition: account_deletion_access_allowed()
CREATE OR REPLACE FUNCTION public.account_deletion_access_allowed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT NOT EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=auth.uid())
   AND billing_access_private.actor_allowed(auth.uid());
$function$
;

-- Exact actual readonly definition: has_role(app_role,uuid)
CREATE OR REPLACE FUNCTION public.has_role(_role app_role, _user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN billing_access_private.actor_allowed(_user_id) AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
END;
$function$
;

-- Exact actual readonly definition: has_role(uuid,app_role)
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT billing_access_private.actor_allowed(_user_id) AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$function$
;

-- Exact actual readonly definition: org_role_default_permissions(text)
CREATE OR REPLACE FUNCTION public.org_role_default_permissions(_role text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE _role
    WHEN 'owner' THEN ARRAY[
      'courses.read','courses.write','students.read','students.write',
      'companies.read','companies.write','library.read','library.write',
      'documents.read','documents.write','documents.sign','documents.issue','journals.read','journals.write',
      'frdo.read','frdo.write','labor_safety.read','labor_safety.write',
      'services.read','services.write','staff.read','staff.write',
      'billing.read','billing.write','settings.read','settings.write',
      'chats.read','chats.write','homework.read','homework.write',
      'webinars.read','webinars.write','sales.read','sales.write'
    ]
    WHEN 'admin' THEN ARRAY[
      'courses.read','courses.write','students.read','students.write',
      'companies.read','companies.write','library.read','library.write',
      'documents.read','documents.write','documents.sign','documents.issue','journals.read','journals.write',
      'frdo.read','frdo.write','labor_safety.read','labor_safety.write',
      'services.read','services.write','staff.read',
      'billing.read','settings.read',
      'chats.read','chats.write','homework.read','homework.write',
      'webinars.read','webinars.write','sales.read'
    ]
    WHEN 'school_editor' THEN ARRAY[
      'courses.read','courses.write','library.read','library.write',
      'documents.read','services.read','services.write',
      'settings.read','webinars.read','webinars.write'
    ]
    WHEN 'course_editor' THEN ARRAY[
      'courses.read','courses.write','library.read','library.write',
      'documents.read','webinars.read'
    ]
    WHEN 'teacher' THEN ARRAY[
      'courses.read','students.read','library.read','chats.read','chats.write',
      'homework.read','homework.write','documents.read','journals.read'
    ]
    WHEN 'sales_manager' THEN ARRAY[
      'sales.read','sales.write','companies.read','companies.write',
      'services.read','documents.read','chats.read','chats.write','students.read'
    ]
    ELSE ARRAY[]::text[]
  END
$function$
;

-- Exact actual readonly definition: normalize_org_staff_permission(text)
CREATE OR REPLACE FUNCTION public.normalize_org_staff_permission(_permission text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN _permission IS NULL THEN NULL
    WHEN _permission LIKE '%.view'   THEN regexp_replace(_permission, '\.view$',   '.read')
    WHEN _permission LIKE '%.manage' THEN regexp_replace(_permission, '\.manage$', '.write')
    ELSE _permission
  END
$function$
;

-- Exact actual readonly definition: get_org_staff_permissions(uuid,uuid)
CREATE OR REPLACE FUNCTION public.get_org_staff_permissions(_user_id uuid, _organization_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  staff_role text;
  base_perms text[];
  override_perms text[];
BEGIN
  SELECT role,
         COALESCE(
           ARRAY(SELECT jsonb_array_elements_text(sections_access)),
           ARRAY[]::text[]
         )
    INTO staff_role, override_perms
    FROM public.org_staff
   WHERE user_id = _user_id AND organization_id = _organization_id
   LIMIT 1;

  IF staff_role IS NULL THEN
    RETURN ARRAY[]::text[];
  END IF;

  base_perms := public.org_role_default_permissions(staff_role);

  -- merge: union of base + overrides (overrides могут только добавлять права)
  RETURN ARRAY(
    SELECT DISTINCT unnest(base_perms || override_perms)
  );
END;
$function$
;

-- Exact actual readonly definition: has_org_staff_permission(uuid,uuid,text)
CREATE OR REPLACE FUNCTION public.has_org_staff_permission(_user_id uuid, _organization_id uuid, _permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH perms AS (
    SELECT unnest(public.get_org_staff_permissions(_user_id, _organization_id)) AS permission
  )
  SELECT billing_access_private.target_allowed(_organization_id,_user_id) AND EXISTS (
    SELECT 1
    FROM perms
    WHERE permission = _permission
       OR permission = public.normalize_org_staff_permission(_permission)
       OR public.normalize_org_staff_permission(permission) = public.normalize_org_staff_permission(_permission)
  )
$function$
;

-- Exact actual readonly definition: can_access_organization(uuid,text)
CREATE OR REPLACE FUNCTION public.can_access_organization(_organization_id uuid, _permission text DEFAULT 'settings.read'::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.account_deletion_access_allowed()
    AND billing_access_private.target_allowed(_organization_id,auth.uid())
    AND _organization_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.profiles p ON p.user_id = ur.user_id
        WHERE ur.user_id = auth.uid()
          AND ur.role = 'organization'::public.app_role
          AND p.organization_id = _organization_id
          AND NOT EXISTS (
            SELECT 1
            FROM public.org_staff os
            WHERE os.user_id = auth.uid()
              AND os.organization_id = _organization_id
          )
      )
      OR (
        _permission IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.org_staff os
          WHERE os.user_id = auth.uid()
            AND os.organization_id = _organization_id
            AND (os.expires_at IS NULL OR os.expires_at > now())
        )
        AND public.has_org_staff_permission(auth.uid(), _organization_id, _permission)
      )
    )
$function$
;

-- Exact actual readonly definition: driving_can_manage(uuid)
CREATE OR REPLACE FUNCTION public.driving_can_manage(_organization_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE actor uuid:=auth.uid();BEGIN
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
  RAISE EXCEPTION 'DRIVING_READ_COMMITTED_REQUIRED' USING ERRCODE='25000';
 END IF;
 IF auth.role()IS DISTINCT FROM'authenticated'OR actor IS NULL OR _organization_id IS NULL THEN RETURN false;END IF;
 -- Same subject fence as the existing account-deletion contract. Try-lock avoids a
 -- school-lock/account-lock cycle and asks the caller to retry instead of writing stale facts.
 IF NOT pg_try_advisory_xact_lock(hashtextextended(actor::text,42007))THEN
  RAISE EXCEPTION 'DRIVING_ACCOUNT_CONFLICT: повторите проверку доступа' USING ERRCODE='40001';END IF;
 IF EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=actor)THEN RETURN false;END IF;
 RETURN COALESCE(auth.uid()IS NOT NULL
  AND public.can_access_organization(_organization_id,NULL::text)
  AND(EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=auth.uid()AND p.blocked_at IS NULL AND p.archived_at IS NULL)
   OR(public.has_role(auth.uid(),'admin'::public.app_role)AND NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=auth.uid()))),false);
END;$function$
;

-- Exact actual readonly definition: driving_can_read(uuid)
CREATE OR REPLACE FUNCTION public.driving_can_read(_organization_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT public.driving_can_manage(_organization_id);
$function$
;

-- Exact actual readonly definition: driving_assert_manage(uuid)
CREATE OR REPLACE FUNCTION public.driving_assert_manage(_organization_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF public.driving_can_manage(_organization_id) IS NOT TRUE THEN
   RAISE EXCEPTION 'DRIVING_FORBIDDEN: управление доступно владельцу автошколы' USING ERRCODE='42501';
 END IF;
END;
$function$
;

-- Exact actual readonly definition: driving_membership(uuid)
CREATE OR REPLACE FUNCTION public.driving_membership(_organization_id uuid)
 RETURNS TABLE(role driving_member_role, student_id uuid, instructor_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE actor uuid:=auth.uid();BEGIN
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
  RAISE EXCEPTION 'DRIVING_READ_COMMITTED_REQUIRED' USING ERRCODE='25000';
 END IF;
 IF auth.role()IS DISTINCT FROM'authenticated'OR actor IS NULL OR _organization_id IS NULL THEN RETURN;END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended(actor::text,42007))THEN
  RAISE EXCEPTION 'DRIVING_ACCOUNT_CONFLICT: повторите проверку доступа' USING ERRCODE='40001';END IF;
 IF EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=actor)THEN RETURN;END IF;
 RETURN QUERY SELECT m.role,m.student_id,m.instructor_id FROM public.driving_memberships m
 JOIN public.profiles p ON p.user_id=m.user_id AND p.organization_id=m.organization_id
  AND p.blocked_at IS NULL AND p.archived_at IS NULL
 JOIN auth.users u ON u.id=m.user_id AND u.email_confirmed_at IS NOT NULL
 WHERE m.user_id=auth.uid()AND m.organization_id=_organization_id
 AND NOT EXISTS(SELECT 1 FROM public.driving_membership_revocations revoked WHERE revoked.membership_id=m.id) AND(
  (m.role='student'AND EXISTS(SELECT 1 FROM public.driving_students s WHERE s.organization_id=m.organization_id
   AND s.id=m.student_id AND s.user_id=m.user_id AND s.active))
  OR(m.role='instructor'AND EXISTS(SELECT 1 FROM public.driving_instructors i WHERE i.organization_id=m.organization_id
   AND i.id=m.instructor_id AND i.user_id=m.user_id AND i.active)))
 ORDER BY CASE m.role WHEN'instructor'THEN 0 ELSE 1 END LIMIT 1;
END;$function$
;

-- Exact actual readonly definition: driving_is_member(uuid)
CREATE OR REPLACE FUNCTION public.driving_is_member(_organization_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.driving_membership(_organization_id));
$function$
;

-- Exact actual readonly definition: driving_module_status(uuid)
CREATE OR REPLACE FUNCTION public.driving_module_status(_organization_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_connected boolean;
BEGIN
  IF NOT (public.driving_can_read(_organization_id) OR public.driving_is_member(_organization_id)) THEN
    RAISE EXCEPTION 'DRIVING_FORBIDDEN: нет доступа к модулю автошколы' USING ERRCODE = '42501';
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.driving_schools WHERE organization_id = _organization_id)
    INTO v_connected;
  RETURN jsonb_build_object('installed', true, 'connected', v_connected,
    'can_manage', public.driving_can_manage(_organization_id));
END; $function$
;

CREATE FUNCTION public.current_organization_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT organization_id FROM public.profiles WHERE user_id=auth.uid()$$;
-- Actual table-level SELECT/INSERT/UPDATE ACL and RLS clauses relevant to this field.
GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.organizations TO anon,authenticated,service_role;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can do everything with organizations" ON public.organizations FOR ALL USING (public.has_role('admin'::public.app_role,auth.uid()));
CREATE POLICY "Org staff can update organization" ON public.organizations FOR UPDATE TO authenticated USING(public.can_access_organization(id,'settings.write')) WITH CHECK(public.can_access_organization(id,'settings.write'));
CREATE POLICY "Org staff can view organization" ON public.organizations FOR SELECT TO authenticated USING(public.can_access_organization(id,'settings.read'));
CREATE POLICY "Org users can view their organization" ON public.organizations FOR SELECT USING(id=public.current_organization_id());
CREATE POLICY "account_deletion_no_revoked_access" ON public.organizations AS RESTRICTIVE FOR ALL TO authenticated USING(public.account_deletion_access_allowed()) WITH CHECK(public.account_deletion_access_allowed());
REVOKE ALL ON FUNCTION public.driving_can_manage(uuid),public.driving_can_read(uuid),public.driving_assert_manage(uuid),public.driving_membership(uuid),public.driving_is_member(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.driving_module_status(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.driving_module_status(uuid) TO authenticated;
-- Four existing organizations: three connected schools and an ordinary organization.
INSERT INTO public.organizations(id,name) SELECT ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'Legacy fixture '||n FROM generate_series(1,4)n;
INSERT INTO public.driving_schools(organization_id,name) SELECT id,name FROM public.organizations WHERE id<>'00000000-0000-0000-0000-000000000004';
INSERT INTO public.profiles(user_id,organization_id) SELECT ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(1,4)n;
INSERT INTO public.user_roles SELECT user_id,'organization'::public.app_role FROM public.profiles;
INSERT INTO public.profiles(user_id,organization_id,blocked_at,archived_at) VALUES
('10000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001',NULL,NULL),
('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001',NULL,NULL),
('10000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001',NULL,NULL),
('10000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001',now(),NULL),
('10000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000001',NULL,now()),
('10000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000001',NULL,NULL);
INSERT INTO public.user_roles VALUES
('10000000-0000-0000-0000-000000000010','organization'),('10000000-0000-0000-0000-000000000011','student'),('10000000-0000-0000-0000-000000000012','student'),
('10000000-0000-0000-0000-000000000020','admin'),('10000000-0000-0000-0000-000000000021','organization'),('10000000-0000-0000-0000-000000000022','organization'),('10000000-0000-0000-0000-000000000023','organization');
INSERT INTO public.org_staff VALUES('10000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','teacher','["settings.read","settings.write"]',NULL);
INSERT INTO public.account_deletion_revocations VALUES('10000000-0000-0000-0000-000000000023');
INSERT INTO auth.users SELECT user_id,now() FROM public.profiles;
INSERT INTO public.driving_students VALUES('20000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000011',true);
INSERT INTO public.driving_instructors VALUES('20000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000012',true);
INSERT INTO public.driving_memberships VALUES
('30000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000011','student','20000000-0000-0000-0000-000000000011',NULL),
('30000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000012','instructor',NULL,'20000000-0000-0000-0000-000000000012');
CREATE TABLE public.peer_results(name text PRIMARY KEY,passed boolean,detail jsonb DEFAULT '{}');
GRANT INSERT,SELECT ON public.peer_results TO authenticated,anon,service_role;
CREATE FUNCTION public.peer_assert(label text,ok boolean,detail jsonb DEFAULT '{}') RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'PEER ASSERT FAIL % %',label,detail;END IF;INSERT INTO public.peer_results VALUES(label,true,detail);END$$;
CREATE TABLE public.peer_protected_before AS SELECT 'schools'::text kind,md5(jsonb_agg(to_jsonb(t) ORDER BY organization_id)::text) fold FROM public.driving_schools t UNION ALL SELECT 'memberships',md5(jsonb_agg(to_jsonb(t) ORDER BY id)::text) FROM public.driving_memberships t UNION ALL SELECT 'roles',md5(jsonb_agg(to_jsonb(t) ORDER BY user_id,role)::text) FROM public.user_roles t;
