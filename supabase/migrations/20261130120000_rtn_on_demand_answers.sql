-- NEW additive on-demand answer preparation, org-owned public-content technical jobs.
-- NO legacy function replacement, source queue/cron change, publication, assignment or grading.
-- Root reviewed install wrapper/CI and explicit installation authorization remain required.
DO $answers_preflight$DECLARE wanted record;f pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres'OR to_regclass('rtn_private.answer_preparation_jobs')IS NOT NULL THEN RAISE EXCEPTION 'RTN_ANSWERS_FRESH_INSTALL_REQUIRED';END IF;
 FOR wanted IN SELECT * FROM(VALUES ('rtn_private.assert_entitled(uuid,uuid)','3830455633b8df1b36aeb684201c65ca','d537fd1ff35dc92f7fecdf3e122d3335','{postgres=X/postgres}'),('rtn_private.assert_service()','7b51234adc0c0633b17246fb3bbe46dd','11b49abb10ce64dc53a1d448685b7b79','{postgres=X/postgres}'),('rtn_private.assert_staff(uuid,text)','7821002b867b0a082c7798a382d3a70d','33aaefb87c1524e5e4e79278d72ed873','{postgres=X/postgres}'),('rtn_private.entitled(uuid,uuid)','01f2c19db8b95a60d8989730d0c40a6b','f8237ceb7e13c1d4de04654db14eb4e7','{postgres=X/postgres}'),('rtn_private.normative_current(uuid,timestamptz)','389087e0c855bf0e5e79fe9b0420cc94','0ebb575e8f19674234c26cc61688ab09','{postgres=X/postgres}'),('rtn_private.public_questions(jsonb)','27866add34f45276de6de25b16be5928','03b8b597662e8671a29b5231c4e5a805','{postgres=X/postgres}'),('rtn_private.review_policy_status(uuid,timestamptz)','8c37a7714f8b1fd6b1d6e00fe01f159c','fec58ede7cf2feb54ddf851b2b6fb2d1','{postgres=X/postgres}'),('rtn_private.valid_questions(jsonb,boolean)','53e49d7f764350812b648bbaa62bcbc3','1acbbde9987160213e8fa7384d55f94f','{postgres=X/postgres}'))x(signature,body_md5,definition_md5,acl)LOOP
  SELECT * INTO f FROM pg_proc WHERE oid=to_regprocedure(wanted.signature);
  IF f.oid IS NULL OR pg_get_userbyid(f.proowner)<>'postgres'OR f.prokind<>'f'
   OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']OR f.proacl::text IS DISTINCT FROM wanted.acl
   OR md5(f.prosrc)IS DISTINCT FROM wanted.body_md5 OR md5(pg_get_functiondef(f.oid))IS DISTINCT FROM wanted.definition_md5
  THEN RAISE EXCEPTION 'RTN_ANSWERS_DEPENDENCY_PREIMAGE_CHANGED:%',wanted.signature;END IF;
 END LOOP;
 FOR wanted IN SELECT * FROM(VALUES ('rtn_private.answer_raw_context(uuid)','1d5bf34edbd8c45f674a57f87a810ef0'),('rtn_private.answer_ready_release(uuid,uuid)','128beb5b28b199022ae96e4655ec86a8'),('rtn_private.answer_job_current(uuid)','6f9dbf8acad416fb32ac667b49c5a06e'),('rtn_private.answer_status(uuid,uuid)','bbb5025624cdef64e06bd875d2bf3b6c'),('public.get_rtn_answers_request(uuid,uuid)','27961115907285664adb702de058a751'),('public.request_rtn_answers(uuid,uuid)','49c630a24ad554c06a3d45153b68c199'),('rtn_private.answer_candidate_item(jsonb,jsonb,text)','7e922b354658888215387dc72d346460'),('rtn_private.answer_page_item(jsonb,text)','51a854ffb4e0ad5be7565dc0b0dfcfed'),('public.get_rtn_answers_page(uuid,uuid,integer,integer)','f6e617d4daa34e3e5ad2d424dc61604f'),('public.claim_rtn_answer_job(uuid)','ef7ab96f565f66f4bc81056bdbf3ee4e'),('public.commit_rtn_answer_batch(uuid,uuid,integer,jsonb,text,text,text)','1e89f5913f8431049cbdfe829456974c'))x(signature,body_md5)LOOP
  IF to_regprocedure(wanted.signature)IS NOT NULL THEN RAISE EXCEPTION 'RTN_ANSWERS_NEW_FUNCTION_PRESENT:%',wanted.signature;END IF;
 END LOOP;
