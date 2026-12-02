-- One new additive PB4-only migration. No source content, publication or generic function changes.
BEGIN;
-- OFFLINE NARROW CANDIDATE. Root qualification/review/CI required before installation.
-- Only Tech PB4. Reuse existing immutable test start/submit engine unchanged.
CREATE SCHEMA pb4_practice_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA pb4_practice_private FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION pb4_practice_private.practice_ready(p_user uuid,p_lesson uuid,p_epoch bigint,p_boundary timestamptz)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $body$
 SELECT coalesce((SELECT h.status='approved' AND h.score BETWEEN 0 AND 100
  AND h.reviewer_id IS NOT NULL AND h.reviewer_id<>h.student_id
  AND h.reviewed_at IS NOT NULL AND h.reviewed_at>=h.submitted_at
  AND coalesce(h.reviewer_comment,'') ~ '[^[:space:]]'
  FROM public.homework_submissions h
  WHERE h.student_id=p_user AND h.lesson_id=p_lesson
   AND h.course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072'
   AND h.organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'
   AND h.learning_progress_epoch=p_epoch AND h.submitted_at>=p_boundary
  ORDER BY h.submitted_at DESC,h.id DESC LIMIT 1),false);
$body$;

CREATE FUNCTION pb4_practice_private.test_ready(p_user uuid,p_boundary timestamptz)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $body$
DECLARE a record;grade integer;total integer;
BEGIN
 -- Existing engine owns INSERT/UPDATE. Validate its SAVED snapshot/settings,
 -- never the live question bank: a lawful A session remains lawful after B.
 FOR a IN SELECT t.*,s.questions_snapshot,s.status session_status,s.submitted_at session_submitted_at,
   s.started_at session_started_at,s.passing_score session_passing_score
  FROM public.test_attempts t JOIN public.test_attempt_sessions s
   ON s.id=t.session_id AND s.user_id=t.user_id AND s.lesson_id=t.lesson_id
  WHERE t.user_id=p_user AND t.lesson_id='a727e07e-0508-4428-b344-fe2f17b95cbe'
   AND t.passed IS TRUE AND s.status='completed' AND s.started_at>=p_boundary
 LOOP
  IF a.started_at IS DISTINCT FROM a.session_started_at OR a.completed_at IS DISTINCT FROM a.session_submitted_at
   OR a.completed_at<a.started_at OR a.session_passing_score NOT BETWEEN 0 AND 100
   OR a.passing_score IS DISTINCT FROM a.session_passing_score
   OR a.max_score<=0 OR a.score NOT BETWEEN 0 AND a.max_score
   OR jsonb_typeof(a.questions_snapshot) IS DISTINCT FROM 'array'
   OR jsonb_typeof(a.answers) IS DISTINCT FROM 'object' THEN CONTINUE;END IF;
  IF jsonb_array_length(a.questions_snapshot)<>a.max_score
   OR a.shown_question_ids IS DISTINCT FROM(SELECT jsonb_agg(q->'id')FROM jsonb_array_elements(a.questions_snapshot)q)
   THEN CONTINUE;END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(a.answers)x
    LEFT JOIN LATERAL(SELECT q FROM jsonb_array_elements(a.questions_snapshot)q WHERE q->>'id'=x.key)item ON true
    WHERE item.q IS NULL OR jsonb_typeof(x.value)<>'number' OR x.value::text!~'^[0-9]+$'
     OR CASE WHEN jsonb_typeof(x.value)='number' AND x.value::text~'^[0-9]+$'
       THEN x.value::text::numeric>=jsonb_array_length(item.q->'options') ELSE false END)
   THEN CONTINUE;END IF;
  SELECT count(*)::integer,count(*)FILTER(WHERE a.answers->(q->>'id')=q->'correct_answer')::integer
   INTO total,grade FROM jsonb_array_elements(a.questions_snapshot)q;
  IF total=a.max_score AND grade=a.score AND round(grade*100.0/total)>=a.session_passing_score THEN RETURN true;END IF;
 END LOOP;
 RETURN false;
END;
$body$;

