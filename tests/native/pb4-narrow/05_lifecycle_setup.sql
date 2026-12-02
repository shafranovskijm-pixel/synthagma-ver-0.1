\set ON_ERROR_STOP on
SET TimeZone='UTC';
SELECT fixture.reset_learning();SELECT fixture.complete_practices();
INSERT INTO public.lesson_progress(user_id,lesson_id,completed,completed_at)SELECT auth.uid(),l.id,true,clock_timestamp()FROM public.lessons l WHERE l.course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072'AND l.type NOT IN('homework','test');
SELECT fixture.pass_test(fixture.start_test());
CREATE TABLE fixture.completed_before_rollback AS SELECT to_jsonb(e)payload FROM public.enrollments e;
GRANT UPDATE ON public.enrollments TO authenticated;
CREATE POLICY fixture_own_update ON public.enrollments FOR UPDATE TO authenticated USING(user_id=auth.uid())WITH CHECK(user_id=auth.uid());
