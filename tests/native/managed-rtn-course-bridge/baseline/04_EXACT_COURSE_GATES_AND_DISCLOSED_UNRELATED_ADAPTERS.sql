SET ROLE postgres;
SET check_function_bodies=false;
-- Exact qualified-main critical course gate: 20261106120000_organization_billing_hold.sql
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
-- Exact qualified-main critical course gate: 20260728072432_172e4e18-e52e-495d-b1ff-d3e5d3c04b9d.sql
CREATE OR REPLACE FUNCTION public.can_access_course(_course_id uuid, _permission text DEFAULT 'courses.read')
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.courses c
    WHERE c.id = _course_id
      AND public.can_access_organization(c.organization_id, _permission)
  )
$$;
SET check_function_bodies=true;

SET ROLE postgres;
-- Only unrelated photo/PLP-domain adapters remain below. Critical course gates are exact main sources.
CREATE OR REPLACE FUNCTION public._final_test_photo_required(p uuid)RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE OR REPLACE FUNCTION public._final_test_photo_object_valid(p uuid)RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
CREATE OR REPLACE FUNCTION public._paid_20260922_lesson_read(p uuid,a boolean,b boolean)RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
CREATE OR REPLACE FUNCTION public.plp_sha(p jsonb)RETURNS text LANGUAGE sql IMMUTABLE AS $$SELECT md5(p::text)$$;
