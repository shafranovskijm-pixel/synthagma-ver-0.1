-- NEW disposable B93 CHECK-only cases. No official questions, options or keys.
\set ON_ERROR_STOP on
SET ROLE postgres;
SET TIME ZONE 'UTC';
DO $guard$ BEGIN
 IF current_database()<>'managed_bridge_ci' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
  OR (SELECT count(*) FROM rtn_private.sources)<>1 OR (SELECT count(*) FROM rtn_private.banks)<>1
  OR (SELECT count(*) FROM rtn_private.check_runs)<>0
  OR NOT EXISTS(SELECT 1 FROM rtn_private.sources WHERE code='rtn-industrial-b1-1-public' AND trusted_anchor_rule='b1-1' AND last_success_at IS NULL)
  OR NOT EXISTS(SELECT 1 FROM rtn_private.banks WHERE code='B.1.1' AND parent_bank_id IS NULL)
 THEN RAISE EXCEPTION 'B93_FRESH_REAL_BASELINE_ONLY';END IF;
END;$guard$;
SELECT jsonb_build_object('phase','pristine','constraint',(SELECT pg_get_constraintdef(oid,true) FROM pg_constraint WHERE conrelid='rtn_private.sources'::regclass AND conname='sources_trusted_anchor_rule_check'),
 'old_rows_md5',md5(jsonb_build_object('sources',(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM rtn_private.sources s),'banks',(SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM rtn_private.banks b),'queue',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id),'[]') FROM rtn_private.check_runs r))::text),
 'functions_md5',(SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY p.oid)::text) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN('public','rtn_private','auth')));
BEGIN;
CREATE FUNCTION lab.b93_data_digests() RETURNS jsonb LANGUAGE plpgsql STABLE AS $digests$
DECLARE r record;rows_json jsonb;result jsonb:='{}';BEGIN
 FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private' AND c.relkind='r' ORDER BY c.relname LOOP
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM rtn_private.%I t',r.relname) INTO rows_json;
  result:=result||jsonb_build_object(r.relname,jsonb_build_object('count',jsonb_array_length(rows_json),'md5',md5(rows_json::text)));
 END LOOP;
 FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private' AND c.relkind='S' ORDER BY c.relname LOOP
  EXECUTE format('SELECT jsonb_build_object(''last_value'',last_value,''log_cnt'',log_cnt,''is_called'',is_called) FROM rtn_private.%I',r.relname) INTO rows_json;
  result:=result||jsonb_build_object('sequence:'||r.relname,rows_json);
 END LOOP;RETURN result;END;$digests$;
CREATE FUNCTION lab.b93_snapshot() RETURNS jsonb LANGUAGE sql STABLE AS $snapshot$
 SELECT jsonb_build_object(
 'all_rtn_owned_data_digests',lab.b93_data_digests(),
 'sources',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id),'[]') FROM rtn_private.sources s),
 'banks',(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.id),'[]') FROM rtn_private.banks b),
 'queue',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id),'[]') FROM rtn_private.check_runs r),
 'retry',(SELECT coalesce(jsonb_agg(jsonb_build_object('source',s.id,'retry_after',rtn_private.source_retry_after(s.id)) ORDER BY s.id),'[]') FROM rtn_private.sources s),
 'roles',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.user_id,r.role),'[]') FROM public.user_roles r),
 'namespaces',(SELECT jsonb_agg(to_jsonb(n) ORDER BY n.oid) FROM pg_namespace n WHERE n.nspname IN('public','rtn_private','auth')),
 'relations',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private'),
 'attributes',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attrelid,a.attnum) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private' AND a.attnum>0 AND NOT a.attisdropped),
 'defaults',(SELECT jsonb_agg(to_jsonb(d) ORDER BY d.adrelid,d.adnum) FROM pg_attrdef d JOIN pg_class c ON c.oid=d.adrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private'),
 'constraints_except_target',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='rtn_private' AND NOT(c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check')),
 'indexes',(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.indexrelid) FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private'),
 'triggers',(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private'),
 'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.oid),'[]') FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private'),
 'functions',(SELECT jsonb_agg(jsonb_build_object('catalog',to_jsonb(p),'definition',pg_get_functiondef(p.oid)) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN('public','rtn_private','auth') AND p.prokind='f'),
 'default_acls',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.oid),'[]') FROM pg_default_acl d));
