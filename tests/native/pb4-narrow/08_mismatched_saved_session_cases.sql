\set ON_ERROR_STOP on
-- New isolated negative-evidence cases; reconstruct only synthetic parents removed by FK tests.
INSERT INTO public.organizations(id)VALUES('cdd87239-1b04-47c9-8cd6-7ad57af4c54b')ON CONFLICT DO NOTHING;
SELECT fixture.reset_learning();
SELECT fixture.pass_test(fixture.start_test());
DELETE FROM public.lesson_progress WHERE lesson_id='a727e07e-0508-4428-b344-fe2f17b95cbe';
UPDATE public.test_attempt_sessions SET user_id='10000000-0000-0000-0000-000000000003';
SELECT fixture.expect_error('43 otherwise valid saved grade with mismatched session subject is denied',$q$INSERT INTO public.lesson_progress(user_id,lesson_id,completed)VALUES(auth.uid(),'a727e07e-0508-4428-b344-fe2f17b95cbe',true)$q$,'PB4_CURRENT_SERVER_TEST_REQUIRED');
UPDATE public.test_attempt_sessions SET user_id='10000000-0000-0000-0000-000000000001';
UPDATE public.test_attempts SET passing_score=NULL;
SELECT fixture.expect_error('44 NULL attempt threshold cannot match a real saved session setting',$q$INSERT INTO public.lesson_progress(user_id,lesson_id,completed)VALUES(auth.uid(),'a727e07e-0508-4428-b344-fe2f17b95cbe',true)$q$,'PB4_CURRENT_SERVER_TEST_REQUIRED');
SELECT json_build_object('server_version',current_setting('server_version'),'passed',count(*),'failed',count(*)FILTER(WHERE NOT passed),'cases',json_agg(json_build_object('name',name,'passed',passed)ORDER BY n))FROM fixture.results;
