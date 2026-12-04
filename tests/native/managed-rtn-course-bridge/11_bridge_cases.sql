\set ON_ERROR_STOP on
-- NEW isolated bridge cases only. All source text/users/original hashes below are synthetic fixtures.
SET TIME ZONE 'UTC';
SET ROLE postgres;
SELECT lab.check('bridge.preinstall_old_rows_projection_exact',lab.bridge_old_rows_exact());
SELECT lab.check('bridge.install.empty_registry',(SELECT count(*)=0 FROM managed_rtn_course_private.course_configs));
SELECT lab.check('bridge.install.empty_source_proof',(SELECT count(*)=0 FROM managed_rtn_course_private.source_evidence));
SELECT lab.check('bridge.install.empty_service',(SELECT count(*)=0 FROM managed_rtn_course_private.organization_services));
SELECT lab.check('bridge.install.private_tables_sequences_owner_only',NOT EXISTS(
 SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S'THEN'S'::"char"ELSE'r'::"char"END,c.relowner)))a
 WHERE n.nspname='managed_rtn_course_private'AND c.relkind IN('r','p','S')AND a.grantee<>c.relowner));
SELECT lab.check('bridge.install.private_functions_owner_only',NOT EXISTS(
 SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
 WHERE n.nspname='managed_rtn_course_private'AND a.grantee<>p.proowner));
SELECT lab.check('bridge.install.sandbox_cannot_read_source',NOT has_table_privilege('sandbox_exec_atxwvjxbqjgkbjlhsdch','managed_rtn_course_private.source_evidence','SELECT'));
SELECT lab.check('bridge.install.sandbox_cannot_assign',NOT has_function_privilege('sandbox_exec_atxwvjxbqjgkbjlhsdch','public.assign_managed_rtn_course(uuid,uuid[],uuid)','EXECUTE'));

INSERT INTO public.profiles(id,user_id,organization_id,full_name)VALUES
 ('71000000-0000-4000-8000-000000000301','81000000-0000-4000-8000-000000000301','cdd87239-1b04-47c9-8cd6-7ad57af4c54b','Synthetic bridge learner'),
 ('71000000-0000-4000-8000-000000000302','81000000-0000-4000-8000-000000000302','cdd87239-1b04-47c9-8cd6-7ad57af4c54b','Synthetic other preserved learner');
INSERT INTO public.user_roles(user_id,role)VALUES('81000000-0000-4000-8000-000000000301','student'),('81000000-0000-4000-8000-000000000302','student');
INSERT INTO public.courses(id,organization_id,title,is_published)VALUES
 ('3ab2db6a-d705-4ce2-bae0-3074023a6eec','cdd87239-1b04-47c9-8cd6-7ad57af4c54b','Synthetic bridge course',true),
 ('cb000000-0000-4000-8000-000000000002','cdd87239-1b04-47c9-8cd6-7ad57af4c54b','Synthetic ordinary unaffected',true);
INSERT INTO public.lessons(id,course_id,title,type,order_index)VALUES
 ('eef933f7-31f5-476e-b022-8f0e4d7b6d6b','3ab2db6a-d705-4ce2-bae0-3074023a6eec','Synthetic target test','test',2),
 ('cb100000-0000-4000-8000-000000000001','3ab2db6a-d705-4ce2-bae0-3074023a6eec','Synthetic practice remains incomplete','text',1),
 ('cb100000-0000-4000-8000-000000000002','cb000000-0000-4000-8000-000000000002','Synthetic unaffected test','test',1);
INSERT INTO public.enrollments(id,course_id,user_id,status,progress,started_at,learning_progress_epoch)VALUES
 ('cb200000-0000-4000-8000-000000000001','3ab2db6a-d705-4ce2-bae0-3074023a6eec','81000000-0000-4000-8000-000000000301','active',0,clock_timestamp()-interval'1day',1),
 ('cb200000-0000-4000-8000-000000000002','cb000000-0000-4000-8000-000000000002','81000000-0000-4000-8000-000000000301','active',0,clock_timestamp()-interval'1day',1),
 ('cb200000-0000-4000-8000-000000000003','3ab2db6a-d705-4ce2-bae0-3074023a6eec','81000000-0000-4000-8000-000000000302','active',0,clock_timestamp()-interval'1day',1);