CREATE FUNCTION pb4_practice_private.enrollment_ready(e public.enrollments,p_previous public.enrollments)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $body$
DECLARE boundary timestamptz;lid uuid;
BEGIN
 IF e.course_id<>'2c333f8c-4eb5-4a24-8e49-67b5ffd35072'
  OR EXISTS(SELECT 1 FROM public.account_deletion_revocations r WHERE r.user_id=e.user_id)
  OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=e.user_id
    AND p.organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b' AND p.blocked_at IS NULL)
  OR public.uc_enrollment_is_withdrawn(e.id)
  OR(p_previous.expires_at IS NOT NULL AND p_previous.expires_at<=now() AND p_previous.status IS DISTINCT FROM 'completed') THEN RETURN false;END IF;
 boundary:=coalesce(e.learning_progress_reset_at,e.started_at);
 FOREACH lid IN ARRAY ARRAY['b70cf0b1-c6c3-40e9-a68f-e9ffea19c7b3','fdf016ab-9286-4d58-94ec-989dd4e68e82',
   '6f1ac542-8b8c-42bc-9852-a5502104f1a3','dff409ed-5e47-40c3-bef3-c76850edfafe']::uuid[] LOOP
  IF NOT pb4_practice_private.practice_ready(e.user_id,lid,e.learning_progress_epoch,boundary) THEN RETURN false;END IF;
 END LOOP;
 IF NOT pb4_practice_private.test_ready(e.user_id,boundary) THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['b70cf0b1-c6c3-40e9-a68f-e9ffea19c7b3','fdf016ab-9286-4d58-94ec-989dd4e68e82','6f1ac542-8b8c-42bc-9852-a5502104f1a3','dff409ed-5e47-40c3-bef3-c76850edfafe','a727e07e-0508-4428-b344-fe2f17b95cbe']::uuid[])x WHERE NOT EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=x AND l.course_id=e.course_id))THEN RETURN false;END IF;
 RETURN NOT EXISTS(SELECT 1 FROM public.lessons l WHERE l.course_id=e.course_id
   AND NOT EXISTS(SELECT 1 FROM public.lesson_progress p WHERE p.user_id=e.user_id AND p.lesson_id=l.id AND p.completed));
END;
$body$;

