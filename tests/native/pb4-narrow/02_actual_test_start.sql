\set ON_ERROR_STOP on
-- Actual saved engine and normalizer. Remaining auth, limits, photo and response plumbing is synthetic.
CREATE OR REPLACE FUNCTION public._test_normalize_options(p_options jsonb, p_correct_answer integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_options jsonb := p_options;
BEGIN
  IF jsonb_typeof(v_options) = 'string' THEN
    BEGIN
      v_options := (v_options #>> '{}')::jsonb;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Test content invalid: answer options are not a valid JSON array' USING ERRCODE = '22023';
    END;
  END IF;
  IF jsonb_typeof(v_options) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Test content invalid: answer options must be an array' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_options) = 0 THEN
    RAISE EXCEPTION 'Test content invalid: answer options are empty' USING ERRCODE = '22023';
  END IF;
  -- Preserve legacy keys, including NULL and out-of-range values, in the snapshot.
  -- Legal answers still use zero-based option indexes; these keys cannot earn a point.
  RETURN v_options;
END;
$function$;
CREATE TABLE public.test_attempt_start_requests(user_id uuid,lesson_id uuid,request_id uuid,session_id uuid);
ALTER TABLE public.final_test_photo_challenges ADD COLUMN enrollment_id uuid,ADD COLUMN course_id uuid;
CREATE FUNCTION public._test_manual_credit(lid uuid)RETURNS jsonb LANGUAGE sql AS $$SELECT NULL::jsonb$$;
CREATE FUNCTION public._test_attempt_limits(lid uuid,u uuid)RETURNS jsonb LANGUAGE sql AS $$SELECT'{"maxAttempts":0,"attemptsUsed":0,"maxAttemptsPerDay":0,"attemptsUsedToday":0}'::jsonb$$;
CREATE FUNCTION public._final_test_photo_required(lid uuid)RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE FUNCTION public._test_session_payload(sid uuid)RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('syntheticSessionId',sid)$$;
CREATE OR REPLACE FUNCTION public.lpr_start_test_attempt(p_lesson_id uuid, p_request_id uuid, p_expected_epoch text, p_legacy boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  e public.enrollments;
  v_session uuid;
  v_limits jsonb;
  v_questions jsonb;
  v_count integer;
  v_passing integer;
  v_show boolean;
  v_photo_required boolean;
  v_photo_id uuid;
  v_started_at timestamptz;
BEGIN
  e:=public.lpr_lock_own_lesson(p_lesson_id,p_expected_epoch,p_legacy);
  PERFORM public._assert_test_learner_access(p_lesson_id);
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'request_id is required' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_lesson_id::text, 0));
  PERFORM 1 FROM public.enrollments enr JOIN public.lessons l ON l.course_id = enr.course_id
    WHERE l.id = p_lesson_id AND enr.user_id = v_user FOR UPDATE OF enr;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrollment is not available' USING ERRCODE = '42501'; END IF;
  PERFORM public._assert_test_learner_access(p_lesson_id);
  IF public._test_manual_credit(p_lesson_id) IS NOT NULL THEN
    RAISE EXCEPTION 'Course already credited by the organization' USING ERRCODE = 'P0001';
  END IF;
  SELECT session_id INTO v_session FROM public.test_attempt_start_requests
    WHERE user_id = v_user AND lesson_id = p_lesson_id AND request_id = p_request_id;
  IF v_session IS NOT NULL THEN
    IF e.learning_progress_reset_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.test_attempt_sessions ss WHERE ss.id=v_session AND ss.started_at>=e.learning_progress_reset_at)
     THEN PERFORM public.lpr_reset_error(e.learning_progress_epoch,e.learning_progress_reset_at);END IF;
    RETURN public._test_session_payload(v_session)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
  END IF;
  -- A second tab or a network retry resumes the same attempt, including across midnight.
  SELECT id INTO v_session FROM public.test_attempt_sessions
    WHERE user_id = v_user AND lesson_id = p_lesson_id AND status = 'in_progress'
      AND(e.learning_progress_reset_at IS NULL OR started_at>=e.learning_progress_reset_at);
  IF v_session IS NOT NULL THEN
    INSERT INTO public.test_attempt_start_requests(user_id, lesson_id, request_id, session_id)
      VALUES (v_user, p_lesson_id, p_request_id, v_session);
    RETURN public._test_session_payload(v_session)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
  END IF;
  v_limits := public._test_attempt_limits(p_lesson_id, v_user);
  IF (v_limits->>'maxAttempts')::integer > 0
    AND (v_limits->>'attemptsUsed')::integer >= (v_limits->>'maxAttempts')::integer THEN
    RAISE EXCEPTION 'Attempts exhausted' USING ERRCODE = 'P0001', DETAIL = v_limits::text;
  END IF;
  IF (v_limits->>'maxAttemptsPerDay')::integer > 0
    AND (v_limits->>'attemptsUsedToday')::integer >= (v_limits->>'maxAttemptsPerDay')::integer THEN
    RAISE EXCEPTION 'Daily attempts exhausted' USING ERRCODE = 'P0001', DETAIL = v_limits::text;
  END IF;
  SELECT test_questions_to_show, test_passing_score, test_show_answers
    INTO v_count, v_passing, v_show FROM public.lessons WHERE id = p_lesson_id;
  -- Validate every candidate before sampling: malformed content must not randomly
  -- consume a quota slot or silently disappear from the configured question bank.
  WITH normalized AS MATERIALIZED (
    SELECT tq.id, tq.lesson_id, tq.question,
      public._test_normalize_options(tq.options, tq.correct_answer) AS options,
      tq.order_index, tq.correct_answer, tq.explanation, tq.image_url, tq.is_bank_question
    FROM public.test_questions tq WHERE tq.lesson_id = p_lesson_id
  )
  SELECT jsonb_agg(to_jsonb(q) ORDER BY q.position) INTO v_questions FROM (
    SELECT tq.*, row_number() OVER () AS position
    FROM (SELECT * FROM normalized ORDER BY random()
      LIMIT CASE WHEN v_count > 0 THEN v_count ELSE NULL END) tq
  ) q;
  IF v_questions IS NULL OR jsonb_array_length(v_questions) = 0 THEN
    RAISE EXCEPTION 'No test questions available' USING ERRCODE = '22023';
  END IF;
  -- Use one reservation timestamp for expiry and the session. Crossing the
  -- expiry boundary between SELECT and INSERT must not consume an invalid slot.
  v_started_at := clock_timestamp();
  v_photo_required := public._final_test_photo_required(p_lesson_id);
  IF v_photo_required THEN
    SELECT c.id INTO v_photo_id FROM public.final_test_photo_challenges c
      JOIN public.enrollments enr ON enr.id = c.enrollment_id AND enr.user_id = v_user AND enr.course_id = c.course_id
      WHERE c.user_id = v_user AND c.lesson_id = p_lesson_id AND c.request_id = p_request_id
        AND c.completed_at IS NOT NULL AND c.expires_at > v_started_at AND c.session_id IS NULL
        AND public._final_test_photo_object_valid(c.id)
      FOR UPDATE OF c;
    IF v_photo_id IS NULL THEN
      RAISE EXCEPTION 'Final test photo required' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  INSERT INTO public.test_attempt_sessions(user_id, lesson_id, request_id, started_at, questions_snapshot, passing_score, show_answers, requires_final_test_photo)
    VALUES (v_user, p_lesson_id, p_request_id, v_started_at, v_questions, coalesce(v_passing, 60), v_show, v_photo_required)
    RETURNING id INTO v_session;
  IF v_photo_id IS NOT NULL THEN
    UPDATE public.final_test_photo_challenges SET session_id = v_session WHERE id = v_photo_id;
  END IF;
  INSERT INTO public.test_attempt_start_requests(user_id, lesson_id, request_id, session_id)
    VALUES (v_user, p_lesson_id, p_request_id, v_session);
  RETURN public._test_session_payload(v_session)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