END;$answers_preflight$;
CREATE TEMP TABLE rtn_answers_v1_old_functions ON COMMIT DROP AS SELECT oid,to_jsonb(p)catalog FROM pg_proc p;
CREATE TEMP TABLE rtn_answers_v1_old_security ON COMMIT DROP AS SELECT c.oid,c.relowner,c.relacl,c.relkind,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private';
CREATE TEMP TABLE rtn_answers_v1_old_policies ON COMMIT DROP AS SELECT p.oid,to_jsonb(p)catalog FROM pg_policy p;
CREATE TEMP TABLE rtn_answers_v1_old_namespaces ON COMMIT DROP AS SELECT n.oid,to_jsonb(n)catalog FROM pg_namespace n WHERE n.nspname IN('rtn_private','public');
CREATE TEMP TABLE rtn_answers_v1_source_rows ON COMMIT DROP AS SELECT id,to_jsonb(s)row_value FROM rtn_private.sources s;
CREATE TEMP TABLE rtn_answers_v1_bank_rows ON COMMIT DROP AS SELECT id,to_jsonb(b)row_value FROM rtn_private.banks b;
CREATE TEMP TABLE rtn_answers_v1_grant_rows ON COMMIT DROP AS SELECT organization_id,bank_id,to_jsonb(g)row_value FROM rtn_private.pilot_grants g;
-- OFFLINE additive implementation body. Not an install wrapper or production authorization.
CREATE TABLE rtn_private.answer_preparation_jobs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id)ON DELETE CASCADE,
 bank_id uuid NOT NULL REFERENCES rtn_private.banks(id),bank_revision_id uuid NOT NULL,
 source_id uuid NOT NULL,source_revision_id uuid NOT NULL,
 source_sha256 text NOT NULL CHECK(source_sha256~'^[0-9a-f]{64}$'),source_generation integer NOT NULL CHECK(source_generation>0),
 normalized_sha256 text NOT NULL CHECK(normalized_sha256~'^[0-9a-f]{64}$'),normalization_version integer NOT NULL CHECK(normalization_version>0),
 policy_version text NOT NULL DEFAULT'rtn-answers-v1'CHECK(policy_version='rtn-answers-v1'),
 context_sha256 text CHECK(context_sha256~'^[0-9a-f]{64}$'),
 status text NOT NULL DEFAULT'queued'CHECK(status IN('queued','running','needs_review','needs_sources','failed','stale')),
 cursor integer NOT NULL DEFAULT 0,total_questions integer NOT NULL CHECK(total_questions BETWEEN 1 AND 10000),
 prepared_questions integer NOT NULL DEFAULT 0,held_questions integer NOT NULL DEFAULT 0,
 candidates jsonb NOT NULL DEFAULT'[]'CHECK(jsonb_typeof(candidates)='array'AND octet_length(candidates::text)<=4194304),
 lease_token uuid,lease_expires_at timestamptz,lease_attempts integer NOT NULL DEFAULT 0 CHECK(lease_attempts BETWEEN 0 AND 3),
 error_code text CHECK(error_code~'^[A-Z0-9_]{1,64}$'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(bank_id,bank_revision_id)REFERENCES rtn_private.bank_revisions(bank_id,id),
 FOREIGN KEY(source_id,source_revision_id)REFERENCES rtn_private.source_revisions(source_id,id),
 CHECK(cursor BETWEEN 0 AND total_questions AND prepared_questions>=0 AND held_questions>=0 AND prepared_questions+held_questions=cursor AND jsonb_array_length(candidates)=cursor),
 CHECK((status='running'AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)OR(status<>'running'AND lease_token IS NULL AND lease_expires_at IS NULL))
);
CREATE UNIQUE INDEX rtn_answers_one_active_revision ON rtn_private.answer_preparation_jobs(organization_id,bank_revision_id,source_generation,policy_version)
 WHERE status IN('queued','running','needs_review','needs_sources');
CREATE INDEX rtn_answers_due_jobs ON rtn_private.answer_preparation_jobs(created_at,id)WHERE status IN('queued','running');
ALTER TABLE rtn_private.answer_preparation_jobs ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION rtn_private.answer_raw_context(p_bank_id uuid)RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('bank_id',b.id,'bank_revision_id',br.id,'source_id',s.id,'source_revision_id',sr.id,
  'source_sha256',sr.sha256,'source_generation',s.source_generation,'normalized_sha256',br.normalized_sha256,
  'normalization_version',br.normalization_version,'total_questions',br.question_count)
 FROM rtn_private.banks b JOIN rtn_private.sources s ON s.id=b.source_id AND s.active
 JOIN rtn_private.source_revisions sr ON sr.source_id=s.id AND sr.sha256=s.last_sha256
 JOIN LATERAL(SELECT x.* FROM rtn_private.bank_revisions x WHERE x.bank_id=b.id AND x.source_revision_id=sr.id
  ORDER BY x.normalization_version DESC,x.created_at DESC,x.id DESC LIMIT 1)br ON true
 WHERE b.id=p_bank_id AND(br.parent_bank_revision_id IS NULL OR br.parent_bank_revision_id=(SELECT p.id FROM rtn_private.bank_revisions p WHERE p.bank_id=b.parent_bank_id AND p.source_revision_id=sr.id ORDER BY p.normalization_version DESC,p.created_at DESC,p.id DESC LIMIT 1))
$fn$;

CREATE FUNCTION rtn_private.answer_ready_release(p_organization_id uuid,p_bank_id uuid)RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('release_id',r.id,'key_set_id',k.id,'training_bank_id',r.bank_id,'prepared_questions',jsonb_array_length(k.questions))
 FROM(SELECT x.* FROM rtn_private.releases x WHERE x.bank_id=p_bank_id AND x.effective_from<=(now()AT TIME ZONE'Europe/Moscow')::date ORDER BY x.effective_from DESC,x.published_at DESC,x.id DESC LIMIT 1)r
 JOIN rtn_private.key_sets k ON k.id=r.key_set_id AND k.bank_id=r.bank_id
 CROSS JOIN LATERAL(SELECT rtn_private.answer_raw_context(p_bank_id)c)x
 WHERE r.bank_id=p_bank_id AND r.effective_from<=(now()AT TIME ZONE'Europe/Moscow')::date
  AND rtn_private.entitled(p_organization_id,p_bank_id)AND x.c IS NOT NULL
  AND k.bank_revision_id=(x.c->>'bank_revision_id')::uuid AND k.source_generation=(x.c->>'source_generation')::integer
  AND rtn_private.normative_current(k.id,now())

$fn$;

CREATE FUNCTION rtn_private.answer_job_current(p_request_id uuid)RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT EXISTS(SELECT 1 FROM rtn_private.answer_preparation_jobs j CROSS JOIN LATERAL(SELECT rtn_private.answer_raw_context(j.bank_id)c)x
  WHERE j.id=p_request_id AND j.policy_version='rtn-answers-v1'AND x.c IS NOT NULL
   AND rtn_private.entitled(j.organization_id,j.bank_id)
   AND x.c->>'bank_revision_id'=j.bank_revision_id::text AND x.c->>'source_revision_id'=j.source_revision_id::text
   AND x.c->>'source_sha256'=j.source_sha256 AND(x.c->>'source_generation')::integer=j.source_generation
   AND x.c->>'normalized_sha256'=j.normalized_sha256 AND(x.c->>'normalization_version')::integer=j.normalization_version)
