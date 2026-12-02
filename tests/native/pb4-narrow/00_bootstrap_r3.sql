\set ON_ERROR_STOP on
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon')THEN CREATE ROLE anon NOLOGIN;END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated')THEN CREATE ROLE authenticated NOLOGIN;END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role')THEN CREATE ROLE service_role NOLOGIN;END IF;END$$;
CREATE SCHEMA auth;
CREATE SCHEMA fixture;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'authenticated')$$;
GRANT USAGE ON SCHEMA auth,fixture TO authenticated,service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated,service_role;
CREATE TABLE public.courses (
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 organization_id uuid NOT NULL,
 category_id uuid,
 title text NOT NULL,
 description text,
 duration text,
 is_published boolean DEFAULT false NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 updated_at timestamp with time zone DEFAULT now() NOT NULL,
 skip_video_identification boolean DEFAULT true,
 sequential_lessons boolean DEFAULT false NOT NULL,
 allow_video_seek boolean DEFAULT true NOT NULL,
 frdo_program_type text,
 frdo_document_type text,
 frdo_professional_area text,
 frdo_specialty_group text,
 frdo_qualification_name text,
 frdo_profession_name text,
 frdo_qualification_rank text,
 training_form text DEFAULT 'Очная'::text,
 frdo_duration_hours integer,
 frdo_financing_source text,
 frdo_education_form text,
 retraining_period_months integer,
 reminder_advance_days integer DEFAULT 30 NOT NULL,
 notify_on_completion boolean DEFAULT false NOT NULL,
 completion_notify_emails text,
 source_order_id uuid,
 source_course_id uuid,
 price numeric DEFAULT 0 NOT NULL,
 cover_image_url text,
 landing_content jsonb DEFAULT '{}'::jsonb,
 slug text,
 accent_color text,
 catalog_order integer DEFAULT 0 NOT NULL,
 allow_materials_download boolean DEFAULT true NOT NULL,
 default_access_days integer,
 require_enrollment_approval boolean DEFAULT true NOT NULL,
 hidden_from_catalog boolean DEFAULT false NOT NULL,
 generation_progress jsonb,
 system_key text,
 require_final_test_photo boolean DEFAULT false NOT NULL, PRIMARY KEY(id)
);
CREATE TABLE public.lessons (
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 course_id uuid NOT NULL,
 title text NOT NULL,
 type text DEFAULT 'text'::text NOT NULL,
 content text,
 order_index integer DEFAULT 0 NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 updated_at timestamp with time zone DEFAULT now() NOT NULL,
 test_questions_count integer DEFAULT 5,
 test_passing_score integer DEFAULT 60 NOT NULL,
 test_questions_to_show integer,
 is_locked boolean DEFAULT false NOT NULL,
 ai_avatar_name text,
 ai_avatar_image_url text,
 ai_avatar_voice_id text DEFAULT 'Nec_24000'::text,
 ai_avatar_system_prompt text,
 ai_avatar_greeting text,
 ai_avatar_subject text,
 ai_avatar_style text DEFAULT 'friendly'::text,
 ai_avatar_session_minutes integer DEFAULT 5,
 ai_avatar_model text DEFAULT 'google/gemini-3-flash-preview'::text,
 ai_avatar_stt_provider text DEFAULT 'deepgram'::text,
 ai_avatar_stt_model text DEFAULT 'nova-2'::text,
 ai_avatar_llm_provider text DEFAULT 'openai'::text,
 ai_avatar_llm_model text DEFAULT 'gpt-4o-mini'::text,
 ai_avatar_tts_provider text DEFAULT 'elevenlabs'::text,
 ai_avatar_tts_voice text DEFAULT 'EXAVITQu4vr4xnSDxMaL'::text,
 ai_avatar_language text DEFAULT 'ru'::text,
 ai_avatar_allow_interruptions boolean DEFAULT true,
 module_id uuid,
 test_max_attempts integer,
 test_show_answers boolean DEFAULT true NOT NULL,
 metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
 test_max_attempts_per_day integer, PRIMARY KEY(id)
);
CREATE TABLE public.test_questions (
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 lesson_id uuid NOT NULL,
 question text NOT NULL,
 options jsonb DEFAULT '[]'::jsonb NOT NULL,
 correct_answer integer DEFAULT 0,
 order_index integer DEFAULT 0 NOT NULL,
 explanation text,
 is_bank_question boolean DEFAULT true NOT NULL,
 image_url text, PRIMARY KEY(id)
);
CREATE TABLE public.enrollments (
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 user_id uuid NOT NULL,
 course_id uuid NOT NULL,
 progress integer DEFAULT 0 NOT NULL,
 time_spent integer DEFAULT 0 NOT NULL,
 status text DEFAULT 'active'::text NOT NULL,
 started_at timestamp with time zone DEFAULT now() NOT NULL,
 completed_at timestamp with time zone,
 access_days integer,
 expires_at timestamp with time zone,
 document_facts_revision bigint DEFAULT 0 NOT NULL,
 learning_progress_epoch bigint DEFAULT 0 NOT NULL,
 learning_progress_reset_at timestamp with time zone, PRIMARY KEY(id)
);
CREATE TABLE public.homework_submissions (
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 lesson_id uuid NOT NULL,
 student_id uuid NOT NULL,
 course_id uuid NOT NULL,
 organization_id uuid NOT NULL,
 content text,
 attachments jsonb DEFAULT '[]'::jsonb,
 status text DEFAULT 'pending'::text NOT NULL,
 score integer,
 reviewer_id uuid,
 reviewer_comment text,
 submitted_at timestamp with time zone DEFAULT now() NOT NULL,
 reviewed_at timestamp with time zone,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 learning_progress_epoch bigint DEFAULT 0 NOT NULL, PRIMARY KEY(id)
);
CREATE TABLE public.lesson_progress (
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 user_id uuid NOT NULL,
 lesson_id uuid NOT NULL,
 completed boolean DEFAULT false NOT NULL,
 time_spent integer DEFAULT 0 NOT NULL,
 completed_at timestamp with time zone,
 video_position real DEFAULT 0,
 video_duration real DEFAULT 0, PRIMARY KEY(id)
);
CREATE TABLE public.test_attempt_sessions (
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 user_id uuid NOT NULL,
 lesson_id uuid NOT NULL,
 request_id uuid NOT NULL,
 started_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 submitted_at timestamp with time zone,
 status text DEFAULT 'in_progress'::text NOT NULL,
 questions_snapshot jsonb NOT NULL,
 passing_score integer NOT NULL,
 show_answers boolean NOT NULL,
 requires_final_test_photo boolean DEFAULT false NOT NULL, PRIMARY KEY(id)
);
CREATE TABLE public.test_attempts (
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 user_id uuid NOT NULL,
 lesson_id uuid NOT NULL,
 score integer DEFAULT 0 NOT NULL,
 max_score integer DEFAULT 0 NOT NULL,
 answers jsonb DEFAULT '{}'::jsonb NOT NULL,
 completed_at timestamp with time zone DEFAULT now() NOT NULL,
 shown_question_ids jsonb DEFAULT '[]'::jsonb,
 session_id uuid,
 started_at timestamp with time zone,
 passing_score integer,
 passed boolean, PRIMARY KEY(id)
);
ALTER TABLE public.enrollments ADD UNIQUE(user_id,course_id);
ALTER TABLE public.lesson_progress ADD UNIQUE(user_id,lesson_id);
ALTER TABLE public.test_attempts ADD UNIQUE(session_id);
CREATE TABLE public.course_modules(id uuid PRIMARY KEY,course_id uuid NOT NULL,title text NOT NULL,order_index int NOT NULL DEFAULT 0,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE TABLE public.profiles(user_id uuid PRIMARY KEY,organization_id uuid,blocked_at timestamptz);
CREATE TABLE public.account_deletion_revocations(user_id uuid PRIMARY KEY);
CREATE TABLE fixture.permissions(user_id uuid,course_id uuid,homework_write boolean NOT NULL,PRIMARY KEY(user_id,course_id));
CREATE TABLE fixture.withdrawn(enrollment_id uuid PRIMARY KEY);
CREATE TABLE fixture.results(n int GENERATED ALWAYS AS IDENTITY,name text,passed bool);
CREATE FUNCTION public.account_deletion_access_allowed() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT auth.uid() IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=auth.uid())$$;
CREATE FUNCTION public.can_access_course(c uuid,p text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM fixture.permissions WHERE user_id=auth.uid() AND course_id=c AND homework_write AND p='homework.write')$$;
CREATE FUNCTION public.can_access_course_as_learner(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.profiles p JOIN public.enrollments e ON e.user_id=p.user_id WHERE p.user_id=auth.uid() AND p.blocked_at IS NULL AND e.course_id=c)$$;
CREATE FUNCTION public.uc_enrollment_is_withdrawn(e uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM fixture.withdrawn WHERE enrollment_id=e)$$;
CREATE OR REPLACE FUNCTION public.plp_privacy_erase(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $function$
 SELECT auth.role()='service_role'
   AND current_setting('sintagma.account_deletion_erase_user',true)=p_user::text
   AND EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=p_user)
