\set ON_ERROR_STOP on
-- NEW isolated fixture ONLY: replace synthetic delegates with saved actual bodies.
DROP FUNCTION IF EXISTS public.can_access_course(uuid,text),public.can_access_course_as_learner(uuid);
CREATE FUNCTION public.can_access_organization(org uuid,p text)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM fixture.permissions x JOIN public.courses c ON c.id=x.course_id WHERE c.organization_id=org AND x.user_id=auth.uid()AND x.homework_write AND p IN('homework.write','students.write'))$$;
CREATE OR REPLACE FUNCTION public.can_access_course(_course_id uuid, _permission text DEFAULT 'courses.read'::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.courses c
    WHERE c.id = _course_id
      AND public.can_access_organization(c.organization_id, _permission)
  )
$function$;
CREATE OR REPLACE FUNCTION public.can_access_course_as_learner(_course_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.account_deletion_access_allowed() AND auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.enrollments e
    JOIN public.courses c ON c.id = e.course_id
    JOIN public.profiles p
      ON p.user_id = e.user_id
     AND p.organization_id = c.organization_id
    WHERE e.user_id = auth.uid()
      AND e.course_id = _course_id
      AND e.status IN ('active', 'completed')
      AND NOT public.uc_enrollment_is_withdrawn(e.id)
      -- Keep the existing SINTAGMA enrollment contract: completion preserves
      -- course access even when the original access period has elapsed.
      AND (
        e.expires_at IS NULL
        OR e.expires_at > now()
        OR e.status = 'completed'
      )
  )
$function$;
CREATE TABLE public.platform_course_learning_policies(course_id uuid);
CREATE TABLE public.platform_course_learning_bindings(enrollment_id uuid);
CREATE TABLE public.course_learning_progress_resets(enrollment_id uuid,organization_id uuid,user_id uuid,course_id uuid,actor_id uuid,previous_epoch bigint,learning_progress_epoch bigint,reset_at timestamptz,before_enrollment jsonb,lesson_progress_snapshot jsonb);
CREATE TABLE public.course_manual_credits(enrollment_id uuid,revoked_at timestamptz,revoked_by uuid);
CREATE OR REPLACE FUNCTION public.reset_course_learning_progress(p_enrollment_id uuid, p_organization_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE e public.enrollments;org uuid;target uuid;initial_course uuid;who uuid;rows_before jsonb;at_time timestamptz;
BEGIN
 IF auth.uid()IS NULL OR public.account_deletion_access_allowed()IS NOT TRUE
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid()AND blocked_at IS NULL)
  THEN RAISE EXCEPTION 'unauthenticated' USING ERRCODE='42501';END IF;
 SELECT user_id,course_id INTO target,initial_course FROM public.enrollments WHERE id=p_enrollment_id;
 IF target IS NULL THEN RAISE EXCEPTION 'enrollment not found' USING ERRCODE='P0002';END IF;
 FOR who IN SELECT DISTINCT v FROM unnest(ARRAY[target,auth.uid()])v ORDER BY v LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(who::text,42007));
 END LOOP;
 IF initial_course=ANY(ARRAY['7630559a-6caf-42e7-97f9-1cd0e4598c39','7e5bc4e6-0629-4186-9745-a821cbe7255a']::uuid[])
  THEN PERFORM pg_advisory_xact_lock(7630559,178);END IF;
 SELECT * INTO e FROM public.enrollments WHERE id=p_enrollment_id FOR UPDATE;
 IF NOT FOUND OR e.user_id<>target OR e.course_id IS DISTINCT FROM initial_course THEN RAISE EXCEPTION 'enrollment changed' USING ERRCODE='40001';END IF;
 SELECT organization_id INTO org FROM public.courses WHERE id=e.course_id;
 IF p_organization_id IS NULL OR org IS DISTINCT FROM p_organization_id
  OR NOT public.can_access_course(e.course_id,'students.write')THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM public.platform_course_learning_policies WHERE course_id=e.course_id)
  OR EXISTS(SELECT 1 FROM public.platform_course_learning_bindings WHERE enrollment_id=e.id)
  THEN RAISE EXCEPTION 'PLP_EXPLICIT_RESET_REQUIRED' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=e.user_id)
  OR public.uc_enrollment_is_withdrawn(e.id)THEN RAISE EXCEPTION 'retained_enrollment_learning_denied' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(lp)ORDER BY lp.lesson_id),'[]'::jsonb)INTO rows_before
 FROM public.lesson_progress lp JOIN public.lessons l ON l.id=lp.lesson_id
 WHERE lp.user_id=e.user_id AND l.course_id=e.course_id;
 at_time:=clock_timestamp();
 INSERT INTO public.course_learning_progress_resets(enrollment_id,organization_id,user_id,course_id,actor_id,
 previous_epoch,learning_progress_epoch,reset_at,before_enrollment,lesson_progress_snapshot)
 VALUES(e.id,org,e.user_id,e.course_id,auth.uid(),e.learning_progress_epoch,e.learning_progress_epoch+1,at_time,to_jsonb(e),rows_before);
 DELETE FROM public.lesson_progress lp USING public.lessons l
 WHERE lp.lesson_id=l.id AND l.course_id=e.course_id AND lp.user_id=e.user_id;
 -- Existing PLP/retention/CSZ guards are NOT disabled or bypassed. Any denial rolls back this whole reset.
 UPDATE public.enrollments SET progress=0,status='active',completed_at=NULL,
 learning_progress_epoch=e.learning_progress_epoch+1,learning_progress_reset_at=at_time WHERE id=e.id;
 -- Preserve old credit records, revoke any current one even if status was already active.
 UPDATE public.course_manual_credits SET revoked_at=at_time,revoked_by=auth.uid()
 WHERE enrollment_id=e.id AND revoked_at IS NULL;
 RETURN jsonb_build_object('enrollmentId',e.id,'reset',true,'learning_progress_epoch',(e.learning_progress_epoch+1)::text,
 'learning_progress_reset_at',at_time);
END;$function$;