CREATE FUNCTION pb4_practice_private.guard_homework()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $body$
DECLARE cid uuid;e public.enrollments;latest public.homework_submissions;boundary timestamptz;
BEGIN
 cid:=CASE WHEN TG_OP='DELETE' THEN OLD.course_id ELSE NEW.course_id END;
 IF cid IS DISTINCT FROM '2c333f8c-4eb5-4a24-8e49-67b5ffd35072'::uuid
  AND NOT(TG_OP='UPDATE' AND OLD.course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072')
  AND NOT EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=CASE WHEN TG_OP='DELETE' THEN OLD.lesson_id ELSE NEW.lesson_id END
    AND l.course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072')
  THEN IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;END IF;
 -- Exact pre-existing erasure boundary only; never grants learning credit.
 IF TG_OP<>'INSERT' AND public.plp_privacy_erase(OLD.student_id) THEN
  IF TG_OP='DELETE' THEN RETURN OLD;END IF;
  IF NEW.id=OLD.id AND NEW.student_id=OLD.student_id AND NEW.course_id=OLD.course_id AND NEW.lesson_id=OLD.lesson_id
   THEN RETURN NEW;END IF;
 END IF;
 IF TG_OP='UPDATE' AND public.plp_privacy_erase(OLD.reviewer_id)
  AND(to_jsonb(NEW)-ARRAY['reviewer_id','reviewer_comment','reviewed_at'])=(to_jsonb(OLD)-ARRAY['reviewer_id','reviewer_comment','reviewed_at'])
  AND NEW.reviewer_id IS NULL AND NEW.reviewer_comment IS NULL AND NEW.reviewed_at IS NULL THEN RETURN NEW;END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'PB4_HOMEWORK_HISTORY_IMMUTABLE' USING ERRCODE='42501';END IF;
 IF auth.uid() IS NULL OR public.account_deletion_access_allowed() IS NOT TRUE
  OR EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid() AND blocked_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=NEW.student_id)
  THEN RAISE EXCEPTION 'PB4_HOMEWORK_ACTOR_REQUIRED' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.student_id::text,42007));
 SELECT * INTO e FROM public.enrollments WHERE user_id=NEW.student_id
  AND course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072' FOR UPDATE;
 IF e.id IS NULL OR e.status<>'active'
  OR cid<>e.course_id OR NEW.organization_id<>'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'
  OR NEW.learning_progress_epoch IS DISTINCT FROM e.learning_progress_epoch
  OR NOT EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=NEW.lesson_id AND l.course_id=e.course_id AND l.type='homework')
  OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=NEW.student_id
   AND p.organization_id=NEW.organization_id AND p.blocked_at IS NULL)
  OR public.uc_enrollment_is_withdrawn(e.id)
  THEN RAISE EXCEPTION 'PB4_CURRENT_HOMEWORK_CONTEXT_REQUIRED' USING ERRCODE='42501';END IF;
 boundary:=coalesce(e.learning_progress_reset_at,e.started_at);
 SELECT * INTO latest FROM public.homework_submissions h WHERE h.student_id=NEW.student_id
  AND h.course_id=e.course_id AND h.lesson_id=NEW.lesson_id AND h.learning_progress_epoch=e.learning_progress_epoch
  ORDER BY h.submitted_at DESC,h.id DESC LIMIT 1;
 IF TG_OP='INSERT' THEN
  IF auth.uid()<>NEW.student_id OR public.can_access_course_as_learner(e.course_id) IS NOT TRUE
   OR NEW.status<>'pending' OR NEW.score IS NOT NULL OR NEW.reviewer_id IS NOT NULL
   OR NEW.reviewed_at IS NOT NULL OR NEW.reviewer_comment IS NOT NULL
   OR (coalesce(NEW.content,'') !~ '[^[:space:]]' AND coalesce(NEW.attachments,'[]'::jsonb)='[]'::jsonb)
   OR jsonb_typeof(coalesce(NEW.attachments,'[]'::jsonb))<>'array'
   OR(latest.id IS NOT NULL AND latest.status NOT IN('revision','rejected'))
   THEN RAISE EXCEPTION 'PB4_OWN_PENDING_SUBMISSION_REQUIRED' USING ERRCODE='42501';END IF;
  NEW.submitted_at:=greatest(clock_timestamp(),boundary,coalesce(latest.submitted_at,'-infinity'::timestamptz)+interval'1 microsecond');
  NEW.created_at:=NEW.submitted_at;
 ELSE
  IF(to_jsonb(NEW)-ARRAY['status','score','reviewer_id','reviewer_comment','reviewed_at'])
    IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['status','score','reviewer_id','reviewer_comment','reviewed_at'])
   OR OLD.status<>'pending' OR latest.id IS DISTINCT FROM OLD.id OR OLD.submitted_at<boundary
   OR auth.uid()=NEW.student_id OR public.can_access_course(e.course_id,'homework.write') IS NOT TRUE
   THEN RAISE EXCEPTION 'PB4_REAL_LATEST_REVIEWER_REQUIRED' USING ERRCODE='42501';END IF;
  IF NEW.status NOT IN('approved','revision','rejected') OR(NEW.score IS NOT NULL AND NEW.score NOT BETWEEN 0 AND 100)
   OR(NEW.status='approved' AND(NEW.score IS NULL OR coalesce(NEW.reviewer_comment,'') !~ '[^[:space:]]'))
   THEN RAISE EXCEPTION 'PB4_EXPLICIT_SCORE_AND_JUSTIFICATION_REQUIRED' USING ERRCODE='23514';END IF;
  NEW.reviewer_id:=auth.uid();NEW.reviewed_at:=clock_timestamp();
 END IF;
 RETURN NEW;
END;
$body$;

