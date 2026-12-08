-- Expose a proven initial-run failed attempt in the staff summary.
-- Preserve current proof for completion, history, quotas, and reset behavior.
BEGIN;
DO $preimage$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.get_student_learning_results(uuid,uuid)'))
  IS DISTINCT FROM '47e87c5bd67b0d79bbb15aa6be67c480'
  OR to_regclass('public.uc_course_assignment_removal_events') IS NULL
 THEN RAISE EXCEPTION 'student_learning_results_preimage_or_assignment_history_missing' USING ERRCODE='55000';
 END IF;
END;$preimage$;

CREATE OR REPLACE FUNCTION public.get_student_learning_results(p_organization_id uuid,p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $summary$
DECLARE v_result jsonb;
BEGIN
 IF auth.uid()IS NULL OR public.account_deletion_access_allowed()IS NOT TRUE
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid()AND blocked_at IS NULL)
  OR NOT coalesce((
   public.has_role(auth.uid(),'admin'::public.app_role)
   OR public.is_org_owner(auth.uid(),p_organization_id)
   OR(EXISTS(SELECT 1 FROM public.org_staff s WHERE s.user_id=auth.uid()
    AND s.organization_id=p_organization_id AND(s.expires_at IS NULL OR s.expires_at>now()))
    AND public.has_org_staff_permission(auth.uid(),p_organization_id,'students.read'))
  ),false)THEN RAISE EXCEPTION 'student_results_forbidden' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=p_user_id
  AND p.organization_id=p_organization_id AND public.is_student_profile(p.user_id,p_organization_id))
  THEN RAISE EXCEPTION 'student_not_in_organization' USING ERRCODE='42501';END IF;
 WITH course_results AS(
  SELECT e.id AS enrollment_id,e.course_id,c.title AS course_title,
   coalesce(e.progress,0)AS progress,e.status,e.started_at,e.completed_at,
   coalesce(e.time_spent,0)AS time_spent,CASE WHEN mc.credited_at IS NOT NULL
    AND EXISTS(SELECT 1 FROM public.lessons ml WHERE ml.course_id=e.course_id)
    AND NOT EXISTS(SELECT 1 FROM public.lessons ml LEFT JOIN public.lesson_progress mp ON mp.lesson_id=ml.id AND mp.user_id=e.user_id
     WHERE ml.course_id=e.course_id AND NOT coalesce(mp.completed,false))THEN mc.credited_at ELSE NULL END AS manual_credited_at,
   e.learning_progress_epoch::text AS learning_progress_epoch,e.learning_progress_reset_at,
   coalesce(t.tests,'[]'::jsonb)AS tests
  FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id AND c.organization_id=p_organization_id
  LEFT JOIN public.course_manual_credits mc ON mc.enrollment_id=e.id AND mc.revoked_at IS NULL
  -- A reactivated assignment can keep the original enrollment row and start.
  LEFT JOIN LATERAL (
   SELECT greatest(e.started_at,max(ev.recorded_at)) AS started_at
   FROM public.uc_course_assignment_removal_events ev
   WHERE ev.enrollment_id=e.id AND ev.organization_id=p_organization_id
    AND ev.user_id=e.user_id AND ev.course_id=e.course_id AND ev.state='active'
  ) initial_run ON true
  LEFT JOIN LATERAL(
   SELECT jsonb_agg(jsonb_build_object(
    'lesson_id',l.id,'lesson_title',l.title,'score',a.score,'max_score',a.max_score,
    'percent',CASE WHEN a.max_score>0 THEN round(a.score::numeric*100/a.max_score)::integer ELSE NULL END,
    'passing_score',CASE WHEN a.id IS NULL THEN coalesce(l.test_passing_score,70)ELSE a.passing_score END,
    'passed',CASE WHEN mc.credited_at IS NOT NULL AND coalesce(lp.completed,false)THEN true WHEN a.id IS NULL THEN NULL
     WHEN NOT coalesce(lp.completed,false)AND coalesce(a.passed,CASE WHEN a.max_score>0 AND a.passing_score IS NOT NULL THEN round(a.score::numeric*100/a.max_score)>=a.passing_score ELSE NULL END)THEN NULL
     ELSE coalesce(a.passed,CASE WHEN a.max_score>0 AND a.passing_score IS NOT NULL THEN round(a.score::numeric*100/a.max_score)>=a.passing_score ELSE NULL END)END,
    'attempts_used',counts.total_count,'completed_at',a.completed_at,
    'manual_credited_at',CASE WHEN coalesce(lp.completed,false)THEN mc.credited_at ELSE NULL END,
    'current_run_attempts_used',counts.current_count,
    'current_completed',coalesce(lp.completed,false),'historical_attempts_used',counts.total_count,
    'last_historical_attempt_at',counts.last_at
   )ORDER BY l.order_index NULLS LAST,l.id)AS tests
   FROM public.lessons l
   LEFT JOIN public.lesson_progress lp ON lp.user_id=p_user_id AND lp.lesson_id=l.id
   LEFT JOIN LATERAL(
    SELECT ta.id,ta.score,ta.max_score,ta.passed,coalesce(ta.passing_score,ss.passing_score)AS passing_score,ta.completed_at
    FROM public.test_attempts ta LEFT JOIN public.test_attempt_sessions ss ON ss.id=ta.session_id
     AND ss.user_id=ta.user_id AND ss.lesson_id=ta.lesson_id
    WHERE ta.user_id=p_user_id AND ta.lesson_id=l.id
     AND((e.learning_progress_epoch=0 AND coalesce(lp.completed,false))
       OR(e.learning_progress_epoch=0 AND e.learning_progress_reset_at IS NULL
        AND e.status IN ('active','completed') AND ta.passed IS FALSE
        AND ss.status='completed' AND ss.started_at>=initial_run.started_at
        AND ss.started_at=ta.started_at AND ss.submitted_at=ta.completed_at)
       OR(e.learning_progress_reset_at IS NOT NULL AND ss.started_at>=e.learning_progress_reset_at))
    ORDER BY ta.completed_at DESC NULLS LAST,ta.id DESC LIMIT 1
   )a ON true
   CROSS JOIN LATERAL(
    SELECT count(*)AS total_count,max(ta.completed_at)AS last_at,
     count(*)FILTER(WHERE(e.learning_progress_epoch=0 AND coalesce(lp.completed,false))
       OR(e.learning_progress_epoch=0 AND e.learning_progress_reset_at IS NULL
        AND e.status IN ('active','completed') AND ta.passed IS FALSE
        AND ss.status='completed' AND ss.started_at>=initial_run.started_at
        AND ss.started_at=ta.started_at AND ss.submitted_at=ta.completed_at)
      OR(e.learning_progress_reset_at IS NOT NULL AND ss.started_at>=e.learning_progress_reset_at))AS current_count
    FROM public.test_attempts ta LEFT JOIN public.test_attempt_sessions ss ON ss.id=ta.session_id
     AND ss.user_id=ta.user_id AND ss.lesson_id=ta.lesson_id
    WHERE ta.user_id=p_user_id AND ta.lesson_id=l.id
   )counts
   WHERE l.course_id=e.course_id AND l.type='test'
  )t ON true
  WHERE e.user_id=p_user_id
 )
 SELECT coalesce(jsonb_agg(to_jsonb(r)ORDER BY r.course_title,r.course_id),'[]'::jsonb)
 INTO v_result FROM course_results r;
 RETURN jsonb_build_object('organization_id',p_organization_id,'user_id',p_user_id,'courses',v_result);
END;$summary$;
COMMIT;
