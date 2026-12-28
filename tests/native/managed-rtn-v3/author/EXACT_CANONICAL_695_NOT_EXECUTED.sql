-- Additive follow-up only. Core 20261203060000 remains byte-for-byte unchanged.
-- No source/courses/attempts are inserted, updated, deleted or regraded.
BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE managed_rtn_course_private.organization_services,
 managed_rtn_course_private.course_configs,managed_rtn_course_private.source_evidence,
 managed_rtn_course_private.binding_revisions,managed_rtn_course_private.course_heads,
 managed_rtn_course_private.assignment_links IN ACCESS EXCLUSIVE MODE;
DO $precondition$
DECLARE f record;p pg_proc;kind_check text;BEGIN
 IF current_setting('server_version_num')::integer/10000<>17 THEN RAISE EXCEPTION 'managed_unknown_requires_qualified_pg17' USING ERRCODE='40001';END IF;
 IF(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='managed_rtn_course_private' AND c.relkind IN('r','p'))<>6
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='managed_rtn_course_private' AND c.relkind IN('r','p') AND(pg_get_userbyid(c.relowner)<>'postgres' OR NOT c.relrowsecurity))
 THEN RAISE EXCEPTION 'managed_unknown_private_schema_preimage_changed' USING ERRCODE='40001';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='managed_rtn_course_private.source_evidence'::regclass AND attname='official_edition_on' AND atttypid='date'::regtype AND attnotnull AND NOT attisdropped)
 OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check')
 THEN RAISE EXCEPTION 'managed_unknown_date_schema_preimage_changed' USING ERRCODE='40001';END IF;
 SELECT regexp_replace(pg_get_constraintdef(oid),'[[:space:]]','','g') INTO kind_check FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='source_evidence_official_date_kind_check' AND contype='c';
 IF kind_check IS DISTINCT FROM $expected_check$CHECK((official_date_kind=ANY(ARRAY['approved_on'::text,'effective_from'::text,'edition_on'::text])))$expected_check$
 THEN RAISE EXCEPTION 'managed_unknown_kind_check_preimage_changed' USING ERRCODE='40001';END IF;
 IF(SELECT count(*) FROM pg_trigger WHERE tgrelid='managed_rtn_course_private.source_evidence'::regclass AND NOT tgisinternal AND tgenabled='O' AND tgfoid='rtn_private.reject_mutation()'::regprocedure AND((tgname='managed_evidence_immutable'AND tgtype=27)OR(tgname='managed_evidence_no_truncate'AND tgtype=34)))<>2
 THEN RAISE EXCEPTION 'managed_unknown_evidence_immutability_preimage_changed' USING ERRCODE='40001';END IF;
 FOR f IN SELECT * FROM jsonb_to_recordset('[{"signature":"public.admin_record_managed_rtn_source_evidence(uuid,uuid,text,date,text,text,text,boolean)","body_md5":"cb16dc0bb8709cb74d94d91d6e5e93a9","volatility":"v","public_rpc":true},{"signature":"managed_rtn_course_private.release_passport(uuid,text,uuid,uuid)","body_md5":"f2738c4c7be0558631ed986ba7cd59f1","volatility":"s","public_rpc":false},{"signature":"managed_rtn_course_private.source_current(uuid)","body_md5":"13ba729b22b368a1ac189cbc714daf74","volatility":"s","public_rpc":false}]')AS x(signature text,body_md5 text,volatility text,public_rpc boolean)LOOP
  SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure(f.signature);
  IF p.oid IS NULL OR md5(replace(p.prosrc,E'\r',''))IS DISTINCT FROM f.body_md5 OR pg_get_userbyid(p.proowner)<>'postgres' OR p.prosecdef IS NOT TRUE OR p.provolatile::text IS DISTINCT FROM f.volatility
   OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[]
   OR EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a WHERE a.grantee<>p.proowner AND(NOT f.public_rpc OR a.grantee<>'authenticated'::regrole))
   OR(f.public_rpc AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE'))
  THEN RAISE EXCEPTION 'managed_unknown_function_preimage_changed: %',f.signature USING ERRCODE='40001';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner)))a WHERE n.nspname='managed_rtn_course_private'AND(a.grantee<>n.nspowner OR pg_get_userbyid(n.nspowner)<>'postgres'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S'THEN'S'::"char"ELSE'r'::"char"END,c.relowner)))a WHERE n.nspname='managed_rtn_course_private'AND c.relkind IN('r','p','S')AND a.grantee<>c.relowner)
 THEN RAISE EXCEPTION 'managed_unknown_private_acl_preimage_changed' USING ERRCODE='42501';END IF;
END;$precondition$;
CREATE TEMP TABLE _managed_unknown_function_guard ON COMMIT DROP AS
 SELECT p.oid,p.proowner,p.proacl,p.proconfig,p.prosecdef,p.provolatile,md5(replace(p.prosrc,E'\r',''))AS body_md5
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='managed_rtn_course_private' OR(n.nspname='public'AND(p.proname LIKE'%managed_rtn%' OR p.oid=ANY(ARRAY['public.get_rtn_assignment(uuid)'::regprocedure,'public.start_rtn_attempt(uuid)'::regprocedure,'public.get_rtn_attempt(uuid)'::regprocedure,'public.get_rtn_student_workspace()'::regprocedure,'public.record_rtn_material_open(uuid,uuid)'::regprocedure,'public.lpr_submit_test_attempt(uuid,jsonb,text,boolean)'::regprocedure])));
CREATE TEMP TABLE _managed_unknown_rows_guard(table_name text PRIMARY KEY,row_hash text NOT NULL,relowner oid,relacl aclitem[],relrowsecurity boolean,triggers jsonb)ON COMMIT DROP;
DO $capture_rows$DECLARE name text;h text;BEGIN
 FOREACH name IN ARRAY ARRAY['organization_services','course_configs','source_evidence','binding_revisions','course_heads','assignment_links'] LOOP
  EXECUTE format('SELECT md5(coalesce(string_agg(to_jsonb(t)::text,E''\n'' ORDER BY to_jsonb(t)::text),''''))FROM managed_rtn_course_private.%I t',name)INTO h;
  INSERT INTO _managed_unknown_rows_guard SELECT name,h,c.relowner,c.relacl,c.relrowsecurity,(SELECT coalesce(jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,'definition',pg_get_triggerdef(t.oid))ORDER BY t.tgname),'[]')FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal)FROM pg_class c WHERE c.oid=format('managed_rtn_course_private.%I',name)::regclass;
 END LOOP;
END;$capture_rows$;
ALTER TABLE managed_rtn_course_private.source_evidence ALTER COLUMN official_edition_on DROP NOT NULL;
ALTER TABLE managed_rtn_course_private.source_evidence DROP CONSTRAINT source_evidence_official_date_kind_check;
ALTER TABLE managed_rtn_course_private.source_evidence ADD CONSTRAINT managed_source_official_date_pair_check CHECK(
 (official_date_kind IN('approved_on','effective_from','edition_on')AND official_edition_on IS NOT NULL)
 OR(official_date_kind='unknown_date'AND official_edition_on IS NULL));

CREATE OR REPLACE FUNCTION public.admin_record_managed_rtn_source_evidence(p_parent_bank_id uuid,p_source_revision_id uuid,p_source_sha256 text,p_official_edition_on date,p_official_date_kind text,p_primary_evidence_url text,p_review_note text,p_accepted boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE sr rtn_private.source_revisions;b rtn_private.banks;e managed_rtn_course_private.source_evidence;BEGIN
 PERFORM rtn_private.assert_admin();PERFORM rtn_private.lock_actor();PERFORM pg_advisory_xact_lock(hashtextextended('cdd87239-1b04-47c9-8cd6-7ad57af4c54b',42));PERFORM pg_advisory_xact_lock(hashtextextended('managed:source:'||p_parent_bank_id::text,20261203));PERFORM rtn_private.assert_admin();
 SELECT * INTO b FROM rtn_private.banks WHERE id=p_parent_bank_id AND parent_bank_id IS NULL AND domain='industrial-safety';SELECT * INTO sr FROM rtn_private.source_revisions WHERE id=p_source_revision_id;
 IF b.id IS NULL OR sr.id IS NULL OR sr.source_id IS DISTINCT FROM b.source_id OR sr.sha256 IS DISTINCT FROM p_source_sha256 OR NOT coalesce(((p_official_date_kind IN('approved_on','effective_from','edition_on') AND p_official_edition_on IS NOT NULL) OR(p_official_date_kind='unknown_date' AND p_official_edition_on IS NULL)),false) OR p_accepted IS NULL
 OR p_primary_evidence_url IS NULL OR p_primary_evidence_url!~'^https://[^[:space:]]+$' OR length(btrim(coalesce(p_review_note,'')))NOT BETWEEN 20 AND 4000 THEN RAISE EXCEPTION 'managed_primary_evidence_invalid' USING ERRCODE='22023';END IF;
 INSERT INTO managed_rtn_course_private.source_evidence(parent_bank_id,source_revision_id,source_sha256,official_edition_on,official_date_kind,primary_evidence_url,verdict,currentness_review_note)
 VALUES(b.id,sr.id,sr.sha256,p_official_edition_on,p_official_date_kind,p_primary_evidence_url,CASE WHEN p_accepted THEN'accepted'ELSE'withdrawn'END,btrim(p_review_note))RETURNING * INTO e;
 RETURN jsonb_build_object('id',e.id,'parent_bank_id',e.parent_bank_id,'source_revision_id',e.source_revision_id,'source_sha256',e.source_sha256,'verdict',e.verdict,'official_edition_on',e.official_edition_on,'official_date_kind',e.official_date_kind,'reviewed_at',e.reviewed_at);END;$f$;

CREATE OR REPLACE FUNCTION managed_rtn_course_private.release_passport(p_release uuid,p_label text,p_course uuid,p_binding uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE r rtn_private.releases;k rtn_private.key_sets;b rtn_private.banks;br rtn_private.bank_revisions;parent_br rtn_private.bank_revisions;sr rtn_private.source_revisions;s rtn_private.sources;
 cfg managed_rtn_course_private.course_configs;old managed_rtn_course_private.binding_revisions;proof managed_rtn_course_private.source_evidence;parent_id uuid;target_id uuid;area text;kind text;BEGIN
 IF p_binding IS NULL THEN
  SELECT * INTO STRICT cfg FROM managed_rtn_course_private.course_configs WHERE course_id=p_course;
  parent_id:=cfg.parent_bank_id;target_id:=cfg.test_lesson_id;area:=cfg.area_code;
 ELSE
  SELECT * INTO STRICT old FROM managed_rtn_course_private.binding_revisions WHERE id=p_binding AND course_id=p_course AND release_id=p_release;
  parent_id:=old.parent_bank_id;target_id:=old.test_lesson_id;area:=old.area_code;
 END IF;
 SELECT * INTO STRICT r FROM rtn_private.releases WHERE id=p_release;SELECT * INTO STRICT k FROM rtn_private.key_sets WHERE id=r.key_set_id;
 SELECT * INTO STRICT b FROM rtn_private.banks WHERE id=r.bank_id;SELECT * INTO STRICT br FROM rtn_private.bank_revisions WHERE id=k.bank_revision_id;
 IF br.parent_bank_revision_id IS NULL THEN parent_br:=br;ELSE SELECT * INTO STRICT parent_br FROM rtn_private.bank_revisions WHERE id=br.parent_bank_revision_id;END IF;
 SELECT * INTO STRICT sr FROM rtn_private.source_revisions WHERE id=br.source_revision_id;SELECT * INTO STRICT s FROM rtn_private.sources WHERE id=b.source_id;
 IF coalesce(b.parent_bank_id,b.id)IS DISTINCT FROM parent_id OR b.domain IS DISTINCT FROM'industrial-safety'
 OR k.bank_id IS DISTINCT FROM b.id OR br.bank_id IS DISTINCT FROM b.id OR parent_br.bank_id IS DISTINCT FROM parent_id
 OR parent_br.source_revision_id IS DISTINCT FROM br.source_revision_id OR sr.source_id IS DISTINCT FROM b.source_id
 OR jsonb_array_length(k.questions)IS DISTINCT FROM br.question_count OR br.question_count<=0 OR parent_br.question_count<br.question_count
 OR rtn_private.valid_materials(k.materials)IS NOT TRUE THEN RAISE EXCEPTION 'managed_reviewed_release_scope_required' USING ERRCODE='22023';END IF;
 kind:=CASE WHEN br.question_count=parent_br.question_count THEN'full_bank'ELSE'module'END;
 IF p_binding IS NULL THEN
  SELECT * INTO proof FROM managed_rtn_course_private.source_evidence WHERE parent_bank_id=parent_id AND source_revision_id=sr.id ORDER BY entry_no DESC LIMIT 1;
  IF proof.id IS NULL OR proof.verdict<>'accepted' OR proof.source_sha256 IS DISTINCT FROM sr.sha256
   OR(proof.official_date_kind='effective_from'AND proof.official_edition_on>(now()AT TIME ZONE'Europe/Moscow')::date)
   OR EXISTS(SELECT 1 FROM managed_rtn_course_private.organization_services x WHERE x.organization_id=cfg.organization_id AND x.minimum_official_edition_on IS NOT NULL AND(proof.official_edition_on IS NULL OR proof.official_edition_on<x.minimum_official_edition_on))
  THEN RAISE EXCEPTION 'managed_primary_source_evidence_required' USING ERRCODE='22023';END IF;
 ELSE SELECT * INTO STRICT proof FROM managed_rtn_course_private.source_evidence WHERE id=old.source_evidence_id;END IF;
 RETURN jsonb_build_object('binding',jsonb_build_object('id',NULL,'bank_id',b.id,'release_id',r.id,'key_set_id',k.id,'bank_revision_id',br.id,'source_revision_id',sr.id,'source_sha256',sr.sha256,'is_current',false,'test_lesson_id',target_id,'mode','replace_new_test','source_evidence_id',proof.id),
 'bank',jsonb_build_object('id',b.id,'code',b.code,'title',k.display_title,'parent_bank_id',parent_id),
 'scope',jsonb_build_object('area_code',area,'kind',kind,'question_count',br.question_count,'source_question_count',parent_br.question_count,'label',p_label),
 'dates',jsonb_build_object('official_approved_on',sr.metadata->>'approved_on','official_edition_on',proof.official_edition_on,'official_date_kind',proof.official_date_kind,'source_received_at',sr.captured_at,'learning_effective_from',r.effective_from,'published_at',r.published_at),
 'source',jsonb_build_object('page_url',coalesce(sr.metadata->>'source_page_url',s.page_url),'document_url',sr.document_url,'primary_evidence_url',proof.primary_evidence_url,'verified_at',proof.reviewed_at,'last_checked_at',s.last_checked_at,'last_success_at',s.last_success_at,
 'check_status',coalesce((SELECT status FROM rtn_private.check_runs WHERE source_id=s.id AND status IN('queued','running')LIMIT 1),s.last_status,'not_checked'),'next_check_after',rtn_private.source_retry_after(s.id)));
END;$f$;

CREATE OR REPLACE FUNCTION managed_rtn_course_private.source_current(p_binding uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE b managed_rtn_course_private.binding_revisions;p managed_rtn_course_private.source_evidence;minimum date;BEGIN
 SELECT * INTO b FROM managed_rtn_course_private.binding_revisions WHERE id=p_binding;
 IF b.id IS NULL THEN RETURN false;END IF;
 SELECT * INTO p FROM managed_rtn_course_private.source_evidence WHERE parent_bank_id=b.parent_bank_id AND source_revision_id=b.source_revision_id ORDER BY entry_no DESC LIMIT 1;
 SELECT minimum_official_edition_on INTO minimum FROM managed_rtn_course_private.organization_services WHERE organization_id=b.organization_id;
 RETURN(p.id IS NOT NULL AND p.verdict='accepted'AND p.source_sha256=b.source_sha256
  AND(minimum IS NULL OR(p.official_edition_on IS NOT NULL AND p.official_edition_on>=minimum))
  AND(p.official_date_kind<>'effective_from'OR(p.official_edition_on IS NOT NULL AND p.official_edition_on<=(now()AT TIME ZONE'Europe/Moscow')::date)))IS TRUE;
END;$f$;

DO $postcondition$
DECLARE f record;p pg_proc;r record;h text;g jsonb;BEGIN
 FOR f IN SELECT * FROM _managed_unknown_function_guard LOOP
  SELECT * INTO p FROM pg_proc WHERE oid=f.oid;
  IF p.oid IS NULL OR ROW(p.proowner,p.proacl,p.proconfig,p.prosecdef,p.provolatile)IS DISTINCT FROM ROW(f.proowner,f.proacl,f.proconfig,f.prosecdef,f.provolatile)
   OR(p.oid<>ALL(ARRAY['public.admin_record_managed_rtn_source_evidence(uuid,uuid,text,date,text,text,text,boolean)'::regprocedure,'managed_rtn_course_private.release_passport(uuid,text,uuid,uuid)'::regprocedure,'managed_rtn_course_private.source_current(uuid)'::regprocedure])AND md5(replace(p.prosrc,E'\r',''))IS DISTINCT FROM f.body_md5)
  THEN RAISE EXCEPTION 'managed_unknown_unrelated_function_or_acl_changed: %',f.oid::regprocedure USING ERRCODE='40001';END IF;
 END LOOP;
 FOR r IN SELECT * FROM _managed_unknown_rows_guard LOOP
  EXECUTE format('SELECT md5(coalesce(string_agg(to_jsonb(t)::text,E''\n'' ORDER BY to_jsonb(t)::text),''''))FROM managed_rtn_course_private.%I t',r.table_name)INTO h;
  SELECT jsonb_build_object('owner',c.relowner,'acl',to_jsonb(c.relacl),'rls',c.relrowsecurity,'triggers',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,'definition',pg_get_triggerdef(t.oid))ORDER BY t.tgname),'[]')FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal))INTO g FROM pg_class c WHERE c.oid=format('managed_rtn_course_private.%I',r.table_name)::regclass;
  IF h IS DISTINCT FROM r.row_hash OR g IS DISTINCT FROM jsonb_build_object('owner',r.relowner,'acl',to_jsonb(r.relacl),'rls',r.relrowsecurity,'triggers',r.triggers)
  THEN RAISE EXCEPTION 'managed_unknown_old_rows_or_immutability_changed: %',r.table_name USING ERRCODE='40001';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='managed_rtn_course_private.source_evidence'::regclass AND attname='official_edition_on'AND attnotnull)
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check'AND convalidated)
 THEN RAISE EXCEPTION 'managed_unknown_pair_postcondition_failed' USING ERRCODE='40001';END IF;
END;$postcondition$;
COMMIT;