CREATE FUNCTION pb4_practice_private.guard_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $body$
DECLARE e public.enrollments;boundary timestamptz;cid uuid;
BEGIN
 SELECT course_id INTO cid FROM public.lessons WHERE id=NEW.lesson_id;
 IF cid IS DISTINCT FROM '2c333f8c-4eb5-4a24-8e49-67b5ffd35072'::uuid
  AND NOT(TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=OLD.lesson_id
    AND l.course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072')) THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.lesson_id IS DISTINCT FROM OLD.lesson_id)
  THEN RAISE EXCEPTION 'PB4_PROGRESS_IDENTITY_IMMUTABLE' USING ERRCODE='42501';END IF;
 IF NOT NEW.completed OR(TG_OP='UPDATE' AND OLD.completed) THEN RETURN NEW;END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,42007));
 SELECT * INTO e FROM public.enrollments WHERE user_id=NEW.user_id AND course_id=cid FOR UPDATE;
 IF e.id IS NULL OR e.status NOT IN('active','completed')
  OR public.uc_enrollment_is_withdrawn(e.id)
  OR EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=NEW.user_id)
  OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=NEW.user_id
   AND p.organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b' AND p.blocked_at IS NULL)
  OR(e.expires_at IS NOT NULL AND e.expires_at<=now() AND e.status<>'completed')
  THEN RAISE EXCEPTION 'PB4_CURRENT_ENROLLMENT_REQUIRED' USING ERRCODE='42501';END IF;
 boundary:=coalesce(e.learning_progress_reset_at,e.started_at);
 IF NEW.lesson_id=ANY(ARRAY['b70cf0b1-c6c3-40e9-a68f-e9ffea19c7b3','fdf016ab-9286-4d58-94ec-989dd4e68e82',
   '6f1ac542-8b8c-42bc-9852-a5502104f1a3','dff409ed-5e47-40c3-bef3-c76850edfafe']::uuid[])
  AND NOT pb4_practice_private.practice_ready(e.user_id,NEW.lesson_id,e.learning_progress_epoch,boundary)
  THEN RAISE EXCEPTION 'PB4_TEACHER_APPROVAL_REQUIRED' USING ERRCODE='23514';END IF;
 IF NEW.lesson_id='a727e07e-0508-4428-b344-fe2f17b95cbe'
  AND NOT pb4_practice_private.test_ready(e.user_id,boundary)
  THEN RAISE EXCEPTION 'PB4_CURRENT_SERVER_TEST_REQUIRED' USING ERRCODE='23514';END IF;
 RETURN NEW;
END;
$body$;

CREATE FUNCTION pb4_practice_private.guard_enrollment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $body$
BEGIN
 IF NEW.course_id IS DISTINCT FROM '2c333f8c-4eb5-4a24-8e49-67b5ffd35072'::uuid
  AND NOT(TG_OP='UPDATE' AND OLD.course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072') THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.course_id IS DISTINCT FROM OLD.course_id)
  THEN RAISE EXCEPTION 'PB4_ENROLLMENT_IDENTITY_IMMUTABLE' USING ERRCODE='42501';END IF;
 IF TG_OP='UPDATE' AND(ROW(NEW.access_days,NEW.started_at,NEW.expires_at,NEW.learning_progress_epoch,NEW.learning_progress_reset_at)
  IS DISTINCT FROM ROW(OLD.access_days,OLD.started_at,OLD.expires_at,OLD.learning_progress_epoch,OLD.learning_progress_reset_at)
  OR NEW.progress<OLD.progress OR(NEW.status IS DISTINCT FROM OLD.status AND NEW.status<>'completed')
  OR(OLD.completed_at IS NOT NULL AND NEW.completed_at IS DISTINCT FROM OLD.completed_at))
  AND(auth.uid() IS NULL OR public.account_deletion_access_allowed() IS NOT TRUE
   OR EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid() AND blocked_at IS NOT NULL)
   OR public.can_access_course(OLD.course_id,'students.write') IS NOT TRUE)
  THEN RAISE EXCEPTION 'PB4_STAFF_REQUIRED_FOR_ACCESS_OR_RESET_CHANGE' USING ERRCODE='42501';END IF;
 IF TG_OP='INSERT' AND(auth.uid() IS NULL OR public.account_deletion_access_allowed() IS NOT TRUE
  OR EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid() AND blocked_at IS NOT NULL)
  OR public.can_access_course(NEW.course_id,'students.write') IS NOT TRUE)
  THEN RAISE EXCEPTION 'PB4_STAFF_ENROLLMENT_REQUIRED' USING ERRCODE='42501';END IF;
 IF TG_OP='INSERT' AND(NEW.progress<>0 OR NEW.status='completed' OR NEW.completed_at IS NOT NULL
  OR NEW.learning_progress_epoch<>0 OR NEW.learning_progress_reset_at IS NOT NULL)
  THEN RAISE EXCEPTION 'PB4_NEW_ENROLLMENT_REQUIRES_CLEAN_PROGRESS' USING ERRCODE='23514';END IF;
 IF TG_OP='UPDATE' AND (NEW.progress>=100 OR NEW.status='completed' OR NEW.completed_at IS NOT NULL)
  AND (NEW.progress IS DISTINCT FROM OLD.progress OR NEW.status IS DISTINCT FROM OLD.status OR NEW.completed_at IS DISTINCT FROM OLD.completed_at)
  AND NOT pb4_practice_private.enrollment_ready(NEW,OLD)
  THEN RAISE EXCEPTION 'PB4_ALL_PRACTICES_AND_TEST_REQUIRED' USING ERRCODE='23514';END IF;
 RETURN NEW;
