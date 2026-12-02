\set ON_ERROR_STOP on
SELECT fixture.actor('10000000-0000-0000-0000-000000000001');
SET ROLE authenticated;
SELECT current_user,auth.uid();
INSERT INTO public.enrollments(user_id,course_id,access_days,started_at,expires_at)VALUES(auth.uid(),'2c333f8c-4eb5-4a24-8e49-67b5ffd35072',NULL,now()+interval'1year',NULL);