SELECT lab.keep('bridge.ordinary_before',(SELECT to_jsonb(e)FROM public.enrollments e WHERE id='cb200000-0000-4000-8000-000000000002'));
SELECT lab.keep('bridge.old_scalar_before',(SELECT coalesce(jsonb_agg(to_jsonb(a)ORDER BY id),'[]')FROM public.test_attempts a));

INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser,last_sha256,last_status,source_generation)VALUES
 ('cb300000-0000-4000-8000-000000000001','BRIDGE-LAB','Synthetic bridge source','https://www.gosnadzor.ru/service/list/native-bridge-fixture/','https://www.gosnadzor.ru/upload/bridge-fixture.pdf','a1','industrial-pdf',repeat('a',64),'error',1);
INSERT INTO rtn_private.banks(id,source_id,code,title,domain)VALUES
 ('cb400000-0000-4000-8000-000000000001','cb300000-0000-4000-8000-000000000001','B.LAB','Synthetic parent, no real legal claims','industrial-safety');
INSERT INTO rtn_private.banks(id,source_id,code,title,domain,parent_bank_id)VALUES
 ('cb400000-0000-4000-8000-000000000002','cb300000-0000-4000-8000-000000000001','B.LAB-MODULE','Synthetic reviewed partial module','industrial-safety','cb400000-0000-4000-8000-000000000001');
INSERT INTO rtn_private.source_revisions(id,source_id,sha256,original_path,media_type,byte_size,document_url,metadata)VALUES
 ('cb500000-0000-4000-8000-000000000001','cb300000-0000-4000-8000-000000000001',repeat('a',64),'bridge-fixture/a.pdf','application/pdf',100,'https://www.gosnadzor.ru/upload/bridge-fixture.pdf','{}');
SELECT lab.keep('bridge.source_questions','[{"id":"q1","number":1,"text":"Synthetic source question one","options":[]},{"id":"q2","number":2,"text":"Synthetic source question two","options":[]},{"id":"q3","number":3,"text":"Synthetic held question three","options":[]}]');
INSERT INTO rtn_private.bank_revisions(id,bank_id,source_revision_id,questions,normalized_sha256,normalization_note,question_count)VALUES
 ('cb600000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000001','cb500000-0000-4000-8000-000000000001',lab.ctx('bridge.source_questions'),repeat('b',64),'Synthetic isolated normalization',3);
INSERT INTO rtn_private.bank_revisions(id,bank_id,source_revision_id,questions,parent_bank_revision_id,normalized_sha256,normalization_note,question_count)VALUES
 ('cb600000-0000-4000-8000-000000000002','cb400000-0000-4000-8000-000000000002','cb500000-0000-4000-8000-000000000001',lab.ctx('bridge.source_questions')-2,'cb600000-0000-4000-8000-000000000001',repeat('c',64),'Synthetic isolated partial module',2);
