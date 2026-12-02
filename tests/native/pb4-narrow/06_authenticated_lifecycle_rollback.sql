\set ON_ERROR_STOP on
SELECT fixture.actor('10000000-0000-0000-0000-000000000001');SET ROLE authenticated;
SELECT current_user,auth.uid();
UPDATE public.enrollments SET progress=0,status='active',completed_at=NULL WHERE user_id=auth.uid()AND course_id='2c333f8c-4eb5-4a24-8e49-67b5ffd35072';