$fn$;

CREATE FUNCTION rtn_private.answer_status(p_organization_id uuid,p_bank_id uuid)RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_context jsonb;v_release jsonb;v_job rtn_private.answer_preparation_jobs;v_status text;v_total integer;v_prepared integer:=0;v_held integer:=0;v_cursor integer:=0;v_error text;
BEGIN
 v_context:=rtn_private.answer_raw_context(p_bank_id);v_release:=rtn_private.answer_ready_release(p_organization_id,p_bank_id);
 v_total:=(v_context->>'total_questions')::integer;
 IF v_release IS NOT NULL THEN
  v_status:='ready';v_prepared:=(v_release->>'prepared_questions')::integer;v_cursor:=v_prepared;
 ELSE
  SELECT * INTO v_job FROM rtn_private.answer_preparation_jobs j WHERE j.organization_id=p_organization_id AND j.bank_id=p_bank_id ORDER BY j.created_at DESC,j.id DESC LIMIT 1;
  IF FOUND THEN
   v_status:=CASE WHEN rtn_private.answer_job_current(v_job.id)THEN v_job.status ELSE'stale'END;
   IF v_status<>'stale'THEN v_prepared:=v_job.prepared_questions;v_held:=v_job.held_questions;v_cursor:=v_job.cursor;END IF;
   v_error:=CASE WHEN v_status='stale'AND v_job.status<>'stale'THEN'RTN_ANSWERS_SOURCE_OR_ACCESS_CHANGED'WHEN v_status='stale'THEN coalesce(v_job.error_code,'RTN_ANSWERS_SOURCE_OR_ACCESS_CHANGED')ELSE v_job.error_code END;
  ELSE v_status:='not_requested';END IF;
 END IF;
 RETURN jsonb_build_object('request_id',CASE WHEN v_release IS NULL THEN v_job.id END,'status',v_status,'reused',v_release IS NOT NULL,
  'bank_id',p_bank_id,'bank_revision_id',v_context->'bank_revision_id','source_revision_id',v_context->'source_revision_id','source_sha256',v_context->'source_sha256','source_generation',v_context->'source_generation',
  'total_questions',v_total,'prepared_questions',v_prepared,'held_questions',v_held,'processed_questions',v_cursor,
  'release_id',v_release->'release_id','training_bank_id',v_release->'training_bank_id',
  'coverage',jsonb_build_object('prepared',v_prepared,'total',v_total,'kind',CASE WHEN v_prepared=0 THEN'none'WHEN v_prepared>=v_total THEN'full'ELSE'partial'END),'error_code',v_error,
  'official_question_approved_on',CASE v_context->>'source_sha256'WHEN'd7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db'THEN DATE'2026-08-10'WHEN'3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53'THEN DATE'2024-08-01'END,
  'official_question_effective_from',CASE WHEN v_context->>'source_sha256'='d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db'THEN DATE'2026-09-01'END);
END;$fn$;

CREATE FUNCTION public.get_rtn_answers_request(p_organization_id uuid,p_bank_id uuid)RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.read');PERFORM rtn_private.assert_entitled(p_organization_id,p_bank_id);
 RETURN rtn_private.answer_status(p_organization_id,p_bank_id);
END;$fn$;

CREATE FUNCTION public.request_rtn_answers(p_organization_id uuid,p_bank_id uuid)RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_context jsonb;v_job rtn_private.answer_preparation_jobs;
BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.write');PERFORM rtn_private.assert_entitled(p_organization_id,p_bank_id);
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn:answers:'||p_organization_id::text||':'||p_bank_id::text,20261130));
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.write');PERFORM rtn_private.assert_entitled(p_organization_id,p_bank_id);
 IF rtn_private.answer_ready_release(p_organization_id,p_bank_id)IS NOT NULL THEN RETURN rtn_private.answer_status(p_organization_id,p_bank_id);END IF;
 v_context:=rtn_private.answer_raw_context(p_bank_id);
 IF v_context IS NOT NULL THEN
  PERFORM 1 FROM rtn_private.sources WHERE id=(v_context->>'source_id')::uuid FOR SHARE;
  PERFORM rtn_private.assert_staff(p_organization_id,'courses.write');PERFORM rtn_private.assert_entitled(p_organization_id,p_bank_id);
  v_context:=rtn_private.answer_raw_context(p_bank_id);
 END IF;
 IF v_context IS NULL THEN RETURN rtn_private.answer_status(p_organization_id,p_bank_id)||jsonb_build_object('status','needs_sources','error_code','RTN_ANSWERS_RAW_NOT_AVAILABLE');END IF;
 UPDATE rtn_private.answer_preparation_jobs j SET status='stale',error_code='RTN_ANSWERS_SOURCE_OR_ACCESS_CHANGED',lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()
  WHERE j.organization_id=p_organization_id AND j.bank_id=p_bank_id AND j.status IN('queued','running','needs_review','needs_sources')AND NOT rtn_private.answer_job_current(j.id);
 SELECT * INTO v_job FROM rtn_private.answer_preparation_jobs j WHERE j.organization_id=p_organization_id AND j.bank_id=p_bank_id
  AND j.bank_revision_id=(v_context->>'bank_revision_id')::uuid AND j.source_generation=(v_context->>'source_generation')::integer
  AND j.policy_version='rtn-answers-v1'AND j.status IN('queued','running','needs_review','needs_sources','failed')ORDER BY CASE WHEN j.status='failed'THEN 1 ELSE 0 END,j.created_at DESC,j.id DESC LIMIT 1 FOR UPDATE;
 IF FOUND THEN
  IF v_job.status IN('needs_sources','failed')THEN UPDATE rtn_private.answer_preparation_jobs SET status='queued',error_code=NULL,lease_attempts=0,updated_at=clock_timestamp()WHERE id=v_job.id;END IF;
 ELSE
  INSERT INTO rtn_private.answer_preparation_jobs(organization_id,bank_id,bank_revision_id,source_id,source_revision_id,source_sha256,source_generation,normalized_sha256,normalization_version,total_questions)
   VALUES(p_organization_id,p_bank_id,(v_context->>'bank_revision_id')::uuid,(v_context->>'source_id')::uuid,(v_context->>'source_revision_id')::uuid,
    v_context->>'source_sha256',(v_context->>'source_generation')::integer,v_context->>'normalized_sha256',(v_context->>'normalization_version')::integer,(v_context->>'total_questions')::integer);
 END IF;
 RETURN rtn_private.answer_status(p_organization_id,p_bank_id);