$function$;

CREATE OR REPLACE FUNCTION public.lpr_guard_homework_epoch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE e public.enrollments;owner_name name;cid uuid;org uuid;
BEGIN
 SELECT pg_catalog.pg_get_userbyid(relowner)INTO owner_name FROM pg_catalog.pg_class WHERE oid=TG_RELID;
 IF TG_OP='UPDATE'THEN
  IF NEW.learning_progress_epoch IS DISTINCT FROM OLD.learning_progress_epoch
   THEN RAISE EXCEPTION 'homework_learning_generation_is_immutable' USING ERRCODE='42501';END IF;
  IF current_user<>owner_name THEN
   IF(to_jsonb(NEW)-ARRAY['status','score','reviewer_id','reviewer_comment','reviewed_at'])
    IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['status','score','reviewer_id','reviewer_comment','reviewed_at'])
    THEN RAISE EXCEPTION 'homework_identity_content_origin_is_immutable' USING ERRCODE='42501';END IF;
   IF auth.uid()IS NULL OR auth.uid()=OLD.student_id OR NOT public.can_access_course(OLD.course_id,'homework.write')
    THEN RAISE EXCEPTION 'homework_review_forbidden' USING ERRCODE='42501';END IF;
   IF NEW.status NOT IN('approved','revision','rejected')OR(NEW.score IS NOT NULL AND NEW.score NOT BETWEEN 0 AND 100)
    THEN RAISE EXCEPTION 'invalid_homework_review' USING ERRCODE='22023';END IF;
   NEW.reviewer_id:=auth.uid();NEW.reviewed_at:=clock_timestamp();
  END IF;
  RETURN NEW;
 END IF;
 -- INSERT: a queued old form cannot adopt the new generation through a server default.
 IF auth.uid()IS NULL OR NEW.student_id IS DISTINCT FROM auth.uid()OR public.account_deletion_access_allowed()IS NOT TRUE
  THEN RAISE EXCEPTION 'homework_submission_forbidden' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.student_id::text,42007));
 IF NEW.course_id=ANY(ARRAY['7630559a-6caf-42e7-97f9-1cd0e4598c39','7e5bc4e6-0629-4186-9745-a821cbe7255a']::uuid[])
  THEN PERFORM pg_advisory_xact_lock(7630559,178);END IF;
 SELECT x.* INTO e FROM public.enrollments x WHERE x.user_id=NEW.student_id AND x.course_id=NEW.course_id FOR UPDATE;
 SELECT c.organization_id,l.course_id INTO org,cid FROM public.lessons l JOIN public.courses c ON c.id=l.course_id WHERE l.id=NEW.lesson_id AND l.type='homework';
 IF e.id IS NULL OR cid IS DISTINCT FROM NEW.course_id OR org IS DISTINCT FROM NEW.organization_id
  OR NOT public.can_access_course_as_learner(NEW.course_id)
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=NEW.student_id AND organization_id=org AND blocked_at IS NULL)
  THEN RAISE EXCEPTION 'homework_submission_context' USING ERRCODE='42501';END IF;
 IF NEW.learning_progress_epoch IS DISTINCT FROM e.learning_progress_epoch THEN
  RAISE EXCEPTION 'LEARNING_PROGRESS_RESET' USING ERRCODE='P0001',DETAIL=jsonb_build_object(
   'learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at)::text;
 END IF;
 IF current_user<>owner_name THEN
  IF NEW.status<>'pending'OR NEW.score IS NOT NULL OR NEW.reviewer_id IS NOT NULL OR NEW.reviewer_comment IS NOT NULL OR NEW.reviewed_at IS NOT NULL
   THEN RAISE EXCEPTION 'only_pending_own_homework_submission_allowed' USING ERRCODE='42501';END IF;
  NEW.submitted_at:=clock_timestamp();NEW.created_at:=NEW.submitted_at;
 END IF;
 RETURN NEW;
END;$function$;

CREATE TRIGGER aaaa_lpr_homework_epoch BEFORE INSERT OR UPDATE ON public.homework_submissions FOR EACH ROW EXECUTE FUNCTION public.lpr_guard_homework_epoch();
CREATE OR REPLACE FUNCTION public.auto_complete_enrollment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.progress >= 100 AND NEW.status = 'active' AND NOT public.uc_enrollment_is_withdrawn(NEW.id) THEN
    NEW.status := 'completed';
    NEW.completed_at := now();
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trigger_auto_complete_enrollment BEFORE INSERT OR UPDATE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION public.auto_complete_enrollment();
CREATE OR REPLACE FUNCTION public.recalc_enrollment_progress()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_course_id uuid;
  v_user_id uuid;
  v_total int;
  v_done int;
  v_progress int;
BEGIN
  -- Определяем урок (для DELETE берём OLD)
  IF TG_OP = 'DELETE' THEN
    SELECT course_id INTO v_course_id FROM lessons WHERE id = OLD.lesson_id;
    v_user_id := OLD.user_id;
  ELSE
    SELECT course_id INTO v_course_id FROM lessons WHERE id = NEW.lesson_id;
    v_user_id := NEW.user_id;
  END IF;

  IF v_course_id IS NULL OR v_user_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Считаем общее количество уроков и пройденных
  SELECT COUNT(*) INTO v_total FROM lessons WHERE course_id = v_course_id;
  IF v_total = 0 THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  SELECT COUNT(*) INTO v_done
  FROM lesson_progress lp
  JOIN lessons l ON l.id = lp.lesson_id
  WHERE l.course_id = v_course_id
    AND lp.user_id = v_user_id
    AND lp.completed = true;

  v_progress := LEAST(100, GREATEST(0, (v_done * 100) / v_total));

  -- Обновляем enrollment, если он существует и прогресс изменился в большую сторону
  -- (не уменьшаем прогресс автоматически, чтобы не откатывать ручные правки)
  UPDATE enrollments
  SET progress = v_progress
  WHERE user_id = v_user_id
    AND course_id = v_course_id
    AND progress < v_progress
    AND NOT public.uc_enrollment_is_withdrawn(enrollments.id);

  RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE TRIGGER trg_recalc_enrollment_progress AFTER INSERT OR UPDATE OR DELETE ON public.lesson_progress FOR EACH ROW EXECUTE FUNCTION public.recalc_enrollment_progress();
INSERT INTO public.courses(id,organization_id,title)VALUES('2c333f8c-4eb5-4a24-8e49-67b5ffd35072','cdd87239-1b04-47c9-8cd6-7ad57af4c54b','SYNTHETIC PB4 TEST ONLY'),('00000000-0000-0000-0000-000000000099','cdd87239-1b04-47c9-8cd6-7ad57af4c54b','UNRELATED TEST COURSE');
INSERT INTO public.course_modules(id,course_id,title,order_index) SELECT ('00000000-0000-0000-1000-'||lpad(n::text,12,'0'))::uuid,'2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic module'||n,n FROM generate_series(1,5)n;
INSERT INTO public.lessons(id,course_id,title,type,order_index,test_passing_score)VALUES
('581290ca-20dd-4176-88a2-46b2f1ea3dc0','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 1','text',0,60),
('c389a9bc-96f5-42da-b03d-2e45839f2acb','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 2','text',1,60),
('b70cf0b1-c6c3-40e9-a68f-e9ffea19c7b3','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 3','homework',2,60),
('7fbd4f7b-6819-4c0a-8b1f-d1d7664b970f','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 4','text',3,60),
('7fa0dee2-0e4a-4f4e-9d58-938ea7d60046','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 5','text',4,60),
('479a9424-e675-4867-a98f-74d0b0e9826d','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 6','text',5,60),
('7568bbb5-f9d2-40ba-8d22-c268cbba2457','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 7','text',6,60),
('37c1c7d1-4b5d-4a0e-8c48-05650497bef9','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 8','text',7,60),
('3994fb55-77eb-49ec-806b-d6861d49cccf','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 9','text',8,60),
('ed881556-86c5-45aa-81c1-941d3b90e43b','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 10','text',9,60),
('17ef9a74-f4e2-4f3e-93bc-dc1df6aef09d','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 11','text',10,60),
('d250fe40-40aa-4969-b848-b53bb73d30c0','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 12','text',11,60),
('fdf016ab-9286-4d58-94ec-989dd4e68e82','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 13','homework',12,60),
('1a0beff6-1530-4a75-bfce-a5821227865a','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 14','text',13,60),
('ea9f94c8-9f51-4aad-90db-b988025a6a59','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 15','text',14,60),
('6f1ac542-8b8c-42bc-9852-a5502104f1a3','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 16','homework',15,60),
('8b4b81d2-7952-443a-b02a-3b06e16d7750','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 17','text',16,60),
('a727e07e-0508-4428-b344-fe2f17b95cbe','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 18','test',17,70),
('dff409ed-5e47-40c3-bef3-c76850edfafe','2c333f8c-4eb5-4a24-8e49-67b5ffd35072','Synthetic lesson 19','homework',18,60);
INSERT INTO public.lessons(id,course_id,title,type,order_index)VALUES('00000000-0000-0000-0000-000000000098','00000000-0000-0000-0000-000000000099','Unrelated','text',0);
INSERT INTO public.test_questions(id,lesson_id,question,options,correct_answer,order_index)SELECT ('00000000-0000-0000-2000-'||lpad(n::text,12,'0'))::uuid,'a727e07e-0508-4428-b344-fe2f17b95cbe','Synthetic question'||n,'[{"text":"A"},{"text":"B"}]',0,n FROM generate_series(1,44)n;
INSERT INTO public.profiles(user_id,organization_id)VALUES('10000000-0000-0000-0000-000000000001','cdd87239-1b04-47c9-8cd6-7ad57af4c54b'),('10000000-0000-0000-0000-000000000002','cdd87239-1b04-47c9-8cd6-7ad57af4c54b'),('10000000-0000-0000-0000-000000000003','cdd87239-1b04-47c9-8cd6-7ad57af4c54b');
INSERT INTO fixture.permissions VALUES('10000000-0000-0000-0000-000000000002','2c333f8c-4eb5-4a24-8e49-67b5ffd35072',true);
CREATE FUNCTION fixture.assert_true(n text,v boolean)RETURNS void LANGUAGE plpgsql AS $$BEGIN IF v IS NOT TRUE THEN RAISE EXCEPTION 'ASSERTION_FAILED: %',n;END IF;INSERT INTO fixture.results(name,passed)VALUES(n,true);END$$;
CREATE FUNCTION fixture.expect_error(n text,q text,pattern text)RETURNS void LANGUAGE plpgsql AS $$DECLARE seen text;BEGIN BEGIN EXECUTE q;EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS seen=MESSAGE_TEXT;END;IF seen IS NULL OR position(pattern IN seen)=0 THEN RAISE EXCEPTION 'EXPECTED_ERROR %: expected %, got %',n,pattern,seen;END IF;INSERT INTO fixture.results(name,passed)VALUES(n,true);END$$;
CREATE FUNCTION fixture.actor(u uuid,r text DEFAULT 'authenticated')RETURNS void LANGUAGE plpgsql AS $$BEGIN PERFORM set_config('request.jwt.claim.sub',u::text,false);PERFORM set_config('request.jwt.claim.role',r,false);END$$;
CREATE FUNCTION fixture.reset_learning()RETURNS void LANGUAGE plpgsql AS $$BEGIN TRUNCATE public.homework_submissions,public.lesson_progress,public.test_attempts,public.test_attempt_sessions,public.enrollments,fixture.withdrawn,public.account_deletion_revocations,public.course_learning_progress_resets,public.test_attempt_start_requests;UPDATE public.profiles SET blocked_at=NULL;UPDATE public.courses SET is_published=true WHERE id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072';PERFORM fixture.actor('10000000-0000-0000-0000-000000000002');INSERT INTO public.enrollments(id,user_id,course_id)VALUES('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','2c333f8c-4eb5-4a24-8e49-67b5ffd35072');PERFORM fixture.actor('10000000-0000-0000-0000-000000000001');END$$;

CREATE FUNCTION public.lpr_reset_error(ep bigint,t timestamptz)RETURNS void LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'LEARNING_PROGRESS_RESET';END$$;
CREATE FUNCTION public.lpr_lock_own_lesson(lid uuid,expected text,legacy boolean)RETURNS public.enrollments LANGUAGE plpgsql SECURITY DEFINER AS $$DECLARE e public.enrollments;BEGIN PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,42007));SELECT x.* INTO STRICT e FROM public.enrollments x JOIN public.lessons l ON l.course_id=x.course_id WHERE x.user_id=auth.uid() AND l.id=lid FOR UPDATE OF x;IF expected IS DISTINCT FROM e.learning_progress_epoch::text THEN PERFORM public.lpr_reset_error(e.learning_progress_epoch,e.learning_progress_reset_at);END IF;RETURN e;END$$;
CREATE FUNCTION public._assert_test_learner_access(lid uuid)RETURNS void LANGUAGE plpgsql AS $$BEGIN IF NOT EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=lid AND public.can_access_course_as_learner(l.course_id))THEN RAISE EXCEPTION 'forbidden';END IF;END$$;
CREATE FUNCTION public._test_grade_payload(sid uuid)RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('score',score,'passed',passed)FROM public.test_attempts WHERE session_id=sid$$;
CREATE TABLE public.final_test_photo_challenges(id uuid,session_id uuid,user_id uuid,lesson_id uuid,request_id uuid,completed_at timestamptz,expires_at timestamptz);
CREATE FUNCTION public._final_test_photo_object_valid(id uuid)RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE OR REPLACE FUNCTION public.lpr_submit_test_attempt(p_attempt_id uuid, p_answers jsonb, p_expected_epoch text, p_legacy boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.test_attempt_sessions%ROWTYPE;
  e public.enrollments;
  v_score integer;
  v_max integer;
  v_passed boolean;
  v_completed timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.test_attempt_sessions WHERE id = p_attempt_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Attempt not found' USING ERRCODE = '42501'; END IF;
  e:=public.lpr_lock_own_lesson(s.lesson_id,p_expected_epoch,p_legacy);
  IF e.learning_progress_reset_at IS NOT NULL AND s.started_at<e.learning_progress_reset_at
   THEN PERFORM public.lpr_reset_error(e.learning_progress_epoch,e.learning_progress_reset_at);END IF;
  PERFORM public._assert_test_learner_access(s.lesson_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(s.user_id::text || ':' || s.lesson_id::text, 0));
  SELECT * INTO STRICT s FROM public.test_attempt_sessions WHERE id = p_attempt_id FOR UPDATE;
  PERFORM public._assert_test_learner_access(s.lesson_id);
  -- A response can be lost after commit: return the original result, never regrade or recount.
  IF s.status = 'completed' THEN RETURN public._test_grade_payload(s.id)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at); END IF;
  -- Expiry limits the START window, not test duration. An attached photo remains
  -- valid during a long attempt, even if the course setting is later disabled.
  IF s.requires_final_test_photo AND NOT EXISTS (
    SELECT 1 FROM public.final_test_photo_challenges c
    WHERE c.session_id = s.id AND c.user_id = s.user_id AND c.lesson_id = s.lesson_id
      AND c.request_id = s.request_id AND c.completed_at IS NOT NULL
      AND c.completed_at <= s.started_at AND s.started_at < c.expires_at
      AND public._final_test_photo_object_valid(c.id)
  ) THEN
    RAISE EXCEPTION 'Final test photo required' USING ERRCODE = 'P0001';
  END IF;
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'answers must be an object' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_answers) a
    LEFT JOIN LATERAL (SELECT q FROM jsonb_array_elements(s.questions_snapshot) q WHERE q->>'id' = a.key) item ON true
    WHERE item.q IS NULL OR jsonb_typeof(a.value) <> 'number'
      OR a.value::text !~ '^[0-9]+$'
      OR CASE WHEN jsonb_typeof(a.value) = 'number' AND a.value::text ~ '^[0-9]+$'
        THEN (a.value::text)::numeric >= jsonb_array_length(item.q->'options') ELSE false END
  ) THEN
    RAISE EXCEPTION 'Answer is not a valid option in this attempt' USING ERRCODE = '22023';
  END IF;
  SELECT count(*)::integer, count(*) FILTER (WHERE p_answers->(q->>'id') = q->'correct_answer')::integer
    INTO v_max, v_score FROM jsonb_array_elements(s.questions_snapshot) q;
  v_passed := round(v_score * 100.0 / v_max) >= s.passing_score;
  v_completed := clock_timestamp();
  INSERT INTO public.test_attempts(user_id, lesson_id, session_id, started_at, completed_at,
    score, max_score, answers, shown_question_ids, passing_score, passed)
  VALUES (s.user_id, s.lesson_id, s.id, s.started_at, v_completed, v_score, v_max, p_answers,
    (SELECT jsonb_agg(q->'id') FROM jsonb_array_elements(s.questions_snapshot) q), s.passing_score, v_passed);
  UPDATE public.test_attempt_sessions SET status = 'completed', submitted_at = v_completed WHERE id = s.id;
  IF v_passed THEN
    INSERT INTO public.lesson_progress(user_id, lesson_id, completed, completed_at)
      VALUES (s.user_id, s.lesson_id, true, v_completed)
    ON CONFLICT (user_id, lesson_id) DO UPDATE SET completed = true,
      completed_at = coalesce(public.lesson_progress.completed_at, EXCLUDED.completed_at);
  END IF;
  RETURN public._test_grade_payload(s.id)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.account_deletion_subject_write_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE column_name text; target_id uuid; targets uuid[]; pep_targets uuid[];