$snapshot$;
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser,last_checked_at,last_success_at,last_full_check_at,last_sha256,last_status,source_generation,created_at) VALUES
 ('b9300000-0000-4000-8000-000000000001','rtn-industrial-a1-public','SYNTHETIC retained A1','https://www.gosnadzor.ru/service/list/b93-fixture/','https://www.gosnadzor.ru/upload/b93-fixture-a1.pdf','a1','industrial-pdf','2026-12-04T00:01Z',NULL,NULL,repeat('1',64),'error',3,'2026-12-01T00:00Z'),
 ('b9300000-0000-4000-8000-000000000002','rtn-energy-supervision-public','SYNTHETIC retained Energy','https://www.gosnadzor.ru/energy/b93-fixture/','https://www.gosnadzor.ru/upload/b93-fixture-energy.xlsx','energy-xlsx','energy-xlsx','2026-12-04T00:02Z',NULL,NULL,repeat('2',64),'error',4,'2026-12-01T00:00Z');
INSERT INTO rtn_private.banks(id,source_id,code,title,domain) SELECT
 ('b9300000-0000-4000-8000-00000000001'||n)::uuid,('b9300000-0000-4000-8000-00000000000'||n)::uuid,
 code,'SYNTHETIC retained bank','industrial-safety' FROM(VALUES('1','A.1'),('2','ENERGY-V'))t(n,code);
INSERT INTO rtn_private.check_runs(id,source_id,kind,status,queued_at,started_at,completed_at,http_status,error,attempt_count,result_metadata) SELECT
 ('b9300000-0000-4000-8000-00000000002'||n)::uuid,id,
 'daily','error',last_checked_at-interval'2 minutes',last_checked_at-interval'1 minute',last_checked_at,403,'OFFICIAL_HTTP_403',1,jsonb_build_object('synthetic_fixture',true,'sentinel',n)
 FROM(SELECT s.*,row_number()OVER(ORDER BY code)::text n FROM rtn_private.sources s)t;
INSERT INTO rtn_private.check_runs(id,source_id,kind,status,queued_at,started_at,lease_token,lease_expires_at,attempt_count) VALUES
 ('b9300000-0000-4000-8000-000000000031','b9300000-0000-4000-8000-000000000001','weekly','queued','2026-12-04T00:10Z',NULL,NULL,NULL,0),
 ('b9300000-0000-4000-8000-000000000032','b9300000-0000-4000-8000-000000000002','daily','running','2026-12-04T00:10Z','2026-12-04T00:11Z','b9300000-0000-4000-8000-000000000099','2099-12-04T00:21Z',1);
SELECT lab.check('b93.fixture.old3_sources_banks',(SELECT count(*)=3 FROM rtn_private.sources) AND (SELECT count(*)=3 FROM rtn_private.banks));
SELECT lab.check('b93.fixture.old_queue_backoff',(SELECT count(*)=5 FROM rtn_private.check_runs) AND (SELECT count(*)=2 FROM rtn_private.check_runs WHERE status IN('queued','running')) AND
 NOT EXISTS(SELECT 1 FROM rtn_private.sources s WHERE rtn_private.source_retry_after(s.id) IS DISTINCT FROM s.last_checked_at+interval'24 hours'));