END;$fn$;

CREATE FUNCTION rtn_private.answer_candidate_item(p_item jsonb,p_original jsonb,p_source_sha text)RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE v_held boolean;v_count integer;
BEGIN
 IF jsonb_typeof(p_item)IS DISTINCT FROM'object'OR octet_length(p_item::text)>131072
  OR p_item->>'id'IS DISTINCT FROM p_original->>'id'OR p_item->'number'IS DISTINCT FROM p_original->'number'OR p_item->>'text'IS DISTINCT FROM p_original->>'text'
  OR p_item->>'review_status'NOT IN('draft','held')OR p_item->>'review_status'IS NULL
  OR jsonb_typeof(p_item->'options')IS DISTINCT FROM'array'OR jsonb_array_length(p_item->'options')>30
  OR jsonb_typeof(p_item->'correct_option_ids')IS DISTINCT FROM'array'
  OR jsonb_typeof(p_item->'evidence')IS DISTINCT FROM'array'OR jsonb_array_length(p_item->'evidence')>20
  OR(p_item?'explanation'AND p_item->'explanation'<>'null'::jsonb AND(jsonb_typeof(p_item->'explanation')<>'string'OR length(p_item->>'explanation')>16000))
 THEN RETURN false;END IF;
 v_held:=p_item->>'review_status'='held';
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_item->'options')o WHERE jsonb_typeof(o)IS DISTINCT FROM'object'OR nullif(btrim(o->>'id'),'')IS NULL OR length(o->>'id')>160 OR nullif(btrim(o->>'text'),'')IS NULL OR length(o->>'text')>10000)
  OR(SELECT count(*)FROM jsonb_array_elements(p_item->'options'))<>(SELECT count(DISTINCT o->>'id')FROM jsonb_array_elements(p_item->'options')o)
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_item->'evidence')e WHERE jsonb_typeof(e)IS DISTINCT FROM'object'OR length(coalesce(e->>'citation',''))NOT BETWEEN 1 AND 4000 OR(coalesce(e->>'url','')!~'^https://'AND coalesce(e->>'url','')!~'^http://(publication\.|actual\.)?pravo\.gov\.ru/'))
 THEN RETURN false;END IF;
 IF jsonb_array_length(p_original->'options')=0 THEN
  IF NOT v_held AND p_item->>'options_origin'IS DISTINCT FROM'authorial_training'THEN RETURN false;END IF;
 ELSIF rtn_private.public_questions(jsonb_build_array(p_original))->0->'options'IS DISTINCT FROM rtn_private.public_questions(jsonb_build_array(p_item))->0->'options'THEN RETURN false;
 END IF;
 IF v_held THEN RETURN jsonb_array_length(p_item->'correct_option_ids')=0;END IF;
 IF NOT rtn_private.valid_questions(jsonb_build_array(p_item),true)THEN RETURN false;END IF;
 v_count:=jsonb_array_length(p_item->'correct_option_ids');
 IF jsonb_typeof(p_original->'expected_correct_count')='number'AND p_original->>'expected_correct_count'~'^[1-9][0-9]?$'AND v_count<>(p_original->>'expected_correct_count')::integer THEN RETURN false;END IF;
 IF p_source_sha='3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53'AND p_original->>'number'IN('11','54','61','112','145','162')AND v_count<>2 THEN RETURN false;END IF;
 RETURN true;
END;$fn$;

CREATE FUNCTION rtn_private.answer_page_item(p_item jsonb,p_label text)RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('id',p_item->'id','number',p_item->'number','text',p_item->'text',
  'options',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',o->'id','text',o->'text')ORDER BY n),'[]'::jsonb)FROM jsonb_array_elements(coalesce(p_item->'options','[]'::jsonb))WITH ORDINALITY x(o,n)),
  'correct_option_ids',CASE WHEN p_label='held'THEN'[]'::jsonb ELSE coalesce(p_item->'correct_option_ids','[]'::jsonb)END,
  'evidence',(SELECT coalesce(jsonb_agg(jsonb_build_object('url',e->'url','citation',e->'citation')ORDER BY n),'[]'::jsonb)FROM jsonb_array_elements(coalesce(p_item->'evidence','[]'::jsonb))WITH ORDINALITY x(e,n)),
  'explanation',CASE WHEN jsonb_typeof(p_item->'explanation')='string'THEN p_item->'explanation'ELSE'null'::jsonb END,'review_status',p_label)
$fn$;

