-- ISOLATED SYNTHETIC LAB ONLY; extend the frozen PR201 model, never production.
-- Production completed_at is NOT NULL (fresh metadata verified30Oct); mirror that contract.
ALTER TABLE public.test_attempts ALTER COLUMN completed_at SET NOT NULL;
CREATE TABLE public.org_staff(user_id uuid,organization_id uuid,expires_at timestamptz);
CREATE FUNCTION public.is_org_owner(p_user uuid,p_org uuid)RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT EXISTS(SELECT 1 FROM public.lab_staff WHERE user_id=p_user AND organization_id=p_org)$f$;
CREATE FUNCTION public.has_org_staff_permission(p_user uuid,p_org uuid,p_permission text)RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT EXISTS(SELECT 1 FROM public.lab_staff WHERE user_id=p_user AND organization_id=p_org)$f$;
GRANT SELECT ON public.org_staff TO authenticated;

-- Match the assignment event table used to identify a reactivated enrolment.
CREATE TABLE public.uc_course_assignment_removal_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),organization_id uuid NOT NULL,user_id uuid NOT NULL,course_id uuid NOT NULL,group_id uuid,
 revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),state text NOT NULL CHECK(state IN('cancelled','active')),actor_id uuid NOT NULL,request_id uuid NOT NULL,
 preflight_sha256 text NOT NULL CHECK(preflight_sha256~'^[a-f0-9]{64}$'),before_enrollment jsonb NOT NULL,after_enrollment jsonb NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reason text NOT NULL DEFAULT 'erroneous_unstarted_assignment'CHECK(reason='erroneous_unstarted_assignment'),UNIQUE(enrollment_id,revision),UNIQUE(actor_id,request_id)
);
