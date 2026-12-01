\set ON_ERROR_STOP on
-- ONLY a fresh locally owned disposable database. Do not use any existing DB.
DO $qa_guard$
BEGIN
 IF current_database() !~ '^qa_invoice_output_20261201[a-z0-9_]*$' THEN
  RAISE EXCEPTION 'REFUSED: a new qa_invoice_output_20261201* database is required';
 END IF;
END $qa_guard$;
DO $roles$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $roles$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $uid$
 SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid;
$uid$;
GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
CREATE TYPE public.app_role AS ENUM('admin','organization','student');
CREATE TABLE public.organizations(id uuid PRIMARY KEY,name text,is_paid boolean,paid_until timestamptz,subscription_plan text,tariff_type text,enabled_features jsonb,balance numeric);
CREATE TABLE public.profiles(id uuid PRIMARY KEY,user_id uuid UNIQUE NOT NULL,organization_id uuid);
CREATE TABLE public.user_roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,role public.app_role NOT NULL,UNIQUE(user_id,role));
CREATE TABLE public.org_staff(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,organization_id uuid NOT NULL,role text,expires_at timestamptz,sections_access jsonb,created_at timestamptz DEFAULT now(),UNIQUE(user_id,organization_id));
CREATE TABLE public.account_deletion_revocations(user_id uuid PRIMARY KEY);
CREATE TABLE public.subscription_invoices(id uuid PRIMARY KEY,organization_id uuid REFERENCES public.organizations(id),invoice_number text NOT NULL,status text,paid_at timestamptz,payment_id text,payment_method text,tbank_order_id text,amount numeric,period_months integer,service_period_start date,service_period_end date);
CREATE TABLE public.admin_notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),type text,title text,message text,related_entity_id text,metadata jsonb,is_read boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.notification_dedup_log(key text PRIMARY KEY,created_at timestamptz NOT NULL DEFAULT now());
-- Deliberately FALSE: models a billing-suspended actor. This RPC must still allow
-- its narrow owner/staff finance event while enforcing erasure revocations itself.
CREATE FUNCTION public.account_deletion_access_allowed() RETURNS boolean LANGUAGE sql STABLE AS $allowed$ SELECT false $allowed$;
CREATE FUNCTION public.org_role_default_permissions(p_role text) RETURNS text[] LANGUAGE sql STABLE AS $permissions$
 SELECT CASE WHEN p_role IN('owner','admin','accountant') THEN ARRAY['billing.read']::text[] ELSE ARRAY[]::text[] END;
$permissions$;
ALTER TABLE public.notification_dedup_log ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.notification_dedup_log TO authenticated,anon,service_role;
CREATE POLICY account_deletion_no_revoked_access ON public.notification_dedup_log AS RESTRICTIVE FOR ALL TO authenticated USING(public.account_deletion_access_allowed()) WITH CHECK(public.account_deletion_access_allowed());
CREATE POLICY service_role_manages_dedup ON public.notification_dedup_log FOR ALL TO service_role USING(true) WITH CHECK(true);
-- These are ONLY synthetic labels/identifiers in a fresh local fixture.
INSERT INTO public.organizations VALUES
 ('10000000-0000-4000-8000-000000000001','QA invoice unpaid',false,'2026-11-20T00:00:00Z','standard','custom','{"courses":true}',0),
 ('10000000-0000-4000-8000-000000000002','QA unrelated',true,'2026-12-20T00:00:00Z','start','start','{}',0);