CREATE FUNCTION public.get_rtn_answers_page(p_organization_id uuid,p_bank_id uuid,p_offset integer DEFAULT 0,p_limit integer DEFAULT 20)RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_status jsonb;v_release jsonb;v_items jsonb:='[]';v_rows integer;v_page jsonb;v_count integer;
BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.read');PERFORM rtn_private.assert_entitled(p_organization_id,p_bank_id);
 IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'rtn_answer_page_bounds' USING ERRCODE='22023';END IF;
 v_status:=rtn_private.answer_status(p_organization_id,p_bank_id);
 IF v_status->>'status'='ready'THEN
  v_release:=rtn_private.answer_ready_release(p_organization_id,p_bank_id);SELECT k.questions INTO v_items FROM rtn_private.key_sets k WHERE k.id=(v_release->>'key_set_id')::uuid;
 ELSIF v_status->>'status'<>'stale'AND v_status->>'request_id'IS NOT NULL THEN
  SELECT j.candidates INTO v_items FROM rtn_private.answer_preparation_jobs j WHERE j.id=(v_status->>'request_id')::uuid AND j.organization_id=p_organization_id AND j.bank_id=p_bank_id;
 END IF;
 v_items:=coalesce(v_items,'[]'::jsonb);v_rows:=jsonb_array_length(v_items);
 SELECT coalesce(jsonb_agg(rtn_private.answer_page_item(item,CASE WHEN v_status->>'status'='ready'THEN'verified_release'WHEN item->>'review_status'='held'THEN'held'ELSE'draft'END)ORDER BY n),'[]'::jsonb)
  INTO v_page FROM jsonb_array_elements(v_items)WITH ORDINALITY x(item,n)WHERE n>p_offset AND n<=p_offset+p_limit;
 v_count:=jsonb_array_length(v_page);
 RETURN jsonb_build_object('status',v_status->'status','total_questions',v_status->'total_questions','prepared_questions',v_status->'prepared_questions','offset',p_offset,
  'total_rows',v_rows,'next_offset',CASE WHEN p_offset+v_count<v_rows THEN p_offset+v_count END,'questions',v_page);
END;$fn$;

CREATE FUNCTION public.claim_rtn_answer_job(p_request_id uuid DEFAULT NULL)RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_job rtn_private.answer_preparation_jobs;v_questions jsonb;
BEGIN
 PERFORM rtn_private.assert_service();
 SELECT * INTO v_job FROM rtn_private.answer_preparation_jobs j WHERE(p_request_id IS NULL OR j.id=p_request_id)
  AND(j.status='queued'OR(j.status='running'AND j.lease_expires_at<=clock_timestamp()))ORDER BY j.created_at,j.id LIMIT 1;
 IF NOT FOUND THEN RETURN NULL;END IF;
 PERFORM 1 FROM rtn_private.sources WHERE id=v_job.source_id FOR SHARE;
 SELECT * INTO v_job FROM rtn_private.answer_preparation_jobs j WHERE j.id=v_job.id
  AND(j.status='queued'OR(j.status='running'AND j.lease_expires_at<=clock_timestamp()))FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF NOT rtn_private.answer_job_current(v_job.id)THEN
  UPDATE rtn_private.answer_preparation_jobs SET status='stale',error_code='RTN_ANSWERS_SOURCE_OR_ACCESS_CHANGED',lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()WHERE id=v_job.id;RETURN NULL;
 END IF;
 IF rtn_private.answer_ready_release(v_job.organization_id,v_job.bank_id)IS NOT NULL THEN
  UPDATE rtn_private.answer_preparation_jobs SET status='stale',error_code='RTN_ANSWERS_SUPERSEDED_BY_RELEASE',lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()WHERE id=v_job.id;RETURN NULL;
 END IF;
 IF v_job.lease_attempts>=3 THEN
  UPDATE rtn_private.answer_preparation_jobs SET status='failed',error_code='RTN_ANSWERS_LEASE_RETRIES_EXHAUSTED',lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()WHERE id=v_job.id;RETURN NULL;
 END IF;
 UPDATE rtn_private.answer_preparation_jobs SET status='running',lease_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval'2 minutes',lease_attempts=lease_attempts+1,error_code=NULL,updated_at=clock_timestamp()WHERE id=v_job.id RETURNING * INTO v_job;
 SELECT coalesce(jsonb_agg(q ORDER BY n),'[]'::jsonb)INTO v_questions FROM rtn_private.bank_revisions br CROSS JOIN LATERAL jsonb_array_elements(br.questions)WITH ORDINALITY x(q,n)
  WHERE br.id=v_job.bank_revision_id AND n>v_job.cursor AND n<=v_job.cursor+5;
 RETURN jsonb_build_object('request_id',v_job.id,'organization_id',v_job.organization_id,'bank_id',v_job.bank_id,'bank_revision_id',v_job.bank_revision_id,'source_revision_id',v_job.source_revision_id,
  'source_sha256',v_job.source_sha256,'source_generation',v_job.source_generation,'normalized_sha256',v_job.normalized_sha256,'normalization_version',v_job.normalization_version,'policy_version',v_job.policy_version,
  'context_sha256',v_job.context_sha256,'lease_token',v_job.lease_token,'lease_expires_at',v_job.lease_expires_at,'cursor',v_job.cursor,'total_questions',v_job.total_questions,'prepared_questions',v_job.prepared_questions,'held_questions',v_job.held_questions,'questions',v_questions);
END;$fn$;