END;
$body$;
CREATE TRIGGER zzzzzzzzz_pb4_narrow_homework_guard BEFORE INSERT OR UPDATE OR DELETE ON public.homework_submissions
 FOR EACH ROW EXECUTE FUNCTION pb4_practice_private.guard_homework();
CREATE TRIGGER zzzzzzzzz_pb4_narrow_progress_guard BEFORE INSERT OR UPDATE ON public.lesson_progress
 FOR EACH ROW EXECUTE FUNCTION pb4_practice_private.guard_progress();
-- This name sorts after existing auto_complete_enrollment and other BEFORE guards.
CREATE TRIGGER zzzzzzzzz_pb4_narrow_enrollment_guard BEFORE INSERT OR UPDATE ON public.enrollments
 FOR EACH ROW EXECUTE FUNCTION pb4_practice_private.guard_enrollment();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA pb4_practice_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SCHEMA pb4_practice_private FROM PUBLIC,anon,authenticated,service_role;

-- OFFLINE private technical-authoring archive; not public course_snapshots/history.
-- Apply only through the separately qualified same-ID draft CAS. No Restore API.
CREATE SCHEMA pb4_authoring_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA pb4_authoring_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE pb4_authoring_private.content_archives(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 course_id uuid NOT NULL REFERENCES public.courses(id)ON DELETE CASCADE,
 organization_id uuid NOT NULL REFERENCES public.organizations(id)ON DELETE CASCADE,
 source_candidate_sha256 text NOT NULL CHECK(source_candidate_sha256~'^[0-9a-f]{64}$'),
 payload jsonb NOT NULL,
 payload_sha256 text NOT NULL CHECK(payload_sha256~'^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072'::uuid),
 CHECK(organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid),
 UNIQUE(course_id,source_candidate_sha256)
);
ALTER TABLE pb4_authoring_private.content_archives ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pb4_authoring_private.content_archives FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION pb4_authoring_private.guard_archive()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public
AS $body$
DECLARE item jsonb;option_value jsonb;key text;
BEGIN
 IF TG_OP='DELETE' THEN
  -- Real parent removal/its FK cascade may erase the technical payload.
  -- No GUC, auth-role or table-owner exception for deleting a live archive.
  IF NOT EXISTS(SELECT 1 FROM public.courses WHERE id=OLD.course_id)
   OR NOT EXISTS(SELECT 1 FROM public.organizations WHERE id=OLD.organization_id)THEN RETURN OLD;END IF;
  RAISE EXCEPTION 'PB4_TECHNICAL_ARCHIVE_IMMUTABLE' USING ERRCODE='42501';
 END IF;
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'PB4_TECHNICAL_ARCHIVE_IMMUTABLE' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.courses WHERE id=NEW.course_id AND organization_id=NEW.organization_id)
  THEN RAISE EXCEPTION 'PB4_TECHNICAL_ARCHIVE_CONTEXT' USING ERRCODE='23514';END IF;
 IF jsonb_typeof(NEW.payload)IS DISTINCT FROM'object'
  OR NOT(NEW.payload?&ARRAY['modules','lessons','test_questions','course_settings'])
  OR EXISTS(SELECT 1 FROM jsonb_object_keys(NEW.payload)k WHERE k<>ALL(ARRAY['modules','lessons','test_questions','course_settings']))
  OR jsonb_typeof(NEW.payload->'modules')IS DISTINCT FROM'array'
  OR jsonb_typeof(NEW.payload->'lessons')IS DISTINCT FROM'array'
  OR jsonb_typeof(NEW.payload->'test_questions')IS DISTINCT FROM'array'
  OR jsonb_typeof(NEW.payload->'course_settings')IS DISTINCT FROM'object'
  THEN RAISE EXCEPTION 'PB4_ONLY_TECHNICAL_ARCHIVE_PAYLOAD' USING ERRCODE='23514';END IF;
 FOR item IN SELECT x FROM jsonb_array_elements(NEW.payload->'modules')x LOOP
  IF jsonb_typeof(item)IS DISTINCT FROM'object'OR EXISTS(SELECT 1 FROM jsonb_object_keys(item)k WHERE k<>ALL(ARRAY['id','title','order_index']))
   THEN RAISE EXCEPTION 'PB4_ARCHIVE_MODULE_ALLOWLIST' USING ERRCODE='23514';END IF;
 END LOOP;
 FOR item IN SELECT x FROM jsonb_array_elements(NEW.payload->'lessons')x LOOP
  IF jsonb_typeof(item)IS DISTINCT FROM'object'OR EXISTS(SELECT 1 FROM jsonb_object_keys(item)k WHERE k<>ALL(ARRAY[
   'id','module_id','title','type','content','order_index','is_locked','test_passing_score','test_questions_count',
   'test_questions_to_show','test_max_attempts','test_max_attempts_per_day','test_show_answers','metadata']))
   THEN RAISE EXCEPTION 'PB4_ARCHIVE_LESSON_ALLOWLIST' USING ERRCODE='23514';END IF;
  IF jsonb_typeof(item->'metadata')IS DISTINCT FROM'object'OR EXISTS(SELECT 1 FROM jsonb_object_keys(item->'metadata')k
    WHERE k<>ALL(ARRAY['academic_hours','authoring_status','final_assessment','teacher_review_required']))
   THEN RAISE EXCEPTION 'PB4_ARCHIVE_TECHNICAL_METADATA_ONLY' USING ERRCODE='23514';END IF;
 END LOOP;
 FOR item IN SELECT x FROM jsonb_array_elements(NEW.payload->'test_questions')x LOOP
  IF jsonb_typeof(item)IS DISTINCT FROM'object'OR EXISTS(SELECT 1 FROM jsonb_object_keys(item)k WHERE k<>ALL(ARRAY[
   'id','lesson_id','question','options','correct_answer','order_index','explanation','is_bank_question','image_url']))
   THEN RAISE EXCEPTION 'PB4_ARCHIVE_QUESTION_ALLOWLIST' USING ERRCODE='23514';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(NEW.payload->'course_settings')k WHERE k<>ALL(ARRAY[
   'skip_video_identification','sequential_lessons','allow_video_seek','allow_materials_download','require_final_test_photo']))
  THEN RAISE EXCEPTION 'PB4_ARCHIVE_COURSE_SETTINGS_ALLOWLIST' USING ERRCODE='23514';END IF;

 -- This is a typed technical projection, not a semantic free-text PII detector.
 FOR item IN SELECT x FROM jsonb_array_elements(NEW.payload->'modules')x LOOP
  IF jsonb_typeof(item->'id')IS DISTINCT FROM'string'OR jsonb_typeof(item->'title')IS DISTINCT FROM'string'
   OR jsonb_typeof(item->'order_index')IS DISTINCT FROM'number'THEN RAISE EXCEPTION 'PB4_ARCHIVE_MODULE_TYPES' USING ERRCODE='23514';END IF;
 END LOOP;
 FOR item IN SELECT x FROM jsonb_array_elements(NEW.payload->'lessons')x LOOP
  IF jsonb_typeof(item->'id')IS DISTINCT FROM'string'OR jsonb_typeof(item->'title')IS DISTINCT FROM'string'
   OR jsonb_typeof(item->'type')IS DISTINCT FROM'string'OR NOT(item?'content')
   OR jsonb_typeof(item->'content')NOT IN('string','null')OR jsonb_typeof(item->'order_index')IS DISTINCT FROM'number'
   THEN RAISE EXCEPTION 'PB4_ARCHIVE_LESSON_TYPES' USING ERRCODE='23514';END IF;
  FOR key IN SELECT jsonb_object_keys(item->'metadata')LOOP
   IF(key='academic_hours'AND jsonb_typeof(item->'metadata'->key)<>'number')
    OR(key='authoring_status'AND jsonb_typeof(item->'metadata'->key)<>'string')
    OR(key IN('final_assessment','teacher_review_required')AND jsonb_typeof(item->'metadata'->key)<>'boolean')
    THEN RAISE EXCEPTION 'PB4_ARCHIVE_METADATA_TYPES' USING ERRCODE='23514';END IF;
  END LOOP;
 END LOOP;
 FOR item IN SELECT x FROM jsonb_array_elements(NEW.payload->'test_questions')x LOOP
  IF jsonb_typeof(item->'id')IS DISTINCT FROM'string'OR jsonb_typeof(item->'lesson_id')IS DISTINCT FROM'string'
   OR jsonb_typeof(item->'question')IS DISTINCT FROM'string'OR jsonb_typeof(item->'options')IS DISTINCT FROM'array'
   OR jsonb_typeof(item->'correct_answer')NOT IN('number','null')
   THEN RAISE EXCEPTION 'PB4_ARCHIVE_QUESTION_TYPES' USING ERRCODE='23514';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_each(NEW.payload->'course_settings')x WHERE jsonb_typeof(x.value)NOT IN('boolean','null'))
  THEN RAISE EXCEPTION 'PB4_ARCHIVE_SETTINGS_TYPES' USING ERRCODE='23514';END IF;

 FOR item IN SELECT x FROM jsonb_array_elements(NEW.payload->'lessons')x LOOP
  IF EXISTS(SELECT 1 FROM jsonb_each(item)x WHERE
    (x.key IN('module_id')AND jsonb_typeof(x.value)NOT IN('string','null'))
    OR(x.key IN('is_locked','test_show_answers')AND jsonb_typeof(x.value)NOT IN('boolean','null'))
    OR(x.key IN('test_passing_score','test_questions_count','test_questions_to_show','test_max_attempts','test_max_attempts_per_day')AND jsonb_typeof(x.value)NOT IN('number','null')))
   THEN RAISE EXCEPTION 'PB4_ARCHIVE_LESSON_SETTING_TYPES' USING ERRCODE='23514';END IF;
 END LOOP;
 FOR item IN SELECT x FROM jsonb_array_elements(NEW.payload->'test_questions')x LOOP
  IF EXISTS(SELECT 1 FROM jsonb_each(item)x WHERE
    (x.key IN('image_url','explanation')AND jsonb_typeof(x.value)NOT IN('string','null'))
    OR(x.key='is_bank_question'AND jsonb_typeof(x.value)<>'boolean')
    OR(x.key='order_index'AND jsonb_typeof(x.value)<>'number'))
   THEN RAISE EXCEPTION 'PB4_ARCHIVE_QUESTION_SETTING_TYPES' USING ERRCODE='23514';END IF;
  FOR option_value IN SELECT x FROM jsonb_array_elements(item->'options')x LOOP
   IF jsonb_typeof(option_value)='string'THEN CONTINUE;END IF;
   IF jsonb_typeof(option_value)IS DISTINCT FROM'object'THEN RAISE EXCEPTION 'PB4_ARCHIVE_OPTION_TYPES' USING ERRCODE='23514';END IF;
   IF jsonb_typeof(option_value->'text')IS DISTINCT FROM'string'
    OR EXISTS(SELECT 1 FROM jsonb_object_keys(option_value)k WHERE k<>ALL(ARRAY['text','image_url']))
    OR(option_value?'image_url'AND jsonb_typeof(option_value->'image_url')NOT IN('string','null'))
    THEN RAISE EXCEPTION 'PB4_ARCHIVE_OPTION_TYPES' USING ERRCODE='23514';END IF;
  END LOOP;
 END LOOP;
 NEW.payload_sha256:=encode(sha256(convert_to(NEW.payload::text,'UTF8')),'hex');
 RETURN NEW;
END;
$body$;
CREATE TRIGGER pb4_technical_archive_guard BEFORE INSERT OR UPDATE OR DELETE ON pb4_authoring_private.content_archives
 FOR EACH ROW EXECUTE FUNCTION pb4_authoring_private.guard_archive();
CREATE FUNCTION pb4_authoring_private.guard_archive_truncate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public
AS $body$BEGIN RAISE EXCEPTION 'PB4_TECHNICAL_ARCHIVE_NO_TRUNCATE' USING ERRCODE='42501';END;$body$;
CREATE TRIGGER pb4_technical_archive_no_truncate BEFORE TRUNCATE ON pb4_authoring_private.content_archives
 FOR EACH STATEMENT EXECUTE FUNCTION pb4_authoring_private.guard_archive_truncate();
REVOKE ALL ON ALL TABLES IN SCHEMA pb4_authoring_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA pb4_authoring_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SCHEMA pb4_authoring_private FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
