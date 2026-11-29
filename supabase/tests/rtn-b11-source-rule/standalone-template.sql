\set ON_ERROR_STOP on
SELECT jsonb_build_object('phase','initial','server_version_num',current_setting('server_version_num'),'database',current_database(),'schema_absent',to_regnamespace('rtn_private')IS NULL);
BEGIN;
CREATE SCHEMA rtn_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA rtn_private FROM PUBLIC;
GRANT ALL ON SCHEMA rtn_private TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.official_url(p_url text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT p_url IS NOT NULL AND p_url ~ '^https://(www\.)?gosnadzor\.ru/(service/list/|energy/|upload/)[^[:space:]#]*$'
$function$
;
REVOKE ALL ON FUNCTION rtn_private.official_url(text)FROM PUBLIC;
CREATE TABLE rtn_private."sources"(
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "code" text NOT NULL,
 "title" text NOT NULL,
 "page_url" text NOT NULL,
 "document_url" text NOT NULL,
 "trusted_anchor_rule" text NOT NULL,
 "parser" text NOT NULL,
 "sheet" text,
 "last_checked_at" timestamp with time zone,
 "last_success_at" timestamp with time zone,
 "last_full_check_at" timestamp with time zone,
 "last_sha256" text,
 "last_status" text,
 "source_generation" integer DEFAULT 0 NOT NULL,
 "last_resolved_page_url" text,
 "last_document_url" text,
 "active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 CONSTRAINT "sources_code_key" UNIQUE (code),
 CONSTRAINT "sources_document_url_check" CHECK (rtn_private.official_url(document_url)),
 CONSTRAINT "sources_last_document_url_check" CHECK (last_document_url IS NULL OR rtn_private.official_url(last_document_url)),
 CONSTRAINT "sources_last_resolved_page_url_check" CHECK (last_resolved_page_url IS NULL OR rtn_private.official_url(last_resolved_page_url)),
 CONSTRAINT "sources_last_sha256_check" CHECK (last_sha256 ~ '^[0-9a-f]{64}$'::text),
 CONSTRAINT "sources_page_url_check" CHECK (rtn_private.official_url(page_url)),
 CONSTRAINT "sources_parser_check" CHECK (parser = ANY (ARRAY['industrial-pdf'::text, 'energy-xlsx'::text])),
 CONSTRAINT "sources_pkey" PRIMARY KEY (id),
 CONSTRAINT "sources_source_generation_check" CHECK (source_generation >= 0),
 CONSTRAINT "sources_trusted_anchor_rule_check" CHECK (trusted_anchor_rule = ANY (ARRAY['a1'::text, 'energy-xlsx'::text]))
);
ALTER TABLE rtn_private."sources" ENABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE rtn_private."sources" TO postgres;
CREATE TABLE rtn_private."banks"(
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "source_id" uuid NOT NULL,
 "code" text NOT NULL,
 "title" text NOT NULL,
 "domain" text NOT NULL,
 "parent_bank_id" uuid,
 CONSTRAINT "banks_code_key" UNIQUE (code),
 CONSTRAINT "banks_parent_bank_id_fkey" FOREIGN KEY (parent_bank_id) REFERENCES rtn_private.banks(id),
 CONSTRAINT "banks_pkey" PRIMARY KEY (id),
 CONSTRAINT "banks_source_id_fkey" FOREIGN KEY (source_id) REFERENCES rtn_private.sources(id),
 CONSTRAINT "banks_source_id_id_key" UNIQUE (source_id, id)
);
ALTER TABLE rtn_private."banks" ENABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE rtn_private."banks" TO postgres;

CREATE TEMP TABLE b11_case_results(name text PRIMARY KEY,passed boolean NOT NULL,detail jsonb NOT NULL)ON COMMIT DROP;
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser,source_generation,last_sha256,last_status,created_at)VALUES
 ('b1100000-0000-4000-8000-000000000001','rtn-industrial-a1-public','SYNTHETIC retained A1','https://www.gosnadzor.ru/service/list/native-fixture/','https://www.gosnadzor.ru/upload/native-a1.pdf','a1','industrial-pdf',1,repeat('1',64),'synthetic_fixture','2026-11-30T00:00:00Z'),
 ('b1100000-0000-4000-8000-000000000002','rtn-energy-supervision-public','SYNTHETIC retained ENERGY','https://www.gosnadzor.ru/energy/native-fixture/','https://www.gosnadzor.ru/upload/native-energy.xlsx','energy-xlsx','energy-xlsx',1,repeat('2',64),'synthetic_fixture','2026-11-30T00:00:00Z');