CREATE FUNCTION public.commit_rtn_answer_batch(p_request_id uuid,p_lease_token uuid,p_expected_cursor integer,p_items jsonb,p_outcome text DEFAULT'continue',p_error_code text DEFAULT NULL,p_context_sha256 text DEFAULT NULL)RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_job rtn_private.answer_preparation_jobs;v_originals jsonb;v_original jsonb;v_item jsonb;v_saved jsonb;v_append jsonb:='[]';v_count integer;v_prepared integer:=0;v_held integer:=0;v_cursor integer;v_next text;v_n integer:=0;
BEGIN
 PERFORM rtn_private.assert_service();
 IF p_request_id IS NULL OR p_lease_token IS NULL OR p_expected_cursor IS NULL OR p_expected_cursor<0
  OR jsonb_typeof(p_items)IS DISTINCT FROM'array'OR jsonb_array_length(p_items)>5 OR octet_length(p_items::text)>524288
  OR p_outcome IS NULL OR p_outcome NOT IN('continue','needs_review','needs_sources','failed','stale')
  OR(p_error_code IS NOT NULL AND p_error_code NOT IN('RTN_ANSWERS_AI_UNAVAILABLE','RTN_ANSWERS_SOURCES_REQUIRED','RTN_ANSWERS_CONTEXT_CHANGED','RTN_ANSWERS_INVALID_CANDIDATE','RTN_ANSWERS_WORKER_UNAVAILABLE'))
  OR(p_context_sha256 IS NOT NULL AND p_context_sha256!~'^[0-9a-f]{64}$')
 THEN RAISE EXCEPTION 'rtn_answer_batch_bounds' USING ERRCODE='22023';END IF;
 SELECT * INTO v_job FROM rtn_private.answer_preparation_jobs j WHERE j.id=p_request_id;
 IF FOUND THEN PERFORM 1 FROM rtn_private.sources WHERE id=v_job.source_id FOR SHARE;END IF;
 SELECT * INTO v_job FROM rtn_private.answer_preparation_jobs j WHERE j.id=p_request_id FOR UPDATE;
 IF NOT FOUND OR v_job.status<>'running'OR v_job.lease_token IS DISTINCT FROM p_lease_token OR v_job.lease_expires_at<=clock_timestamp()OR v_job.cursor<>p_expected_cursor
 THEN RAISE EXCEPTION 'rtn_answer_lease_conflict' USING ERRCODE='40001';END IF;
 IF NOT rtn_private.answer_job_current(v_job.id)THEN
  UPDATE rtn_private.answer_preparation_jobs SET status='stale',error_code='RTN_ANSWERS_SOURCE_OR_ACCESS_CHANGED',lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()WHERE id=v_job.id;
  RETURN rtn_private.answer_status(v_job.organization_id,v_job.bank_id);
 END IF;
 IF v_job.context_sha256 IS NOT NULL AND v_job.context_sha256 IS DISTINCT FROM p_context_sha256 THEN
  UPDATE rtn_private.answer_preparation_jobs SET status='stale',error_code='RTN_ANSWERS_CONTEXT_CHANGED',lease_token=NULL,lease_expires_at=NULL,updated_at=clock_timestamp()WHERE id=v_job.id;
  RETURN rtn_private.answer_status(v_job.organization_id,v_job.bank_id);
 END IF;
 v_count:=jsonb_array_length(p_items);
 IF v_count>0 AND p_context_sha256 IS NULL THEN RAISE EXCEPTION 'rtn_answer_context_digest_required' USING ERRCODE='22023';END IF;
 IF(v_count=0 AND p_outcome='continue')OR v_job.cursor+v_count>v_job.total_questions THEN RAISE EXCEPTION 'rtn_answer_batch_cursor' USING ERRCODE='22023';END IF;
 SELECT br.questions INTO STRICT v_originals FROM rtn_private.bank_revisions br WHERE br.id=v_job.bank_revision_id;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)LOOP
  v_original:=v_originals->(v_job.cursor+v_n);v_n:=v_n+1;
  IF NOT rtn_private.answer_candidate_item(v_item,v_original,v_job.source_sha256)THEN RAISE EXCEPTION 'rtn_answer_candidate_invalid' USING ERRCODE='22023';END IF;
  v_saved:=rtn_private.answer_page_item(v_item,CASE WHEN v_item->>'review_status'='held'THEN'held'ELSE'draft'END)
   ||jsonb_build_object('options_origin',CASE WHEN jsonb_array_length(v_original->'options')=0 THEN'authorial_training'ELSE'official'END);
  v_append:=v_append||jsonb_build_array(v_saved);
  IF v_item->>'review_status'='held'THEN v_held:=v_held+1;ELSE v_prepared:=v_prepared+1;END IF;
 END LOOP;
 IF octet_length((v_job.candidates||v_append)::text)>4194304 THEN RAISE EXCEPTION 'rtn_answer_candidate_storage_budget' USING ERRCODE='22023';END IF;
 v_cursor:=v_job.cursor+v_count;
 v_next:=CASE WHEN p_outcome='stale'THEN'stale'WHEN p_outcome='failed'THEN'failed'WHEN p_outcome='needs_sources'THEN'needs_sources'WHEN p_outcome='needs_review'OR v_cursor=v_job.total_questions THEN'needs_review'ELSE'queued'END;
 UPDATE rtn_private.answer_preparation_jobs SET candidates=candidates||v_append,cursor=v_cursor,prepared_questions=prepared_questions+v_prepared,held_questions=held_questions+v_held,
  context_sha256=coalesce(context_sha256,p_context_sha256),status=v_next,error_code=p_error_code,lease_token=NULL,lease_expires_at=NULL,lease_attempts=CASE WHEN v_count>0 THEN 0 ELSE lease_attempts END,updated_at=clock_timestamp()WHERE id=v_job.id;
 RETURN rtn_private.answer_status(v_job.organization_id,v_job.bank_id);
END;$fn$;