BEGIN
 -- Sort locks to avoid deadlocks in two-person message rows.
 -- UPDATE may not move a revoked subject's data outside the deletion scope.
 SELECT array_agg(DISTINCT subject_id::uuid ORDER BY subject_id::uuid) INTO targets
 FROM unnest(TG_ARGV) c CROSS JOIN LATERAL (
  VALUES (to_jsonb(NEW)->>c),
         (CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD)->>c END)
 ) subjects(subject_id) WHERE subject_id IS NOT NULL;
 -- A signature may refer to a person's PEP agreement even if its party UUIDs
 -- differ. Keep that exact indirect relationship inside the same write fence.
 IF TG_TABLE_NAME='document_signatures' THEN
  SELECT array_agg(DISTINCT p.user_id) INTO pep_targets FROM public.pep_agreements p
  WHERE p.user_id IS NOT NULL AND p.id IN (
   (to_jsonb(NEW)->>'pep_agreement_id')::uuid,
   CASE WHEN TG_OP='UPDATE' THEN (to_jsonb(OLD)->>'pep_agreement_id')::uuid END);
  SELECT array_agg(DISTINCT x ORDER BY x) INTO targets
  FROM unnest(coalesce(targets,'{}'::uuid[])||coalesce(pep_targets,'{}'::uuid[])) x;
 END IF;
 FOREACH target_id IN ARRAY coalesce(targets,'{}'::uuid[]) LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(target_id::text,42007));
  IF EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=target_id) THEN
   -- Only these two real DELETE-trigger event rows may be generated during
   -- service cleanup. The same transaction erases them at the tail. The flag
   -- is transaction-local and never bypasses profile/learning/document writes.
   IF TG_OP='INSERT' AND TG_TABLE_NAME IN ('enrollment_history','role_audit_log')
    AND auth.role()='service_role'
    AND current_setting('sintagma.account_deletion_erase_user',true)=target_id::text THEN CONTINUE; END IF;
   RAISE EXCEPTION 'Account personal data writes are closed' USING ERRCODE='42501';
  END IF;
 END LOOP;
 RETURN NEW;