INSERT INTO rtn_private.banks(id,source_id,code,title,domain)VALUES
 ('b1100000-0000-4000-8000-000000000011','b1100000-0000-4000-8000-000000000001','A.1','SYNTHETIC A1','industrial-safety'),
 ('b1100000-0000-4000-8000-000000000012','b1100000-0000-4000-8000-000000000002','ENERGY-V','SYNTHETIC ENERGY','energy_supervision_knowledge_check');
SELECT jsonb_build_object('phase','baseline','snapshot',jsonb_build_object(
 'sources',(SELECT jsonb_agg(to_jsonb(s)ORDER BY s.id)FROM rtn_private.sources s),
 'banks',(SELECT jsonb_agg(to_jsonb(b)ORDER BY b.id)FROM rtn_private.banks b),
 'tables',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'columns',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.attrelid,c.attnum)FROM pg_attribute c WHERE c.attrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND c.attnum>0 AND NOT c.attisdropped),
 'defaults',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.adrelid,c.adnum)FROM pg_attrdef c WHERE c.adrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'other_constraints',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND c.conname<>'sources_trusted_anchor_rule_check'),
 'indexes',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.indexrelid)FROM pg_index c WHERE c.indrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'triggers',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_trigger c WHERE c.tgrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'policies',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_policy c WHERE c.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'helper_catalog',(SELECT to_jsonb(p)FROM pg_proc p WHERE p.oid='rtn_private.official_url(text)'::regprocedure)),'constraint',(SELECT jsonb_build_object('oid',c.oid,'name',c.conname,'validated',c.convalidated,'definition',pg_get_constraintdef(c.oid,true))FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check'));
DO $unknown$DECLARE v_constraint text;BEGIN BEGIN
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)VALUES('b1100000-0000-4000-8000-000000000021','unknown_before','SYNTHETIC NEW CHECK CASE','https://www.gosnadzor.ru/service/list/native-fixture/','https://www.gosnadzor.ru/upload/native-b11-probe.pdf','unknown-rule','industrial-pdf');
RAISE EXCEPTION 'EXPECTED_UNKNOWN_RULE_DENIAL';
EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS v_constraint=CONSTRAINT_NAME;IF v_constraint<>'sources_trusted_anchor_rule_check'THEN RAISE;END IF;INSERT INTO b11_case_results VALUES('unknown_before',true,jsonb_build_object('SQLSTATE',SQLSTATE,'constraint',v_constraint));END;END;$unknown$;
DO $unknown$DECLARE v_constraint text;BEGIN BEGIN
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)VALUES('b1100000-0000-4000-8000-000000000020','B11_before_denied','SYNTHETIC NEW CHECK CASE','https://www.gosnadzor.ru/service/list/native-fixture/','https://www.gosnadzor.ru/upload/native-b11-probe.pdf','b1-1','industrial-pdf');
RAISE EXCEPTION 'EXPECTED_UNKNOWN_RULE_DENIAL';
EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS v_constraint=CONSTRAINT_NAME;IF v_constraint<>'sources_trusted_anchor_rule_check'THEN RAISE;END IF;INSERT INTO b11_case_results VALUES('B11_before_denied',true,jsonb_build_object('SQLSTATE',SQLSTATE,'constraint',v_constraint));END;END;$unknown$;
DO $negative$BEGIN BEGIN
ALTER TABLE rtn_private.sources DROP CONSTRAINT sources_trusted_anchor_rule_check;
ALTER TABLE rtn_private.sources ADD CONSTRAINT sources_trusted_anchor_rule_check CHECK(trusted_anchor_rule IN('a1','energy-xlsx','unexpected'));
EXECUTE $exact_candidate$/*__B11_EXACT_CHECK_ONLY_CANDIDATE__*/$exact_candidate$;
RAISE EXCEPTION 'EXPECTED_PRODUCT_DENIAL_MISSING';
EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'RTN_B11_CHECK_PREIMAGE_CHANGED'THEN RAISE;END IF;INSERT INTO b11_case_results VALUES('wrong_preimage',true,jsonb_build_object('SQLSTATE',SQLSTATE,'message',SQLERRM));END;END;$negative$;
DO $negative$BEGIN BEGIN
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)VALUES('b1100000-0000-4000-8000-000000000022','rtn-industrial-b1-1-public','SYNTHETIC NEW CHECK CASE','https://www.gosnadzor.ru/service/list/native-fixture/','https://www.gosnadzor.ru/upload/native-b11-probe.pdf','a1','industrial-pdf');
EXECUTE $exact_candidate$/*__B11_EXACT_CHECK_ONLY_CANDIDATE__*/$exact_candidate$;
RAISE EXCEPTION 'EXPECTED_PRODUCT_DENIAL_MISSING';
EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'RTN_B11_SOURCE_ALREADY_PRESENT'THEN RAISE;END IF;INSERT INTO b11_case_results VALUES('existing_B11_absence_guard',true,jsonb_build_object('SQLSTATE',SQLSTATE,'message',SQLERRM));END;END;$negative$;
SELECT jsonb_build_object('phase','after_negative_rollbacks','snapshot',jsonb_build_object(
 'sources',(SELECT jsonb_agg(to_jsonb(s)ORDER BY s.id)FROM rtn_private.sources s),
 'banks',(SELECT jsonb_agg(to_jsonb(b)ORDER BY b.id)FROM rtn_private.banks b),
 'tables',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'columns',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.attrelid,c.attnum)FROM pg_attribute c WHERE c.attrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND c.attnum>0 AND NOT c.attisdropped),
 'defaults',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.adrelid,c.adnum)FROM pg_attrdef c WHERE c.adrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'other_constraints',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND c.conname<>'sources_trusted_anchor_rule_check'),
 'indexes',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.indexrelid)FROM pg_index c WHERE c.indrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'triggers',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_trigger c WHERE c.tgrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'policies',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_policy c WHERE c.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'helper_catalog',(SELECT to_jsonb(p)FROM pg_proc p WHERE p.oid='rtn_private.official_url(text)'::regprocedure)),'constraint',(SELECT jsonb_build_object('oid',c.oid,'name',c.conname,'validated',c.convalidated,'definition',pg_get_constraintdef(c.oid,true))FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check'));
/*__B11_EXACT_CHECK_ONLY_CANDIDATE__*/SELECT jsonb_build_object('phase','after_exact_product','snapshot',jsonb_build_object(
 'sources',(SELECT jsonb_agg(to_jsonb(s)ORDER BY s.id)FROM rtn_private.sources s),
 'banks',(SELECT jsonb_agg(to_jsonb(b)ORDER BY b.id)FROM rtn_private.banks b),
 'tables',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'columns',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.attrelid,c.attnum)FROM pg_attribute c WHERE c.attrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND c.attnum>0 AND NOT c.attisdropped),
 'defaults',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.adrelid,c.adnum)FROM pg_attrdef c WHERE c.adrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'other_constraints',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND c.conname<>'sources_trusted_anchor_rule_check'),
 'indexes',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.indexrelid)FROM pg_index c WHERE c.indrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'triggers',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_trigger c WHERE c.tgrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'policies',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_policy c WHERE c.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'helper_catalog',(SELECT to_jsonb(p)FROM pg_proc p WHERE p.oid='rtn_private.official_url(text)'::regprocedure)),'constraint',(SELECT jsonb_build_object('oid',c.oid,'name',c.conname,'validated',c.convalidated,'definition',pg_get_constraintdef(c.oid,true))FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check'));
SAVEPOINT positive_rules;
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)VALUES('b1100000-0000-4000-8000-000000000031','positive_a1','SYNTHETIC NEW CHECK CASE','https://www.gosnadzor.ru/service/list/native-fixture/','https://www.gosnadzor.ru/upload/native-b11-probe.pdf','a1','industrial-pdf');
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)VALUES('b1100000-0000-4000-8000-000000000032','positive_energy','SYNTHETIC NEW CHECK CASE','https://www.gosnadzor.ru/service/list/native-fixture/','https://www.gosnadzor.ru/upload/native-b11-probe.pdf','energy-xlsx','energy-xlsx');
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)VALUES('b1100000-0000-4000-8000-000000000033','positive_b11','SYNTHETIC NEW CHECK CASE','https://www.gosnadzor.ru/service/list/native-fixture/','https://www.gosnadzor.ru/upload/native-b11-probe.pdf','b1-1','industrial-pdf');
INSERT INTO rtn_private.banks(id,source_id,code,title,domain)VALUES('b1100000-0000-4000-8000-000000000034','b1100000-0000-4000-8000-000000000033','B.1.1','SYNTHETIC B11 ONLY','industrial-safety');
SELECT jsonb_build_object('phase','positive_rules','A1_ENERGY_B11_accepted',(SELECT count(*)=3 FROM rtn_private.sources WHERE code IN('positive_a1','positive_energy','positive_b11')),'B11_bank_accepted',(SELECT count(*)=1 FROM rtn_private.banks WHERE code='B.1.1'));
ROLLBACK TO SAVEPOINT positive_rules;
RELEASE SAVEPOINT positive_rules;
DO $unknown$DECLARE v_constraint text;BEGIN BEGIN
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)VALUES('b1100000-0000-4000-8000-000000000041','unknown_after','SYNTHETIC NEW CHECK CASE','https://www.gosnadzor.ru/service/list/native-fixture/','https://www.gosnadzor.ru/upload/native-b11-probe.pdf','unknown-rule','industrial-pdf');
RAISE EXCEPTION 'EXPECTED_UNKNOWN_RULE_DENIAL';
EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS v_constraint=CONSTRAINT_NAME;IF v_constraint<>'sources_trusted_anchor_rule_check'THEN RAISE;END IF;INSERT INTO b11_case_results VALUES('unknown_after',true,jsonb_build_object('SQLSTATE',SQLSTATE,'constraint',v_constraint));END;END;$unknown$;
DO $negative$BEGIN BEGIN
EXECUTE $exact_candidate$/*__B11_EXACT_CHECK_ONLY_CANDIDATE__*/$exact_candidate$;
RAISE EXCEPTION 'EXPECTED_PRODUCT_DENIAL_MISSING';
EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'RTN_B11_CHECK_PREIMAGE_CHANGED'THEN RAISE;END IF;INSERT INTO b11_case_results VALUES('replay_preimage',true,jsonb_build_object('SQLSTATE',SQLSTATE,'message',SQLERRM));END;END;$negative$;
SELECT jsonb_build_object('phase','final_before_rollback','snapshot',jsonb_build_object(
 'sources',(SELECT jsonb_agg(to_jsonb(s)ORDER BY s.id)FROM rtn_private.sources s),
 'banks',(SELECT jsonb_agg(to_jsonb(b)ORDER BY b.id)FROM rtn_private.banks b),
 'tables',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'columns',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.attrelid,c.attnum)FROM pg_attribute c WHERE c.attrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND c.attnum>0 AND NOT c.attisdropped),
 'defaults',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.adrelid,c.adnum)FROM pg_attrdef c WHERE c.adrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'other_constraints',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND c.conname<>'sources_trusted_anchor_rule_check'),
 'indexes',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.indexrelid)FROM pg_index c WHERE c.indrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'triggers',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_trigger c WHERE c.tgrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'policies',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_policy c WHERE c.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'helper_catalog',(SELECT to_jsonb(p)FROM pg_proc p WHERE p.oid='rtn_private.official_url(text)'::regprocedure)),'constraint',(SELECT jsonb_build_object('oid',c.oid,'name',c.conname,'validated',c.convalidated,'definition',pg_get_constraintdef(c.oid,true))FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check'));
SELECT jsonb_build_object('phase','negative_results','rows',(SELECT jsonb_agg(to_jsonb(r)ORDER BY name)FROM b11_case_results r));
ROLLBACK;
SELECT jsonb_build_object('phase','after_outer_rollback','schema_absent',to_regnamespace('rtn_private')IS NULL,'product_data_or_helper_retained',to_regclass('rtn_private.sources')IS NOT NULL);