-- Scrub broad provider defaults only on this exact new table/function list.
DO $answers_acl$DECLARE principal record;wanted record;BEGIN
 FOR principal IN SELECT DISTINCT a.grantee FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))a WHERE c.oid='rtn_private.answer_preparation_jobs'::regclass AND a.grantee<>c.relowner LOOP
  EXECUTE format('REVOKE ALL ON TABLE rtn_private.answer_preparation_jobs FROM %s',CASE WHEN principal.grantee=0 THEN'PUBLIC'ELSE quote_ident(pg_get_userbyid(principal.grantee))END);
 END LOOP;
 FOR wanted IN SELECT * FROM(VALUES ('rtn_private.answer_raw_context(uuid)','1d5bf34edbd8c45f674a57f87a810ef0'),('rtn_private.answer_ready_release(uuid,uuid)','128beb5b28b199022ae96e4655ec86a8'),('rtn_private.answer_job_current(uuid)','6f9dbf8acad416fb32ac667b49c5a06e'),('rtn_private.answer_status(uuid,uuid)','bbb5025624cdef64e06bd875d2bf3b6c'),('public.get_rtn_answers_request(uuid,uuid)','27961115907285664adb702de058a751'),('public.request_rtn_answers(uuid,uuid)','49c630a24ad554c06a3d45153b68c199'),('rtn_private.answer_candidate_item(jsonb,jsonb,text)','7e922b354658888215387dc72d346460'),('rtn_private.answer_page_item(jsonb,text)','51a854ffb4e0ad5be7565dc0b0dfcfed'),('public.get_rtn_answers_page(uuid,uuid,integer,integer)','f6e617d4daa34e3e5ad2d424dc61604f'),('public.claim_rtn_answer_job(uuid)','ef7ab96f565f66f4bc81056bdbf3ee4e'),('public.commit_rtn_answer_batch(uuid,uuid,integer,jsonb,text,text,text)','1e89f5913f8431049cbdfe829456974c'))x(signature,body_md5)LOOP
  FOR principal IN SELECT DISTINCT a.grantee FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a WHERE p.oid=to_regprocedure(wanted.signature)AND a.grantee<>p.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',wanted.signature,CASE WHEN principal.grantee=0 THEN'PUBLIC'ELSE quote_ident(pg_get_userbyid(principal.grantee))END);
  END LOOP;
 END LOOP;
END;$answers_acl$;
GRANT EXECUTE ON FUNCTION public.request_rtn_answers(uuid,uuid),public.get_rtn_answers_request(uuid,uuid),public.get_rtn_answers_page(uuid,uuid,integer,integer)TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_rtn_answer_job(uuid),public.commit_rtn_answer_batch(uuid,uuid,integer,jsonb,text,text,text)TO service_role;