END;$function$;

CREATE TRIGGER account_deletion_subject_fence BEFORE INSERT OR UPDATE ON public.homework_submissions FOR EACH ROW EXECUTE FUNCTION public.account_deletion_subject_write_guard('student_id');
CREATE TRIGGER account_deletion_subject_fence BEFORE INSERT OR UPDATE ON public.lesson_progress FOR EACH ROW EXECUTE FUNCTION public.account_deletion_subject_write_guard('user_id');
CREATE TRIGGER account_deletion_subject_fence BEFORE INSERT OR UPDATE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION public.account_deletion_subject_write_guard('user_id');
CREATE FUNCTION fixture.submit_hw(lid uuid)RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$DECLARE hid uuid;BEGIN INSERT INTO public.homework_submissions(student_id,course_id,organization_id,lesson_id,content,learning_progress_epoch)SELECT auth.uid(),e.course_id,'cdd87239-1b04-47c9-8cd6-7ad57af4c54b',lid,'Synthetic observed practice evidence',e.learning_progress_epoch FROM public.enrollments e WHERE e.user_id=auth.uid()AND e.course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072'RETURNING id INTO hid;RETURN hid;END$$;
CREATE FUNCTION fixture.review_hw(hid uuid,decision text,sc int,note text)RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN UPDATE public.homework_submissions SET status=decision,score=sc,reviewer_comment=note,reviewer_id='10000000-0000-0000-0000-000000000003',reviewed_at='2000-01-01'WHERE id=hid;END$$;
CREATE FUNCTION fixture.start_test()RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$DECLARE sid uuid;BEGIN INSERT INTO public.test_attempt_sessions(user_id,lesson_id,request_id,passing_score,show_answers,questions_snapshot)SELECT auth.uid(),'a727e07e-0508-4428-b344-fe2f17b95cbe',gen_random_uuid(),70,false,jsonb_agg(jsonb_build_object('id',q.id,'question',q.question,'options',q.options,'correct_answer',q.correct_answer)ORDER BY q.order_index)FROM public.test_questions q WHERE q.lesson_id='a727e07e-0508-4428-b344-fe2f17b95cbe'RETURNING id INTO sid;RETURN sid;END$$;
CREATE FUNCTION fixture.pass_test(sid uuid,correct int DEFAULT 44)RETURNS void LANGUAGE plpgsql AS $$DECLARE ans jsonb;ep text;BEGIN SELECT jsonb_object_agg(x->>'id',CASE WHEN n<=correct THEN x->'correct_answer'ELSE CASE WHEN x->'correct_answer'='0'::jsonb THEN'1'::jsonb ELSE'0'::jsonb END END)INTO ans FROM public.test_attempt_sessions s CROSS JOIN LATERAL jsonb_array_elements(s.questions_snapshot)WITH ORDINALITY q(x,n)WHERE s.id=sid;SELECT learning_progress_epoch::text INTO ep FROM public.enrollments WHERE user_id=auth.uid()AND course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072';PERFORM public.lpr_submit_test_attempt(sid,ans,ep,false);END$$;
CREATE FUNCTION fixture.complete_practices()RETURNS void LANGUAGE plpgsql AS $$DECLARE lid uuid;hid uuid;BEGIN FOREACH lid IN ARRAY ARRAY['b70cf0b1-c6c3-40e9-a68f-e9ffea19c7b3','fdf016ab-9286-4d58-94ec-989dd4e68e82','6f1ac542-8b8c-42bc-9852-a5502104f1a3','dff409ed-5e47-40c3-bef3-c76850edfafe']::uuid[]LOOP PERFORM fixture.actor('10000000-0000-0000-0000-000000000001');hid:=fixture.submit_hw(lid);PERFORM fixture.actor('10000000-0000-0000-0000-000000000002');PERFORM fixture.review_hw(hid,'approved',0,'Observed assessment and pedagogical justification; zero is explicit, not an invented passing threshold.');PERFORM fixture.actor('10000000-0000-0000-0000-000000000001');INSERT INTO public.lesson_progress(user_id,lesson_id,completed,completed_at)VALUES(auth.uid(),lid,true,clock_timestamp())ON CONFLICT(user_id,lesson_id)DO UPDATE SET completed=true,completed_at=excluded.completed_at;END LOOP;END$$;

CREATE TABLE public.organizations(id uuid PRIMARY KEY);INSERT INTO public.organizations VALUES('cdd87239-1b04-47c9-8cd6-7ad57af4c54b');