END;
$function$;
CREATE OR REPLACE FUNCTION fixture.start_test()RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$DECLARE sid uuid;rid uuid:=gen_random_uuid();ep text;BEGIN SELECT learning_progress_epoch::text INTO ep FROM public.enrollments WHERE user_id=auth.uid()AND course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072';PERFORM public.lpr_start_test_attempt('a727e07e-0508-4428-b344-fe2f17b95cbe',rid,ep,false);SELECT session_id INTO sid FROM public.test_attempt_start_requests WHERE request_id=rid;RETURN sid;END$$;

CREATE OR REPLACE FUNCTION public.lpr_guard_current_test_session()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE e public.enrollments;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,42007));
 IF EXISTS(SELECT 1 FROM public.lessons WHERE id=NEW.lesson_id AND course_id=ANY(ARRAY['7630559a-6caf-42e7-97f9-1cd0e4598c39','7e5bc4e6-0629-4186-9745-a821cbe7255a']::uuid[]))
  THEN PERFORM pg_advisory_xact_lock(7630559,178);END IF;
 SELECT x.* INTO e FROM public.enrollments x JOIN public.lessons l ON l.course_id=x.course_id
 WHERE x.user_id=NEW.user_id AND l.id=NEW.lesson_id FOR UPDATE OF x;
 IF NOT FOUND THEN RAISE EXCEPTION 'enrollment_not_found' USING ERRCODE='42501';END IF;
 IF e.learning_progress_reset_at IS NOT NULL AND NEW.started_at<e.learning_progress_reset_at
  THEN PERFORM public.lpr_reset_error(e.learning_progress_epoch,e.learning_progress_reset_at);END IF;
 IF NEW.status='in_progress' AND EXISTS(SELECT 1 FROM public.test_attempt_sessions s
 WHERE s.user_id=NEW.user_id AND s.lesson_id=NEW.lesson_id AND s.status='in_progress'
 AND(e.learning_progress_reset_at IS NULL OR s.started_at>=e.learning_progress_reset_at))
 THEN RAISE EXCEPTION 'one_active_test_attempt_per_learning_run' USING ERRCODE='23505';END IF;
 RETURN NEW;
END;$function$;
CREATE TRIGGER aaaa_lpr_current_session BEFORE INSERT ON public.test_attempt_sessions FOR EACH ROW EXECUTE FUNCTION public.lpr_guard_current_test_session();