SELECT lab.keep('b93.snapshot',lab.b93_snapshot());
SELECT lab.keep('b93.constraint',(SELECT to_jsonb(c)||jsonb_build_object('definition',pg_get_constraintdef(c.oid,true)) FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check'));
SELECT jsonb_build_object('phase','baseline','snapshot',lab.b93_snapshot(),'constraint',lab.ctx('b93.constraint'));

/*__NEGATIVE_CASES__*/

SELECT lab.check('b93.negative.all_old_state_exact',lab.b93_snapshot()=lab.ctx('b93.snapshot') AND (SELECT to_jsonb(c)||jsonb_build_object('definition',pg_get_constraintdef(c.oid,true)) FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check')=lab.ctx('b93.constraint'));
/*__B93_EXACT_CHECK_MIGRATION__*/
SELECT lab.check('b93.install.only_check_changed',lab.b93_snapshot()=lab.ctx('b93.snapshot') AND (SELECT pg_get_constraintdef(c.oid,true)='CHECK (trusted_anchor_rule = ANY (ARRAY[''a1''::text, ''energy-xlsx''::text, ''b1-1''::text, ''b9-3''::text]))' AND c.convalidated FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check'));
SELECT jsonb_build_object('phase','after_exact_check','snapshot',lab.b93_snapshot(),'target',(SELECT jsonb_build_object('definition',pg_get_constraintdef(oid,true),'validated',convalidated) FROM pg_constraint WHERE conrelid='rtn_private.sources'::regclass AND conname='sources_trusted_anchor_rule_check'));
SAVEPOINT b93_rule_positives;
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser) SELECT
 ('b9300000-0000-4000-8000-00000000004'||n)::uuid,'synthetic-positive-'||n,'SYNTHETIC rule probe','https://www.gosnadzor.ru/service/list/b93-fixture/','https://www.gosnadzor.ru/upload/b93-fixture-probe.pdf',rule,parser
 FROM(VALUES('1','a1','industrial-pdf'),('2','energy-xlsx','energy-xlsx'),('3','b1-1','industrial-pdf'),('4','b9-3','industrial-pdf'))t(n,rule,parser);
INSERT INTO rtn_private.banks(id,source_id,code,title,domain) VALUES('b9300000-0000-4000-8000-000000000054','b9300000-0000-4000-8000-000000000044','B.9.3','SYNTHETIC B93 bank probe','industrial-safety');
-- Capture the actual pre-rollback conditions in psql variables, not transactional rows.
SELECT (SELECT count(*)=4 FROM rtn_private.sources WHERE code LIKE 'synthetic-positive-%') AS b93_positive_all4_rules,
 (SELECT count(*)=1 FROM rtn_private.banks WHERE code='B.9.3') AS b93_positive_new_bank
\gset
SELECT jsonb_build_object('phase','positive_results_before_rollback','all4_rules',:'b93_positive_all4_rules'::boolean,'new_bank',:'b93_positive_new_bank'::boolean);
ROLLBACK TO SAVEPOINT b93_rule_positives;
RELEASE SAVEPOINT b93_rule_positives;
SELECT lab.check('b93.positive.all4_rules',:'b93_positive_all4_rules'::boolean);
SELECT lab.check('b93.positive.new_bank',:'b93_positive_new_bank'::boolean);
\unset b93_positive_all4_rules
\unset b93_positive_new_bank
SELECT lab.check('b93.positive.rollback_exact',lab.b93_snapshot()=lab.ctx('b93.snapshot'));
/*__POSTINSTALL_NEGATIVES__*/
SELECT lab.check('b93.final.old_rows_queue_backoff_functions_acl_exact',lab.b93_snapshot()=lab.ctx('b93.snapshot'));
SELECT jsonb_build_object('phase','final','snapshot',lab.b93_snapshot(),'cases',(SELECT jsonb_agg(name ORDER BY name) FROM lab.results WHERE name LIKE 'b93.%'));
ROLLBACK;
SELECT jsonb_build_object('phase','after_outer_rollback','sources_original_only',(SELECT count(*)=1 FROM rtn_private.sources),'banks_original_only',(SELECT count(*)=1 FROM rtn_private.banks),'queue_empty',(SELECT count(*)=0 FROM rtn_private.check_runs),
 'constraint',(SELECT pg_get_constraintdef(oid,true) FROM pg_constraint WHERE conrelid='rtn_private.sources'::regclass AND conname='sources_trusted_anchor_rule_check'),
 'fixture_helper_absent',to_regprocedure('lab.b93_snapshot()') IS NULL AND to_regprocedure('lab.b93_data_digests()') IS NULL,
 'old_rows_md5',md5(jsonb_build_object('sources',(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM rtn_private.sources s),'banks',(SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM rtn_private.banks b),'queue',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id),'[]') FROM rtn_private.check_runs r))::text),
 'functions_md5',(SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY p.oid)::text) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN('public','rtn_private','auth')));