INSERT INTO public.profiles(id,user_id,organization_id)
SELECT ('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 CASE WHEN n=2 THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END
FROM generate_series(1,9) n;
INSERT INTO public.user_roles(user_id,role) VALUES
 ('20000000-0000-4000-8000-000000000001','organization'),
 ('20000000-0000-4000-8000-000000000002','organization'),
 ('20000000-0000-4000-8000-000000000003','student'),
 ('20000000-0000-4000-8000-000000000004','student'),
 ('20000000-0000-4000-8000-000000000005','organization'),
 ('20000000-0000-4000-8000-000000000006','student'),
 ('20000000-0000-4000-8000-000000000007','admin'),
 ('20000000-0000-4000-8000-000000000008','organization'),
 ('20000000-0000-4000-8000-000000000009','admin');
INSERT INTO public.org_staff(user_id,organization_id,role,expires_at,sections_access) VALUES
 ('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','accountant',now()-interval '1 second','[]'),
 ('20000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','teacher',NULL,'[]'),
 ('20000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000001','teacher',NULL,'["billing.read"]');
INSERT INTO public.account_deletion_revocations VALUES('20000000-0000-4000-8000-000000000008'),('20000000-0000-4000-8000-000000000009');
INSERT INTO public.subscription_invoices(id,organization_id,invoice_number,status,paid_at,payment_id,payment_method,tbank_order_id,amount,period_months,service_period_start,service_period_end)
SELECT ('30000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 CASE WHEN n=3 THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END,
 CASE WHEN n=4 THEN 'QA-ROLLBACK' ELSE 'QA-'||n END,
 'pending',NULL,NULL,'bank',NULL,6990,1,'2026-12-01','2026-12-31'
FROM generate_series(1,6) n;
CREATE TABLE public.qa_financial_baseline(kind text,id uuid,row_value jsonb,PRIMARY KEY(kind,id));
INSERT INTO public.qa_financial_baseline SELECT 'organization',id,to_jsonb(o) FROM public.organizations o;
INSERT INTO public.qa_financial_baseline SELECT 'invoice',id,to_jsonb(i) FROM public.subscription_invoices i;
CREATE TABLE public.qa_check_results(label text PRIMARY KEY);
GRANT INSERT,SELECT ON public.qa_check_results TO anon,authenticated;
CREATE FUNCTION public.qa_assert(p_label text,p_ok boolean) RETURNS void LANGUAGE plpgsql AS $assert$
BEGIN
 IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',p_label; END IF;
 INSERT INTO public.qa_check_results VALUES(p_label);
 RAISE NOTICE 'PASS: %',p_label;
END $assert$;
CREATE FUNCTION public.qa_expect_error(p_label text,p_statement text,p_state text) RETURNS void LANGUAGE plpgsql AS $expect$
DECLARE v_state text;
BEGIN
 BEGIN
  EXECUTE p_statement;
 EXCEPTION WHEN OTHERS THEN v_state:=SQLSTATE;
 END;
 PERFORM public.qa_assert(p_label,v_state=p_state);
END $expect$;

-- Exact saved production definition; executed only in a NEW disposable QA database.
CREATE OR REPLACE FUNCTION public.current_organization_id()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_org uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT organization_id INTO v_org
  FROM public.profiles
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF v_org IS NOT NULL THEN
    RETURN v_org;
  END IF;

  SELECT organization_id INTO v_org
  FROM public.org_staff
  WHERE user_id = auth.uid()
    AND (expires_at IS NULL OR expires_at > now())
  ORDER BY
    CASE role
      WHEN 'owner' THEN 1
      WHEN 'admin' THEN 2
      WHEN 'school_editor' THEN 3
      WHEN 'course_editor' THEN 4
      WHEN 'teacher' THEN 5
      WHEN 'sales_manager' THEN 6
      ELSE 10
    END,
    created_at ASC
  LIMIT 1;

  RETURN v_org;
END;
$function$;

-- Exact saved production definition; executed only in a NEW disposable QA database.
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
$function$;

-- Exact saved production definition; executed only in a NEW disposable QA database.
CREATE OR REPLACE FUNCTION public.claim_notification_dedup(_key text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _inserted BOOLEAN;
BEGIN
  INSERT INTO public.notification_dedup_log(key)
  VALUES (_key)
  ON CONFLICT (key) DO NOTHING;
  GET DIAGNOSTICS _inserted = ROW_COUNT;
  RETURN _inserted;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_notification_dedup(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_dedup(text) TO service_role;