-- User-approved ONE Technoservice B1 parent pilot; no role/price/hold changes.
-- Authorization/scope audited by this exact ordinary migration and root receipt;
-- no fabricated human actor or electronic signature is inserted.
DO $answers_tech_pilot$DECLARE v_source rtn_private.sources;BEGIN
 SELECT * INTO v_source FROM rtn_private.sources WHERE id='b13b7a50-ed1b-41bd-aab7-a017e1869e6d'FOR UPDATE;
 IF NOT FOUND OR NOT v_source.active OR v_source.code<>'rtn-industrial-b1-1-public'OR v_source.parser<>'industrial-pdf'OR v_source.trusted_anchor_rule<>'b1-1'
  OR v_source.last_sha256 IS DISTINCT FROM'3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53'OR v_source.source_generation<>1
 THEN RAISE EXCEPTION 'RTN_ANSWERS_TECH_B11_SOURCE_CHANGED';END IF;
 PERFORM 1 FROM rtn_private.banks WHERE id='9be293da-d887-4c1e-b7bd-1738397b4867'AND source_id=v_source.id AND code='B.1.1'AND parent_bank_id IS NULL FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM rtn_private.source_revisions WHERE id='6cf84a8d-f38a-458a-9ac2-de6a15845dd3'AND source_id=v_source.id AND sha256=v_source.last_sha256 AND byte_size=639167)
  OR NOT EXISTS(SELECT 1 FROM rtn_private.bank_revisions WHERE id='efdfce3c-cf0c-4903-be61-c20544f4f027'AND bank_id='9be293da-d887-4c1e-b7bd-1738397b4867'AND source_revision_id='6cf84a8d-f38a-458a-9ac2-de6a15845dd3'
   AND question_count=176 AND normalized_sha256='a7ae709185324c099416cc6038dbac9faf833481e8727d38799e588855080b3c'AND encode(sha256(convert_to(questions::text,'UTF8')),'hex')='a7ae709185324c099416cc6038dbac9faf833481e8727d38799e588855080b3c')
 THEN RAISE EXCEPTION 'RTN_ANSWERS_TECH_B11_BANK_REVISION_CHANGED';END IF;
 PERFORM 1 FROM public.organizations WHERE id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'FOR KEY SHARE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM billing_access_private.active_holds WHERE organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b')
  OR EXISTS(SELECT 1 FROM rtn_private.pilot_grants WHERE organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'AND bank_id='9be293da-d887-4c1e-b7bd-1738397b4867')
 THEN RAISE EXCEPTION 'RTN_ANSWERS_TECH_B11_ACCESS_PREIMAGE_CHANGED';END IF;
 INSERT INTO rtn_private.pilot_grants(organization_id,bank_id)VALUES('cdd87239-1b04-47c9-8cd6-7ad57af4c54b','9be293da-d887-4c1e-b7bd-1738397b4867');
END;$answers_tech_pilot$;

DO $answers_post$DECLARE wanted record;actual_function pg_proc%ROWTYPE;allowed_grantee oid;BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_answers_v1_old_functions o LEFT JOIN pg_proc p ON p.oid=o.oid WHERE p.oid IS NULL OR to_jsonb(p)IS DISTINCT FROM o.catalog)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_answers_v1_old_security o LEFT JOIN pg_class c ON c.oid=o.oid WHERE c.oid IS NULL OR(c.relowner,c.relacl,c.relkind,c.relrowsecurity,c.relforcerowsecurity)IS DISTINCT FROM(o.relowner,o.relacl,o.relkind,o.relrowsecurity,o.relforcerowsecurity))
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_answers_v1_old_policies o LEFT JOIN pg_policy p ON p.oid=o.oid WHERE p.oid IS NULL OR to_jsonb(p)IS DISTINCT FROM o.catalog)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_answers_v1_old_namespaces o LEFT JOIN pg_namespace n ON n.oid=o.oid WHERE n.oid IS NULL OR to_jsonb(n)IS DISTINCT FROM o.catalog)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_answers_v1_source_rows o FULL JOIN rtn_private.sources s ON s.id=o.id WHERE s.id IS NULL OR o.id IS NULL OR to_jsonb(s)IS DISTINCT FROM o.row_value)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_answers_v1_bank_rows o FULL JOIN rtn_private.banks b ON b.id=o.id WHERE b.id IS NULL OR o.id IS NULL OR to_jsonb(b)IS DISTINCT FROM o.row_value)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_answers_v1_grant_rows o LEFT JOIN rtn_private.pilot_grants g ON g.organization_id=o.organization_id AND g.bank_id=o.bank_id WHERE g.bank_id IS NULL OR to_jsonb(g)IS DISTINCT FROM o.row_value)
  OR(SELECT count(*)FROM rtn_private.pilot_grants)<>(SELECT count(*)+1 FROM pg_temp.rtn_answers_v1_grant_rows)
  OR NOT EXISTS(SELECT 1 FROM rtn_private.pilot_grants WHERE organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'AND bank_id='9be293da-d887-4c1e-b7bd-1738397b4867')
 THEN RAISE EXCEPTION 'RTN_ANSWERS_OLD_CATALOG_OR_ROWS_CHANGED';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid='rtn_private.answer_preparation_jobs'::regclass AND pg_get_userbyid(c.relowner)='postgres'AND c.relrowsecurity AND NOT c.relforcerowsecurity)
  OR EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='rtn_private.answer_preparation_jobs'::regclass)
  OR EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))a WHERE c.oid='rtn_private.answer_preparation_jobs'::regclass AND a.grantee<>c.relowner)
  OR EXISTS(SELECT 1 FROM rtn_private.answer_preparation_jobs)
 THEN RAISE EXCEPTION 'RTN_ANSWERS_NEW_TABLE_SECURITY_CHANGED';END IF;
 FOR wanted IN SELECT * FROM(VALUES ('rtn_private.answer_raw_context(uuid)','1d5bf34edbd8c45f674a57f87a810ef0'),('rtn_private.answer_ready_release(uuid,uuid)','128beb5b28b199022ae96e4655ec86a8'),('rtn_private.answer_job_current(uuid)','6f9dbf8acad416fb32ac667b49c5a06e'),('rtn_private.answer_status(uuid,uuid)','bbb5025624cdef64e06bd875d2bf3b6c'),('public.get_rtn_answers_request(uuid,uuid)','27961115907285664adb702de058a751'),('public.request_rtn_answers(uuid,uuid)','49c630a24ad554c06a3d45153b68c199'),('rtn_private.answer_candidate_item(jsonb,jsonb,text)','7e922b354658888215387dc72d346460'),('rtn_private.answer_page_item(jsonb,text)','51a854ffb4e0ad5be7565dc0b0dfcfed'),('public.get_rtn_answers_page(uuid,uuid,integer,integer)','f6e617d4daa34e3e5ad2d424dc61604f'),('public.claim_rtn_answer_job(uuid)','ef7ab96f565f66f4bc81056bdbf3ee4e'),('public.commit_rtn_answer_batch(uuid,uuid,integer,jsonb,text,text,text)','1e89f5913f8431049cbdfe829456974c'))x(signature,body_md5)LOOP
  SELECT * INTO STRICT actual_function FROM pg_proc WHERE oid=to_regprocedure(wanted.signature);
  allowed_grantee:=CASE WHEN wanted.signature IN('public.request_rtn_answers(uuid,uuid)','public.get_rtn_answers_request(uuid,uuid)','public.get_rtn_answers_page(uuid,uuid,integer,integer)')THEN'authenticated'::regrole::oid
   WHEN wanted.signature IN('public.claim_rtn_answer_job(uuid)','public.commit_rtn_answer_batch(uuid,uuid,integer,jsonb,text,text,text)')THEN'service_role'::regrole::oid ELSE NULL END;
  IF pg_get_userbyid(actual_function.proowner)<>'postgres'OR md5(actual_function.prosrc)<>wanted.body_md5 OR actual_function.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
   OR actual_function.prosecdef IS DISTINCT FROM(wanted.signature NOT IN('rtn_private.answer_candidate_item(jsonb,jsonb,text)','rtn_private.answer_page_item(jsonb,text)'))
   OR actual_function.provolatile::text IS DISTINCT FROM(CASE WHEN wanted.signature IN('rtn_private.answer_candidate_item(jsonb,jsonb,text)','rtn_private.answer_page_item(jsonb,text)')THEN'i'WHEN wanted.signature IN('public.request_rtn_answers(uuid,uuid)','public.claim_rtn_answer_job(uuid)','public.commit_rtn_answer_batch(uuid,uuid,integer,jsonb,text,text,text)')THEN'v'ELSE's'END)
   OR EXISTS(SELECT 1 FROM aclexplode(coalesce(actual_function.proacl,acldefault('f',actual_function.proowner)))a WHERE a.grantee<>actual_function.proowner AND(a.grantee IS DISTINCT FROM allowed_grantee OR a.privilege_type<>'EXECUTE'OR a.is_grantable))
   OR(allowed_grantee IS NOT NULL AND NOT EXISTS(SELECT 1 FROM aclexplode(actual_function.proacl)a WHERE a.grantee=allowed_grantee AND a.privilege_type='EXECUTE'AND NOT a.is_grantable))
  THEN RAISE EXCEPTION 'RTN_ANSWERS_NEW_FUNCTION_SECURITY_CHANGED:%',wanted.signature;END IF;
 END LOOP;
END;$answers_post$;