SELECT lab.keep('bridge.keys','[{"id":"q1","number":1,"text":"Synthetic source question one","options_origin":"authorial_training","options":[{"id":"a","text":"Synthetic A"},{"id":"b","text":"Synthetic B"}],"correct_option_ids":["a"],"evidence":[{"url":"https://www.gosnadzor.ru/service/list/lab/norm","citation":"Synthetic fixture evidence"}]},{"id":"q2","number":2,"text":"Synthetic source question two","options_origin":"authorial_training","options":[{"id":"yes","text":"Synthetic yes"},{"id":"no","text":"Synthetic no"}],"correct_option_ids":["yes","no"],"evidence":[{"url":"https://www.gosnadzor.ru/service/list/lab/norm","citation":"Synthetic fixture evidence"}]}]');
-- Build internally consistent synthetic legacy review bounds using the REAL unchanged helper.
-- Two calendar days avoid a midnight boundary during CI while remaining inside the seven-day legacy window.
SELECT lab.keep('bridge.fixture_review_before',to_jsonb(((clock_timestamp()AT TIME ZONE'Europe/Moscow')::date+2)::text));
SELECT lab.keep('bridge.fixture_normative',rtn_private.normative_bounds(jsonb_build_object('review_before',lab.ctx('bridge.fixture_review_before')#>>'{}'),lab.ctx('bridge.keys')));
INSERT INTO rtn_private.key_sets(id,bank_id,bank_revision_id,questions,materials,display_title,source_generation,review_note,reviewed_by,normative_cutoff_at,editorial_review_before,normative_limits)VALUES
 ('cb700000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000002','cb600000-0000-4000-8000-000000000002',lab.ctx('bridge.keys'),'[{"id":"lecture","title":"Synthetic review material","body":"Fixture learning material only, never actual legal guidance.","source_refs":[{"url":"https://www.gosnadzor.ru/service/list/lab/norm","citation":"Synthetic fixture source"}]}]','Synthetic module 2 of 3',1,'Synthetic reviewed fixture only','81000000-0000-4000-8000-000000000999',(lab.ctx('bridge.fixture_normative')->>'cutoff_at')::timestamptz,(lab.ctx('bridge.fixture_review_before')#>>'{}')::date,lab.ctx('bridge.fixture_normative')->'limits');
INSERT INTO rtn_private.releases(id,bank_id,key_set_id,effective_from,release_note,published_by)VALUES
 ('cb800000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000002','cb700000-0000-4000-8000-000000000001',current_date,'Synthetic isolated first release','81000000-0000-4000-8000-000000000999');
INSERT INTO rtn_private.key_sets(id,bank_id,bank_revision_id,questions,materials,display_title,source_generation,review_note,reviewed_by,normative_cutoff_at,editorial_review_before,normative_limits)
 SELECT'cb700000-0000-4000-8000-000000000002',bank_id,bank_revision_id,jsonb_set(questions,'{0,correct_option_ids}','["b"]'),materials,'Synthetic revised module 2 of 3',source_generation,'Synthetic second reviewed fixture only',reviewed_by,normative_cutoff_at,editorial_review_before,normative_limits FROM rtn_private.key_sets WHERE id='cb700000-0000-4000-8000-000000000001';
INSERT INTO rtn_private.releases(id,bank_id,key_set_id,effective_from,release_note,published_by)VALUES
 ('cb800000-0000-4000-8000-000000000002','cb400000-0000-4000-8000-000000000002','cb700000-0000-4000-8000-000000000002',current_date,'Synthetic isolated second release','81000000-0000-4000-8000-000000000999');
INSERT INTO rtn_private.pilot_grants(organization_id,bank_id)VALUES
 ('cdd87239-1b04-47c9-8cd6-7ad57af4c54b','cb400000-0000-4000-8000-000000000001'),
 ('cdd87239-1b04-47c9-8cd6-7ad57af4c54b','cb400000-0000-4000-8000-000000000002');
SELECT lab.keep('bridge.immutable_before',(SELECT to_jsonb(k)FROM rtn_private.key_sets k WHERE id='cb700000-0000-4000-8000-000000000001'));

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false);
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000301',false);
SELECT lab.check('bridge.unconfigured.actual_metadata_allows_ordinary',public.get_managed_rtn_course_unit('cb000000-0000-4000-8000-000000000002')->>'configured'='false');
SELECT lab.denied('bridge.learner_cannot_configure','SELECT public.admin_configure_managed_rtn_course(''3ab2db6a-d705-4ce2-bae0-3074023a6eec'',''eef933f7-31f5-476e-b022-8f0e4d7b6d6b'',''cb400000-0000-4000-8000-000000000001'',''B.LAB'')');
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000102',false);
SELECT lab.denied('bridge.foreign_student_denied','SELECT public.get_managed_rtn_course_unit(''3ab2db6a-d705-4ce2-bae0-3074023a6eec'')');
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000201',false);
SELECT lab.denied('bridge.foreign_staff_denied','SELECT public.get_managed_rtn_course_management(''3ab2db6a-d705-4ce2-bae0-3074023a6eec'')');
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000999',false);
SELECT lab.keep('bridge.config',public.admin_configure_managed_rtn_course('3ab2db6a-d705-4ce2-bae0-3074023a6eec','eef933f7-31f5-476e-b022-8f0e4d7b6d6b','cb400000-0000-4000-8000-000000000001','B.LAB'));
SET ROLE postgres;
SELECT lab.denied('bridge.configured_blocks_new_scalar','INSERT INTO public.test_attempt_sessions(id,user_id,lesson_id,started_at)VALUES(gen_random_uuid(),''81000000-0000-4000-8000-000000000301'',''eef933f7-31f5-476e-b022-8f0e4d7b6d6b'',clock_timestamp())','55000');
SET ROLE authenticated;
SELECT lab.denied('bridge.no_proof_no_binding','SELECT public.admin_set_managed_rtn_course_binding(''3ab2db6a-d705-4ce2-bae0-3074023a6eec'',''cb800000-0000-4000-8000-000000000001'',''Synthetic partial 2 of 3 only'')','22023');
SELECT lab.keep('bridge.proof',public.admin_record_managed_rtn_source_evidence('cb400000-0000-4000-8000-000000000001','cb500000-0000-4000-8000-000000000001',repeat('a',64),'2024-08-01','edition_on','https://www.gosnadzor.ru/service/list/native-bridge-fixture/','Synthetic source hash, date and currentness reviewed for fixture only',true));
SELECT lab.keep('bridge.binding',public.admin_set_managed_rtn_course_binding('3ab2db6a-d705-4ce2-bae0-3074023a6eec','cb800000-0000-4000-8000-000000000001','Synthetic partial 2 of 3 only'));
SELECT lab.check('bridge.manual_proof_accepted_without_http_success',lab.ctx('bridge.binding')#>>'{binding,dates,official_edition_on}'='2024-08-01'AND lab.ctx('bridge.binding')#>>'{binding,source,last_success_at}'IS NULL);
SELECT lab.keep('bridge.minimum',public.admin_set_managed_rtn_source_policy('cdd87239-1b04-47c9-8cd6-7ad57af4c54b','2026-01-01'));
SELECT lab.check('bridge.minimum_filters_new_eligibility',jsonb_array_length(public.admin_get_managed_rtn_course_setup('3ab2db6a-d705-4ce2-bae0-3074023a6eec')->'eligible_releases')=0);
SELECT public.admin_set_managed_rtn_source_policy('cdd87239-1b04-47c9-8cd6-7ad57af4c54b',NULL);
SELECT public.admin_set_managed_rtn_service('cdd87239-1b04-47c9-8cd6-7ad57af4c54b',true);
SELECT lab.denied('bridge.assignment_CAS_rejects_stale_binding','SELECT public.assign_managed_rtn_course(''3ab2db6a-d705-4ce2-bae0-3074023a6eec'',ARRAY[''cb200000-0000-4000-8000-000000000001'']::uuid[],gen_random_uuid())','40001');
SELECT lab.keep('bridge.assigned',public.assign_managed_rtn_course('3ab2db6a-d705-4ce2-bae0-3074023a6eec',ARRAY['cb200000-0000-4000-8000-000000000001','cb200000-0000-4000-8000-000000000003']::uuid[],(lab.ctx('bridge.binding')#>>'{binding,binding,id}')::uuid));
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000302',false);
SELECT lab.keep('bridge.other_attempt',public.start_rtn_attempt((public.get_managed_rtn_course_unit('3ab2db6a-d705-4ce2-bae0-3074023a6eec')#>>'{unit,assignment,id}')::uuid));
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000301',false);
SELECT lab.keep('bridge.unit',public.get_managed_rtn_course_unit('3ab2db6a-d705-4ce2-bae0-3074023a6eec'));
SELECT lab.check('bridge.unit.assignment_contract_complete',lab.ctx('bridge.unit')#>>'{unit,assignment,assignment_id}'IS NOT NULL AND lab.ctx('bridge.unit')#>>'{unit,assignment,assigned_at}'IS NOT NULL AND lab.ctx('bridge.unit')#>>'{unit,assignment,access_allowed}'='true');
SELECT lab.keep('bridge.attempt',public.start_rtn_attempt((lab.ctx('bridge.unit')#>>'{unit,assignment,id}')::uuid));
SELECT lab.check('bridge.start.assignment_id_is_authoritative',lab.ctx('bridge.attempt')->>'assignment_id'=lab.ctx('bridge.unit')#>>'{unit,assignment,id}');
SELECT lab.check('bridge.start.no_raw_answer_key',NOT(lab.ctx('bridge.attempt')->'questions'->0?'correct_option_ids'));
SELECT lab.keep('bridge.draft',public.save_rtn_attempt_draft((lab.ctx('bridge.attempt')->>'attempt_id')::uuid,'{"q1":["a"],"q2":["yes","no"]}',0));
SELECT lab.check('bridge.resume.same_snapshot_and_attempt',public.start_rtn_attempt((lab.ctx('bridge.unit')#>>'{unit,assignment,id}')::uuid)->>'attempt_id'=lab.ctx('bridge.attempt')->>'attempt_id');
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000999',false);
SELECT public.admin_set_managed_rtn_service('cdd87239-1b04-47c9-8cd6-7ad57af4c54b',false);
SELECT public.admin_set_managed_rtn_course_binding('3ab2db6a-d705-4ce2-bae0-3074023a6eec',NULL,'Synthetic explicit stop of new attempts');
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000301',false);
SELECT lab.check('bridge.active_resumes_after_service_and_head_stop',public.start_rtn_attempt((lab.ctx('bridge.unit')#>>'{unit,assignment,id}')::uuid)->>'attempt_id'=lab.ctx('bridge.attempt')->>'attempt_id');
SELECT lab.check('bridge.configured_required_persists_without_head',(public.get_managed_rtn_course_unit('3ab2db6a-d705-4ce2-bae0-3074023a6eec')->>'replacement_required')::boolean);
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000999',false);
SELECT lab.keep('bridge.binding_v2',public.admin_set_managed_rtn_course_binding('3ab2db6a-d705-4ce2-bae0-3074023a6eec','cb800000-0000-4000-8000-000000000002','Synthetic revised partial 2 of 3 only'));
SELECT public.admin_set_managed_rtn_service('cdd87239-1b04-47c9-8cd6-7ad57af4c54b',true);
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000301',false);
SELECT lab.check('bridge.active_keeps_old_release_after_head_switch',public.get_managed_rtn_course_unit('3ab2db6a-d705-4ce2-bae0-3074023a6eec')#>>'{unit,binding,release_id}'='cb800000-0000-4000-8000-000000000001');
SELECT lab.keep('bridge.submission',public.submit_rtn_attempt((lab.ctx('bridge.attempt')->>'attempt_id')::uuid,'{"q1":["a"],"q2":["yes","no"]}'));
SELECT lab.check('bridge.real_multianswer_pass',lab.ctx('bridge.submission')->>'passed'='true'AND(lab.ctx('bridge.submission')->>'score')::numeric=100);
SELECT lab.keep('bridge.history_reload',public.get_managed_rtn_course_unit('3ab2db6a-d705-4ce2-bae0-3074023a6eec'));
SELECT lab.check('bridge.reload_history_identifies_passed_current_epoch',lab.ctx('bridge.history_reload')#>>'{unit,history,0,passed}'='true'AND lab.ctx('bridge.history_reload')#>>'{unit,history,0,is_current_learning_context}'='true'AND lab.ctx('bridge.history_reload')#>>'{unit,history,0,assignment_id}'=lab.ctx('bridge.attempt')->>'assignment_id');
SET ROLE postgres;
SELECT lab.check('bridge.reading_passed_history_does_not_credit',NOT EXISTS(SELECT 1 FROM public.lesson_progress WHERE lesson_id='eef933f7-31f5-476e-b022-8f0e4d7b6d6b'AND user_id='81000000-0000-4000-8000-000000000301'AND completed));
SET ROLE authenticated;
SELECT lab.keep('bridge.credit',public.credit_managed_rtn_course_test((lab.ctx('bridge.attempt')->>'attempt_id')::uuid));
SELECT lab.check('bridge.explicit_credit_target_exact',lab.ctx('bridge.credit')->>'lesson_id'='eef933f7-31f5-476e-b022-8f0e4d7b6d6b'AND lab.ctx('bridge.credit')->>'learning_epoch'='1');
SELECT lab.check('bridge.credit_retry_idempotent',(public.credit_managed_rtn_course_test((lab.ctx('bridge.attempt')->>'attempt_id')::uuid)->>'replayed')::boolean);
SET ROLE postgres;
SELECT lab.check('bridge.other_practice_not_faked',NOT EXISTS(SELECT 1 FROM public.lesson_progress WHERE user_id='81000000-0000-4000-8000-000000000301'AND lesson_id='cb100000-0000-4000-8000-000000000001'AND completed));
SELECT lab.keep('bridge.passed_row',(SELECT to_jsonb(t)FROM rtn_private.attempts t WHERE id=(lab.ctx('bridge.attempt')->>'attempt_id')::uuid));
UPDATE public.enrollments SET learning_progress_epoch=2,learning_progress_reset_at=clock_timestamp()WHERE id='cb200000-0000-4000-8000-000000000001';
-- This fixture simulates a normal epoch reset; no production/client progress is changed.
DELETE FROM public.lesson_progress WHERE user_id='81000000-0000-4000-8000-000000000301'AND lesson_id='eef933f7-31f5-476e-b022-8f0e4d7b6d6b';
SET ROLE authenticated;
SELECT lab.denied('bridge.old_epoch_cannot_recredit',format('SELECT public.credit_managed_rtn_course_test(%L)',lab.ctx('bridge.attempt')->>'attempt_id'),'40001');
SELECT lab.check('bridge.old_epoch_history_read_only',public.get_rtn_attempt((lab.ctx('bridge.attempt')->>'attempt_id')::uuid)#>>'{managed_context,current_writable}'='false');
SELECT lab.keep('bridge.attempt_v2',public.start_rtn_attempt((lab.ctx('bridge.attempt')->>'assignment_id')::uuid));
SELECT lab.check('bridge.new_epoch_uses_new_release',lab.ctx('bridge.attempt_v2')->>'release_id'='cb800000-0000-4000-8000-000000000002'AND lab.ctx('bridge.attempt_v2')->>'attempt_id'<>lab.ctx('bridge.attempt')->>'attempt_id');
SELECT lab.keep('bridge.failed_v2',public.submit_rtn_attempt((lab.ctx('bridge.attempt_v2')->>'attempt_id')::uuid,'{"q1":["b"],"q2":["yes"]}'));
SELECT lab.check('bridge.multianswer_incomplete_is_not_passed',lab.ctx('bridge.failed_v2')->>'passed'='false');
SELECT lab.denied('bridge.failed_cannot_credit',format('SELECT public.credit_managed_rtn_course_test(%L)',lab.ctx('bridge.attempt_v2')->>'attempt_id'),'23514');
SET ROLE postgres;
SELECT lab.check('bridge.passed_row_immutable_after_epoch',(SELECT to_jsonb(t)=lab.ctx('bridge.passed_row')FROM rtn_private.attempts t WHERE id=(lab.ctx('bridge.attempt')->>'attempt_id')::uuid));
SELECT lab.check('bridge.old_scalar_results_exact',(SELECT coalesce(jsonb_agg(to_jsonb(a)ORDER BY id),'[]')=lab.ctx('bridge.old_scalar_before')FROM public.test_attempts a));
SELECT lab.check('bridge.reviewed_key_row_exact',(SELECT to_jsonb(k)=lab.ctx('bridge.immutable_before')FROM rtn_private.key_sets k WHERE id='cb700000-0000-4000-8000-000000000001'));
SELECT lab.check('bridge.other_course_enrollment_exact',(SELECT to_jsonb(e)=lab.ctx('bridge.ordinary_before')FROM public.enrollments e WHERE id='cb200000-0000-4000-8000-000000000002'));
-- The normal ordinary enrollment remains; revoke only bank pilot grants.
DELETE FROM rtn_private.pilot_grants WHERE organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'AND bank_id IN('cb400000-0000-4000-8000-000000000001','cb400000-0000-4000-8000-000000000002');
SET ROLE authenticated;
SELECT lab.check('bridge.bank_entitlement_denied_metadata',public.get_managed_rtn_course_unit('3ab2db6a-d705-4ce2-bae0-3074023a6eec')#>>'{unit,state}'='entitlement_denied');
SELECT lab.denied('bridge.bank_entitlement_denied_old_questions',format('SELECT public.get_rtn_attempt(%L)',lab.ctx('bridge.attempt')->>'attempt_id'));
SET ROLE postgres;
INSERT INTO rtn_private.pilot_grants(organization_id,bank_id)VALUES('cdd87239-1b04-47c9-8cd6-7ad57af4c54b','cb400000-0000-4000-8000-000000000001'),('cdd87239-1b04-47c9-8cd6-7ad57af4c54b','cb400000-0000-4000-8000-000000000002');
UPDATE public.courses SET is_published=false WHERE id='3ab2db6a-d705-4ce2-bae0-3074023a6eec';
SET ROLE authenticated;
SELECT lab.check('bridge.unpublished_explicit_state',public.get_managed_rtn_course_unit('3ab2db6a-d705-4ce2-bae0-3074023a6eec')#>>'{unit,state}'='course_unpublished');
SELECT lab.denied('bridge.unpublished_blocks_start',format('SELECT public.start_rtn_attempt(%L)',lab.ctx('bridge.attempt')->>'assignment_id'));
SET ROLE postgres;
UPDATE public.courses SET is_published=true WHERE id='3ab2db6a-d705-4ce2-bae0-3074023a6eec';
INSERT INTO public.lesson_progress(user_id,lesson_id,completed)VALUES('81000000-0000-4000-8000-000000000301','eef933f7-31f5-476e-b022-8f0e4d7b6d6b',false);
SELECT lab.denied('bridge.failed_current_epoch_prevents_manual_completion','UPDATE public.lesson_progress SET completed=true WHERE user_id=''81000000-0000-4000-8000-000000000301''AND lesson_id=''eef933f7-31f5-476e-b022-8f0e4d7b6d6b''','23514');
-- Attempted movement of an existing managed LP to a foreign-org lesson must hit the OLD identity fence.
INSERT INTO public.lessons(id,course_id,title,type,order_index)SELECT'cb100000-0000-4000-8000-000000000099',id,'Synthetic other organization lesson','text',1 FROM public.courses WHERE organization_id='11111111-1111-4111-8111-111111111111'LIMIT 1;
SELECT lab.denied('bridge.LP_OLD_identity_checked_across_org','UPDATE public.lesson_progress SET lesson_id=''cb100000-0000-4000-8000-000000000099''WHERE user_id=''81000000-0000-4000-8000-000000000301''AND lesson_id=''eef933f7-31f5-476e-b022-8f0e4d7b6d6b''');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000999',false);
SELECT lab.keep('bridge.withdrawn',public.admin_record_managed_rtn_source_evidence('cb400000-0000-4000-8000-000000000001','cb500000-0000-4000-8000-000000000001',repeat('a',64),'2024-08-01','edition_on','https://www.gosnadzor.ru/service/list/native-bridge-fixture/','Synthetic withdrawal after source review; old history must remain immutable',false));
SELECT lab.denied('bridge.latest_withdrawal_blocks_new_binding','SELECT public.admin_set_managed_rtn_course_binding(''3ab2db6a-d705-4ce2-bae0-3074023a6eec'',''cb800000-0000-4000-8000-000000000001'',''Synthetic stopped by source withdrawal'')','22023');
SELECT set_config('request.jwt.claim.sub','81000000-0000-4000-8000-000000000301',false);
SELECT lab.check('bridge.withdrawal_does_not_rewrite_historical_date',public.get_managed_rtn_course_unit('3ab2db6a-d705-4ce2-bae0-3074023a6eec')#>>'{unit,dates,official_edition_on}'='2024-08-01');
SET ROLE postgres;
SELECT lab.check('bridge.history_still_exact_after_access_changes',(SELECT to_jsonb(t)=lab.ctx('bridge.passed_row')FROM rtn_private.attempts t WHERE id=(lab.ctx('bridge.attempt')->>'attempt_id')::uuid));
SELECT lab.keep('bridge.other_attempt_row',(SELECT to_jsonb(t)FROM rtn_private.attempts t WHERE id=(lab.ctx('bridge.other_attempt')->>'attempt_id')::uuid));
SELECT lab.keep('bridge.other_link_row',(SELECT to_jsonb(l)FROM managed_rtn_course_private.assignment_links l WHERE student_user_id='81000000-0000-4000-8000-000000000302'));
SELECT lab.keep('bridge.nonpersonal_before_erasure',jsonb_build_object(
 'configs',(SELECT jsonb_agg(to_jsonb(x)ORDER BY course_id)FROM managed_rtn_course_private.course_configs x),
 'bindings',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM managed_rtn_course_private.binding_revisions x),
 'heads',(SELECT jsonb_agg(to_jsonb(x)ORDER BY course_id)FROM managed_rtn_course_private.course_heads x),
 'evidence',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM managed_rtn_course_private.source_evidence x)));
SELECT lab.denied('bridge.link_delete_without_erasure_context_denied','DELETE FROM managed_rtn_course_private.assignment_links WHERE student_user_id=''81000000-0000-4000-8000-000000000301''');
INSERT INTO public.account_deletion_revocations(user_id)VALUES('81000000-0000-4000-8000-000000000301')ON CONFLICT DO NOTHING;
INSERT INTO public.account_deletion_jobs(id,user_id,receipt_hash,state,consent_version,files,snapshot)VALUES
 ('cba00000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000301',repeat('f',64),'cleanup_pending','full-personal-data-v1','[]',public.account_deletion_snapshot('81000000-0000-4000-8000-000000000301'));
SET ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',false);
SELECT set_config('request.jwt.claim.sub','',false);
SELECT lab.keep('bridge.erasure_result',public.account_deletion_erase_data('cba00000-0000-4000-8000-000000000001',repeat('f',64)));
RESET ROLE;
SELECT lab.check('bridge.real_erasure_RPC_succeeded',lab.ctx('bridge.erasure_result')->>'erased'='true');
SELECT lab.check('bridge.real_erasure_removed_new_links',NOT EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links WHERE student_user_id='81000000-0000-4000-8000-000000000301'));
SELECT lab.check('bridge.real_erasure_removed_subject_attempts',NOT EXISTS(SELECT 1 FROM rtn_private.attempts WHERE student_user_id='81000000-0000-4000-8000-000000000301'));
SELECT lab.check('bridge.other_learner_attempt_exact_after_erasure',(SELECT to_jsonb(t)=lab.ctx('bridge.other_attempt_row')FROM rtn_private.attempts t WHERE id=(lab.ctx('bridge.other_attempt')->>'attempt_id')::uuid));
SELECT lab.check('bridge.other_learner_link_exact_after_erasure',(SELECT to_jsonb(l)=lab.ctx('bridge.other_link_row')FROM managed_rtn_course_private.assignment_links l WHERE student_user_id='81000000-0000-4000-8000-000000000302'));
SELECT lab.check('bridge.nonpersonal_pins_exact_after_erasure',jsonb_build_object(
 'configs',(SELECT jsonb_agg(to_jsonb(x)ORDER BY course_id)FROM managed_rtn_course_private.course_configs x),
 'bindings',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM managed_rtn_course_private.binding_revisions x),
 'heads',(SELECT jsonb_agg(to_jsonb(x)ORDER BY course_id)FROM managed_rtn_course_private.course_heads x),
 'evidence',(SELECT jsonb_agg(to_jsonb(x)ORDER BY id)FROM managed_rtn_course_private.source_evidence x))=lab.ctx('bridge.nonpersonal_before_erasure'));
SELECT lab.check('bridge.erasure_context_closed',NOT EXISTS(SELECT 1 FROM rtn_private.erasure_contexts WHERE subject_user_id='81000000-0000-4000-8000-000000000301'));
SELECT lab.check('bridge.preinstall_old_rows_exact_after_full_flow',lab.bridge_old_rows_exact());
SELECT count(*)AS new_bridge_checks FROM lab.results WHERE name LIKE'bridge.%';
