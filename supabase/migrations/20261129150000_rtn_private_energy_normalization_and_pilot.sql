-- OFFLINE V2 unified atomic forward; no execution is performed by this generator.
-- New normalization+bounded pilot and two precise confirmed-erasure integration bodies.
CREATE TEMP TABLE rtn_energy_privacy_preimages ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p)catalog,pg_get_functiondef(p.oid)definition FROM pg_proc p
 WHERE p.oid IN('rtn_private.personal_counts(uuid)'::regprocedure,'rtn_private.erase_account_links(uuid,uuid)'::regprocedure);
DO $privacy_preflight$ DECLARE v_expected record;v_actual pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'RTN_ENERGY_PRIVACY_OWNER_REQUIRED';END IF;
 FOR v_expected IN SELECT * FROM(VALUES
  ('rtn_private.erase_account_links(uuid,uuid)','c14c8f225130771be018dde472b3fc3e','bbbc59fe1f435aa6b78d7c0eb6b55c82'),
  ('rtn_private.personal_counts(uuid)','534535647c3d38b76ebb03b7ace7b04b','6ad8423117210c3a99fc373f1b5e69aa')
 )x(signature,body_md5,definition_md5)LOOP
  SELECT * INTO STRICT v_actual FROM pg_proc WHERE oid=to_regprocedure(v_expected.signature);
  IF md5(v_actual.prosrc)IS DISTINCT FROM v_expected.body_md5 OR md5(pg_get_functiondef(v_actual.oid))IS DISTINCT FROM v_expected.definition_md5
   OR pg_get_userbyid(v_actual.proowner)<>'postgres'OR NOT v_actual.prosecdef
   OR v_actual.proacl::text IS DISTINCT FROM '{postgres=X/postgres}'
   OR v_actual.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
  THEN RAISE EXCEPTION 'RTN_ENERGY_PRIVACY_PREIMAGE_CHANGED:%',v_expected.signature;END IF;
 END LOOP;
 SELECT * INTO STRICT v_actual FROM pg_proc WHERE oid='rtn_private.erasure_allowed(uuid)'::regprocedure;
 IF md5(v_actual.prosrc)<>'81c83d480ee0ab24355c1c3e027c757a'
  OR md5(pg_get_functiondef(v_actual.oid))<>'e91a2babfcdad4f76548898f48be48b9'
  OR pg_get_userbyid(v_actual.proowner)<>'postgres'OR NOT v_actual.prosecdef OR v_actual.provolatile<>'v'
  OR v_actual.proacl::text IS DISTINCT FROM '{postgres=X/postgres}'
  OR v_actual.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
 THEN RAISE EXCEPTION 'RTN_ENERGY_CONFIRMED_ERASURE_AUTHORITY_CHANGED';END IF;
END;$privacy_preflight$;
-- OFFLINE DRAFT: private server parsing of an existing immutable ENERGY original.
-- No old function is replaced. Existing HTTP/manual2MB guards, checks/backoff,
-- cron, releases, keys, learner attempts and client-owned courses are unchanged.
CREATE TEMP TABLE rtn_pnorm_old_functions ON COMMIT DROP AS SELECT oid,to_jsonb(p)catalog FROM pg_proc p;
CREATE TEMP TABLE rtn_pnorm_old_relations ON COMMIT DROP AS
 SELECT c.oid,c.relowner,c.relacl,c.relkind,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private';
CREATE TEMP TABLE rtn_pnorm_old_policies ON COMMIT DROP AS SELECT oid,to_jsonb(p)catalog FROM pg_policy p;
CREATE TEMP TABLE rtn_pnorm_old_namespaces ON COMMIT DROP AS
 SELECT oid,nspowner,nspacl FROM pg_namespace WHERE nspname IN('rtn_private','public');
DO $preflight$ DECLARE v_proc pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' OR to_regclass('rtn_private.private_normalization_stages')IS NOT NULL
  OR to_regclass('rtn_private.private_normalization_chunks')IS NOT NULL
 THEN RAISE EXCEPTION 'RTN_PRIVATE_NORMALIZATION_REQUIRES_FRESH_OWNER_INSTALL';END IF;
 SELECT * INTO STRICT v_proc FROM pg_proc WHERE oid=to_regprocedure('rtn_private.normalize_revision(uuid,jsonb,jsonb,text)');
 IF md5(v_proc.prosrc)<>'9e7e59bf3619d2f81b0033d22469a287'
  OR md5(pg_get_functiondef(v_proc.oid))<>'e48cfae53d0aae829cbe1e157dd5c89b'
  OR pg_get_userbyid(v_proc.proowner)<>'postgres' OR NOT v_proc.prosecdef
  OR v_proc.proacl::text IS DISTINCT FROM '{postgres=X/postgres}'
 THEN RAISE EXCEPTION 'RTN_PRIVATE_NORMALIZATION_CORE_PREIMAGE_CHANGED';END IF;
 IF to_regprocedure('rtn_private.assert_manual_import_actor(uuid)')IS NULL
 THEN RAISE EXCEPTION 'RTN_PRIVATE_NORMALIZATION_MANUAL_ACTOR_GUARD_REQUIRED';END IF;
END;$preflight$;

CREATE TABLE rtn_private.private_normalization_stages(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,actor_uid uuid,actor_erased boolean NOT NULL DEFAULT false,
 source_id uuid NOT NULL REFERENCES rtn_private.sources(id),source_revision_id uuid NOT NULL REFERENCES rtn_private.source_revisions(id),
 expected_generation integer NOT NULL CHECK(expected_generation>0),source_sha256 text NOT NULL CHECK(source_sha256~'^[0-9a-f]{64}$'),
 parser_revision text NOT NULL CHECK(length(parser_revision)BETWEEN 10 AND 200),
 manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object'AND octet_length(manifest::text)<=65536),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256~'^[0-9a-f]{64}$'),request_sha256 text CHECK(request_sha256~'^[0-9a-f]{64}$'),
 bank_set_sha256 text NOT NULL CHECK(bank_set_sha256~'^[0-9a-f]{64}$'),
 status text NOT NULL DEFAULT 'building'CHECK(status IN('building','ready','committed','stale','aborted')),
 staged_jsonb_bytes integer NOT NULL DEFAULT 0 CHECK(staged_jsonb_bytes BETWEEN 0 AND 16777216),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '8 hours',error_code text,final_receipt jsonb,
 CHECK((status='committed')=(final_receipt IS NOT NULL)),
 CHECK((actor_uid IS NULL)=actor_erased AND(request_sha256 IS NULL)=actor_erased),
 CHECK(NOT actor_erased OR status NOT IN('building','ready')),
 CHECK(octet_length(manifest::text)+staged_jsonb_bytes<=16777216)
);
CREATE UNIQUE INDEX rtn_pnorm_one_active_source_generation ON rtn_private.private_normalization_stages(source_id,expected_generation)
 WHERE status IN('building','ready');
CREATE TABLE rtn_private.private_normalization_chunks(
 stage_id uuid NOT NULL REFERENCES rtn_private.private_normalization_stages(id),bank_code text NOT NULL,ordinal integer NOT NULL CHECK(ordinal BETWEEN 0 AND 31),
 raw_json text NOT NULL CHECK(octet_length(raw_json)BETWEEN 1 AND 1000000),sha256 text NOT NULL CHECK(sha256~'^[0-9a-f]{64}$'),
 questions jsonb NOT NULL CHECK(jsonb_typeof(questions)='array'),raw_bytes integer NOT NULL CHECK(raw_bytes BETWEEN 1 AND 1000000),
 jsonb_bytes integer NOT NULL CHECK(jsonb_bytes BETWEEN 1 AND 1500000),question_count integer NOT NULL CHECK(question_count BETWEEN 1 AND 10000),
 option_count integer NOT NULL CHECK(option_count>0),first_source_row integer NOT NULL,last_source_row integer NOT NULL,last_occupied_row integer NOT NULL,
 question_ids text[]NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(stage_id,bank_code,ordinal)
);
ALTER TABLE rtn_private.private_normalization_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE rtn_private.private_normalization_chunks ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER rtn_pnorm_chunks_frozen BEFORE UPDATE OR DELETE ON rtn_private.private_normalization_chunks
 FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER rtn_pnorm_chunks_no_truncate BEFORE TRUNCATE ON rtn_private.private_normalization_chunks
 FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER rtn_pnorm_stage_no_delete BEFORE DELETE ON rtn_private.private_normalization_stages
 FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER rtn_pnorm_stage_no_truncate BEFORE TRUNCATE ON rtn_private.private_normalization_stages
 FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();

CREATE FUNCTION rtn_private.allow_energy_intake_attribution_erasure(p_table text,p_old jsonb,p_new jsonb)RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_subject uuid;v_allowed text[];BEGIN
 IF p_table='private_normalization_stages'THEN
  v_subject:=(p_old->>'actor_uid')::uuid;
  v_allowed:=ARRAY['actor_uid','actor_erased','request_sha256','status','error_code'];
  IF p_new->>'actor_uid'IS NOT NULL OR p_new->'actor_erased'IS DISTINCT FROM'true'::jsonb OR p_new->>'request_sha256'IS NOT NULL
   OR p_new->>'status'IS DISTINCT FROM(CASE WHEN p_old->>'status'IN('building','ready')THEN'aborted'ELSE p_old->>'status'END)
   OR p_new->>'error_code'IS DISTINCT FROM(CASE WHEN p_old->>'status'IN('building','ready')THEN'rtn_private_normalization_actor_erased'ELSE p_old->>'error_code'END)
  THEN RETURN false;END IF;
 ELSIF p_table='scoped_pilot_access_events'THEN
  v_subject:=(p_old->>'actor_id')::uuid;v_allowed:=ARRAY['actor_id','actor_erased','request_sha256','reason','evidence'];
  IF p_new->>'actor_id'IS NOT NULL OR p_new->'actor_erased'IS DISTINCT FROM'true'::jsonb OR p_new->>'request_sha256'IS NOT NULL
   OR p_new->>'reason'IS DISTINCT FROM'Авторская атрибуция удалена по подтверждённому запросу.'
   OR p_new->'evidence'IS DISTINCT FROM'{"redacted":true,"basis":"confirmed_account_erasure"}'::jsonb
  THEN RETURN false;END IF;
 ELSE RETURN false;END IF;
 RETURN v_subject IS NOT NULL AND p_old->'actor_erased'='false'::jsonb
  AND rtn_private.erasure_allowed(v_subject)AND p_old-v_allowed=p_new-v_allowed;
END;$fn$;

CREATE FUNCTION rtn_private.guard_private_normalization_stage()RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF rtn_private.allow_energy_intake_attribution_erasure(TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW))THEN RETURN NEW;END IF;
 IF OLD.status IN('committed','stale','aborted')
  OR(to_jsonb(OLD)-ARRAY['status','staged_jsonb_bytes','updated_at','error_code','final_receipt'])
    IS DISTINCT FROM(to_jsonb(NEW)-ARRAY['status','staged_jsonb_bytes','updated_at','error_code','final_receipt'])
  OR NEW.staged_jsonb_bytes<OLD.staged_jsonb_bytes
  OR(OLD.status='ready'AND NEW.status='building')
 THEN RAISE EXCEPTION 'rtn_private_normalization_stage_immutable' USING ERRCODE='22023';END IF;
 RETURN NEW;
END;$fn$;
CREATE TRIGGER rtn_pnorm_stage_immutable_fields BEFORE UPDATE ON rtn_private.private_normalization_stages
 FOR EACH ROW EXECUTE FUNCTION rtn_private.guard_private_normalization_stage();

CREATE FUNCTION rtn_private.private_normalization_descriptor(p_revision uuid)RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $fn$
DECLARE v_source rtn_private.sources;v_revision rtn_private.source_revisions;v_banks jsonb;v_existing jsonb;v_object jsonb;v_private boolean:=false;BEGIN
 SELECT * INTO v_revision FROM rtn_private.source_revisions WHERE id=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_private_normalization_original_unavailable' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT v_source FROM rtn_private.sources WHERE id=v_revision.source_id;
 IF v_source.code<>'rtn-energy-supervision-public'OR v_source.parser<>'energy-xlsx'OR v_source.sheet IS NOT NULL
  OR v_revision.media_type<>'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  OR v_revision.byte_size NOT BETWEEN 1 AND 16777216
  OR v_revision.original_path IS DISTINCT FROM v_source.id::text||'/'||v_revision.sha256||'.xlsx'
 THEN RAISE EXCEPTION 'rtn_private_normalization_source_out_of_scope' USING ERRCODE='22023';END IF;
 SELECT jsonb_agg(jsonb_build_object('bank_id',b.id,'code',b.code,'sheet',x.sheet,'title',b.title,'domain',b.domain)ORDER BY b.code)
 INTO v_banks FROM rtn_private.banks b JOIN(VALUES('ENERGY-I','I'),('ENERGY-II','II'),('ENERGY-III','III'),('ENERGY-IV','IV'),
  ('ENERGY-V','V'),('ENERGY-V (непром. потребители)','V (непром. потребители)'),('ENERGY-VI','VI'))x(code,sheet)ON x.code=b.code
 WHERE b.source_id=v_source.id AND b.parent_bank_id IS NULL;
 IF coalesce(jsonb_array_length(v_banks),0)<>7
  OR(SELECT count(*)FROM rtn_private.banks WHERE source_id=v_source.id AND parent_bank_id IS NULL)<>7
 THEN RAISE EXCEPTION 'rtn_private_normalization_complete_bank_set_required' USING ERRCODE='22023';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('bank_id',b.id,'code',b.code,'bank_revision_id',r.id,
  'normalization_version',r.normalization_version,'normalized_sha256',r.normalized_sha256,'question_count',r.question_count)ORDER BY b.code),'[]'::jsonb)
 INTO v_existing FROM rtn_private.banks b JOIN LATERAL(SELECT * FROM rtn_private.bank_revisions br
  WHERE br.bank_id=b.id AND br.source_revision_id=p_revision ORDER BY br.normalization_version DESC,br.id LIMIT 1)r ON true
 WHERE b.source_id=v_source.id AND b.parent_bank_id IS NULL;
 SELECT o.metadata INTO v_object FROM storage.objects o JOIN storage.buckets bucket ON bucket.id=o.bucket_id
 WHERE o.bucket_id='rtn-sources'AND o.name=v_revision.original_path AND bucket.public IS FALSE;
 v_private:=FOUND;
 IF v_private AND v_object?'size' THEN
  IF coalesce(v_object->>'size','')!~'^[0-9]{1,10}$'THEN v_private:=false;
  ELSIF(v_object->>'size')::bigint<>v_revision.byte_size THEN v_private:=false;END IF;
 END IF;
 IF v_private AND v_object?'mimetype'AND v_object->>'mimetype'IS DISTINCT FROM v_revision.media_type THEN v_private:=false;END IF;
 RETURN jsonb_build_object('source_id',v_source.id,'source_revision_id',v_revision.id,'source_generation',v_source.source_generation,
  'sha256',v_revision.sha256,'byte_size',v_revision.byte_size,'media_type',v_revision.media_type,'original_path',v_revision.original_path,
  'bucket','rtn-sources','parser',v_source.parser,'source_sheet',v_source.sheet,'original_captured_at',v_revision.captured_at,
  'active',v_source.active,'currentness',v_source.active AND v_source.last_sha256=v_revision.sha256,
  'private_original_available',v_private,'source_busy',EXISTS(SELECT 1 FROM rtn_private.check_runs c WHERE c.source_id=v_source.id
   AND c.status='running'AND c.lease_expires_at>clock_timestamp()),
  'registered_banks',v_banks,'registered_bank_set_sha256',encode(sha256(convert_to(v_banks::text,'UTF8')),'hex'),
  'existing_normalizations',v_existing,'normalization_required',jsonb_array_length(v_existing)<7);
END;$fn$;

CREATE FUNCTION rtn_private.lock_private_normalization_context(p_actor uuid,p_revision uuid)RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,public AS $fn$
DECLARE v_source uuid;BEGIN
 PERFORM rtn_private.assert_service();
 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text,42007));
 PERFORM rtn_private.assert_manual_import_actor(p_actor);
 SELECT source_id INTO v_source FROM rtn_private.source_revisions WHERE id=p_revision;
 IF v_source IS NULL THEN RAISE EXCEPTION 'rtn_private_normalization_original_unavailable' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn:source:'||v_source::text,20261114));
 PERFORM 1 FROM rtn_private.sources WHERE id=v_source FOR UPDATE;
 PERFORM 1 FROM rtn_private.source_revisions WHERE id=p_revision FOR UPDATE;
 PERFORM rtn_private.assert_manual_import_actor(p_actor);
 RETURN rtn_private.private_normalization_descriptor(p_revision);
END;$fn$;

CREATE FUNCTION rtn_private.private_normalization_response(p_stage uuid,p_descriptor jsonb,p_replayed boolean DEFAULT false,p_error text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('capability',jsonb_build_object('version','rtn-private-normalization-v1','max_stage_bytes',16777216,
  'max_chunks',32,'chunk_bytes',1000000,'chunk_jsonb_bytes',1500000,'manifest_bytes',65536,'expiry_seconds',28800),
 'descriptor',p_descriptor,'replayed',p_replayed,'error_code',coalesce(p_error,s.error_code),
 'stage',CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('stage_id',s.id,'request_id',s.request_id,'source_id',s.source_id,
  'source_revision_id',s.source_revision_id,'expected_generation',s.expected_generation,'sha256',s.source_sha256,
  'parser_revision',s.parser_revision,'manifest_sha256',s.manifest_sha256,'status',s.status,'created_at',s.created_at,
  'updated_at',s.updated_at,'expires_at',s.expires_at,'still_current',coalesce((p_descriptor->>'currentness')::boolean,false)
   AND(p_descriptor->>'source_generation')::integer=s.expected_generation AND p_descriptor->>'sha256'=s.source_sha256,
  'counts',jsonb_build_object('expected_chunks',(s.manifest->>'chunk_count')::integer,
   'received_chunks',(SELECT count(*)FROM rtn_private.private_normalization_chunks c WHERE c.stage_id=s.id),
   'expected_questions',(s.manifest->>'question_count')::integer,
   'received_questions',(SELECT coalesce(sum(question_count),0)FROM rtn_private.private_normalization_chunks c WHERE c.stage_id=s.id),
   'expected_options',(s.manifest->>'option_count')::integer,
   'received_options',(SELECT coalesce(sum(option_count),0)FROM rtn_private.private_normalization_chunks c WHERE c.stage_id=s.id),
   'jsonb_bytes',octet_length(s.manifest::text)+s.staged_jsonb_bytes),
  'accepted_chunks',(SELECT coalesce(jsonb_agg(jsonb_build_object('bank_code',c.bank_code,'ordinal',c.ordinal,'sha256',c.sha256,
   'raw_bytes',c.raw_bytes,'jsonb_bytes',c.jsonb_bytes,'question_count',c.question_count,'option_count',c.option_count,
   'first_source_row',c.first_source_row,'last_source_row',c.last_source_row)ORDER BY c.bank_code,c.ordinal),'[]'::jsonb)
   FROM rtn_private.private_normalization_chunks c WHERE c.stage_id=s.id),
  'final_receipt',s.final_receipt,'error_code',s.error_code)END)
 FROM(SELECT 1)one LEFT JOIN rtn_private.private_normalization_stages s ON s.id=p_stage
$fn$;

CREATE FUNCTION rtn_private.private_normalization_touch(p_stage uuid,p_descriptor jsonb)RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,public AS $fn$
DECLARE v_stage rtn_private.private_normalization_stages;v_reason text;BEGIN
 SELECT * INTO STRICT v_stage FROM rtn_private.private_normalization_stages WHERE id=p_stage FOR UPDATE;
 IF v_stage.status NOT IN('building','ready')THEN RETURN false;END IF;
 IF v_stage.expires_at<=clock_timestamp()THEN v_reason:='rtn_private_normalization_expired';
 ELSIF NOT coalesce((p_descriptor->>'currentness')::boolean,false)
  OR NOT coalesce((p_descriptor->>'private_original_available')::boolean,false)
  OR(p_descriptor->>'source_generation')::integer<>v_stage.expected_generation
  OR p_descriptor->>'sha256'IS DISTINCT FROM v_stage.source_sha256
  OR p_descriptor->>'registered_bank_set_sha256'IS DISTINCT FROM v_stage.bank_set_sha256
 THEN v_reason:='rtn_private_normalization_source_stale';END IF;
 IF v_reason IS NOT NULL THEN
  UPDATE rtn_private.private_normalization_stages SET status=CASE WHEN v_reason='rtn_private_normalization_expired'THEN'aborted'ELSE'stale'END,
   error_code=v_reason,updated_at=clock_timestamp()WHERE id=p_stage;
  RETURN false;
 END IF;RETURN true;
END;$fn$;

CREATE FUNCTION rtn_private.validate_private_normalization_manifest(p_manifest jsonb,p_descriptor jsonb)RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE v_bank jsonb;v_registered jsonb;v_chunk jsonb;v_seen text[]:=ARRAY[]::text[];v_questions integer:=0;v_options integer:=0;
 v_chunks integer:=0;v_bq integer;v_bo integer;v_ordinal integer;v_previous_row integer;v_pair record;BEGIN
 IF jsonb_typeof(p_manifest)IS DISTINCT FROM'object'OR octet_length(p_manifest::text)>65536
  OR(SELECT array_agg(k ORDER BY k)FROM jsonb_object_keys(p_manifest)k)
    IS DISTINCT FROM ARRAY['banks','chunk_count','option_count','parser_revision','question_count','source_sha256','version']
  OR p_manifest->>'version'IS DISTINCT FROM'rtn-private-normalization-v1'
  OR p_manifest->>'source_sha256'IS DISTINCT FROM p_descriptor->>'sha256'
  OR jsonb_typeof(p_manifest->'parser_revision')IS DISTINCT FROM'string'
  OR length(coalesce(p_manifest->>'parser_revision',''))NOT BETWEEN 10 AND 200
  OR length(btrim(p_manifest->>'parser_revision'))<10
  OR p_manifest->>'parser_revision'~'[[:cntrl:]]'
  OR jsonb_typeof(p_manifest->'banks')IS DISTINCT FROM'array'OR jsonb_array_length(p_manifest->'banks')<>7
 THEN RAISE EXCEPTION 'rtn_private_normalization_invalid_manifest' USING ERRCODE='22023';END IF;
 FOR v_pair IN SELECT * FROM(VALUES('question_count',70000),('option_count',2100000),('chunk_count',32))x(k,upper_bound)LOOP
  IF jsonb_typeof(p_manifest->v_pair.k)IS DISTINCT FROM'number'OR coalesce(p_manifest->>v_pair.k,'')!~'^[1-9][0-9]{0,6}$'
  THEN RAISE EXCEPTION 'rtn_private_normalization_invalid_manifest_counts' USING ERRCODE='22023';END IF;
  IF(p_manifest->>v_pair.k)::integer>v_pair.upper_bound THEN RAISE EXCEPTION 'rtn_private_normalization_manifest_bounds' USING ERRCODE='22023';END IF;
 END LOOP;
 FOR v_bank IN SELECT value FROM jsonb_array_elements(p_manifest->'banks')LOOP
  IF jsonb_typeof(v_bank)IS DISTINCT FROM'object'
   OR(SELECT array_agg(k ORDER BY k)FROM jsonb_object_keys(v_bank)k)IS DISTINCT FROM
    ARRAY['bank_id','chunks','code','domain','option_count','question_count','question_ids_sha256','sheet','title']
   OR jsonb_typeof(v_bank->'code')IS DISTINCT FROM'string'OR v_bank->>'code'=ANY(v_seen)
   OR jsonb_typeof(v_bank->'bank_id')IS DISTINCT FROM'string'
   OR jsonb_typeof(v_bank->'sheet')IS DISTINCT FROM'string'
   OR jsonb_typeof(v_bank->'domain')IS DISTINCT FROM'string'
   OR jsonb_typeof(v_bank->'title')IS DISTINCT FROM'string'OR length(coalesce(v_bank->>'title',''))NOT BETWEEN 1 AND 1000
   OR jsonb_typeof(v_bank->'question_count')IS DISTINCT FROM'number'OR jsonb_typeof(v_bank->'option_count')IS DISTINCT FROM'number'
   OR jsonb_typeof(v_bank->'question_ids_sha256')IS DISTINCT FROM'string'
   OR coalesce(v_bank->>'question_ids_sha256','')!~'^[0-9a-f]{64}$'
   OR jsonb_typeof(v_bank->'chunks')IS DISTINCT FROM'array'OR jsonb_array_length(v_bank->'chunks')NOT BETWEEN 1 AND 32
  THEN RAISE EXCEPTION 'rtn_private_normalization_invalid_bank_manifest' USING ERRCODE='22023';END IF;
  SELECT x INTO v_registered FROM jsonb_array_elements(p_descriptor->'registered_banks')x WHERE x->>'code'=v_bank->>'code';
  IF v_registered IS NULL OR v_registered->>'bank_id'IS DISTINCT FROM v_bank->>'bank_id'
   OR v_registered->>'sheet'IS DISTINCT FROM v_bank->>'sheet'OR v_registered->>'domain'IS DISTINCT FROM v_bank->>'domain'
  THEN RAISE EXCEPTION 'rtn_private_normalization_bank_set_mismatch' USING ERRCODE='22023';END IF;
  v_seen:=array_append(v_seen,v_bank->>'code');v_bq:=0;v_bo:=0;v_ordinal:=0;v_previous_row:=0;
  FOR v_chunk IN SELECT value FROM jsonb_array_elements(v_bank->'chunks')LOOP
   IF jsonb_typeof(v_chunk)IS DISTINCT FROM'object'OR(SELECT array_agg(k ORDER BY k)FROM jsonb_object_keys(v_chunk)k)
     IS DISTINCT FROM ARRAY['first_source_row','last_source_row','option_count','ordinal','question_count','raw_bytes','sha256']
    OR coalesce(v_chunk->>'sha256','')!~'^[0-9a-f]{64}$'
   THEN RAISE EXCEPTION 'rtn_private_normalization_invalid_chunk_manifest' USING ERRCODE='22023';END IF;
   FOR v_pair IN SELECT * FROM(VALUES('first_source_row',1000000),('last_source_row',1000000),('option_count',300000),
      ('ordinal',31),('question_count',10000),('raw_bytes',1000000))x(k,upper_bound)LOOP
    IF jsonb_typeof(v_chunk->v_pair.k)IS DISTINCT FROM'number'OR coalesce(v_chunk->>v_pair.k,'')!~'^(0|[1-9][0-9]{0,6})$'
    THEN RAISE EXCEPTION 'rtn_private_normalization_invalid_chunk_counts' USING ERRCODE='22023';END IF;
    IF(v_chunk->>v_pair.k)::integer>v_pair.upper_bound OR(v_pair.k<>'ordinal'AND(v_chunk->>v_pair.k)::integer=0)
    THEN RAISE EXCEPTION 'rtn_private_normalization_chunk_bounds' USING ERRCODE='22023';END IF;
   END LOOP;
   IF(v_chunk->>'ordinal')::integer<>v_ordinal OR(v_chunk->>'first_source_row')::integer<=v_previous_row
    OR(v_chunk->>'last_source_row')::integer<(v_chunk->>'first_source_row')::integer
   THEN RAISE EXCEPTION 'rtn_private_normalization_chunk_order' USING ERRCODE='22023';END IF;
   v_previous_row:=(v_chunk->>'last_source_row')::integer;v_ordinal:=v_ordinal+1;
   v_bq:=v_bq+(v_chunk->>'question_count')::integer;v_bo:=v_bo+(v_chunk->>'option_count')::integer;
  END LOOP;
  IF v_bank->>'question_count'IS DISTINCT FROM v_bq::text OR v_bank->>'option_count'IS DISTINCT FROM v_bo::text OR v_bq>10000
  THEN RAISE EXCEPTION 'rtn_private_normalization_bank_count_mismatch' USING ERRCODE='22023';END IF;
  IF p_descriptor->>'sha256'='d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db'
   AND NOT EXISTS(SELECT 1 FROM(VALUES('ENERGY-I',569,2090),('ENERGY-II',841,3167),('ENERGY-III',276,865),('ENERGY-IV',276,865),
    ('ENERGY-V',701,2587),('ENERGY-V (непром. потребители)',81,292),('ENERGY-VI',452,1659))x(code,q,o)
    WHERE x.code=v_bank->>'code'AND x.q=v_bq AND x.o=v_bo)
  THEN RAISE EXCEPTION 'rtn_private_normalization_current_fixture_count_mismatch' USING ERRCODE='22023';END IF;
  v_questions:=v_questions+v_bq;v_options:=v_options+v_bo;v_chunks:=v_chunks+v_ordinal;
 END LOOP;
 IF v_questions::text IS DISTINCT FROM p_manifest->>'question_count'OR v_options::text IS DISTINCT FROM p_manifest->>'option_count'
  OR v_chunks::text IS DISTINCT FROM p_manifest->>'chunk_count'OR v_chunks>32
 THEN RAISE EXCEPTION 'rtn_private_normalization_total_count_mismatch' USING ERRCODE='22023';END IF;
END;$fn$;

CREATE FUNCTION rtn_private.parse_private_normalization_chunk(p_raw text)RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE v_stripped text;v_match text[];v_token text;v_exponent text;v_exp integer;v_budget bigint;v_json jsonb;BEGIN
 IF p_raw IS NULL OR octet_length(p_raw)NOT BETWEEN 1 AND 1000000
 THEN RAISE EXCEPTION 'rtn_private_normalization_chunk_raw_bounds' USING ERRCODE='22023';END IF;
 -- Estimate numeric expansion BEFORE constructing JSONB. Quoted JSON strings
 -- are removed so citation/number text is never interpreted as a numeric token.
 v_stripped:=regexp_replace(p_raw,$json_string$"(?:[^"\\]|\\.)*"$json_string$,'""','g');
 v_budget:=octet_length(p_raw)+(length(v_stripped)-length(replace(replace(v_stripped,',',''),':','')));
 FOR v_match IN SELECT regexp_matches(v_stripped,'-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?','g')LOOP
  v_token:=v_match[1];
  IF length(v_token)>128 THEN RAISE EXCEPTION 'rtn_private_normalization_numeric_bounds' USING ERRCODE='22023';END IF;
  v_exponent:=substring(v_token FROM '[eE]([+-]?[0-9]+)$');
  IF v_exponent IS NOT NULL THEN
   IF length(regexp_replace(v_exponent,'^[+-]',''))>6 THEN RAISE EXCEPTION 'rtn_private_normalization_numeric_bounds' USING ERRCODE='22023';END IF;
   v_exp:=v_exponent::integer;
   v_budget:=v_budget+greatest(abs(v_exp)+length(split_part(lower(v_token),'e',1))+3-length(v_token),0);
  END IF;
  IF v_budget>1500000 THEN RAISE EXCEPTION 'rtn_private_normalization_numeric_expansion_bounds' USING ERRCODE='22023';END IF;
 END LOOP;
 v_json:=p_raw::jsonb;
 IF jsonb_typeof(v_json)IS DISTINCT FROM'array'OR octet_length(v_json::text)>1500000
  OR NOT rtn_private.valid_questions(v_json,false)
 THEN RAISE EXCEPTION 'rtn_private_normalization_invalid_questions' USING ERRCODE='22023';END IF;
 RETURN v_json;
END;$fn$;

CREATE FUNCTION rtn_private.inspect_private_energy_chunk(p_questions jsonb,p_sheet text,p_sha text)RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE v_q jsonb;v_o jsonb;v_row integer;v_orow integer;v_last integer:=0;v_first integer;v_lastq integer;v_options integer:=0;v_ids text[]:=ARRAY[]::text[];v_expected text;BEGIN
 FOR v_q IN SELECT value FROM jsonb_array_elements(p_questions)LOOP
  IF jsonb_typeof(v_q->'source')IS DISTINCT FROM'object'OR v_q#>>'{source,sheet}'IS DISTINCT FROM p_sheet
   OR v_q#>>'{source,workbook_sha256}'IS DISTINCT FROM p_sha OR coalesce(v_q#>>'{source,row}','')!~'^[1-9][0-9]{0,5}$'
   OR v_q?|ARRAY['correct_option_ids','correct_answer','answer','is_correct','key','evidence','reviewed_display_text','display_review','training_context','context_review']
  THEN RAISE EXCEPTION 'rtn_private_normalization_question_source_mismatch' USING ERRCODE='22023';END IF;
  v_row:=(v_q#>>'{source,row}')::integer;
  v_expected:=encode(sha256(convert_to('['||to_json(p_sha)::text||','||to_json(p_sheet)::text||','||v_row::text||',"question"]','UTF8')),'hex');
  IF v_q->>'id'IS DISTINCT FROM v_expected OR v_q#>>'{source,cell}'IS DISTINCT FROM'B'||v_row::text OR v_row<=v_last
  THEN RAISE EXCEPTION 'rtn_private_normalization_question_id_or_order' USING ERRCODE='22023';END IF;
  IF v_first IS NULL THEN v_first:=v_row;END IF;v_lastq:=v_row;v_last:=v_row;v_ids:=array_append(v_ids,v_q->>'id');
  FOR v_o IN SELECT value FROM jsonb_array_elements(v_q->'options')LOOP
   IF jsonb_typeof(v_o->'source')IS DISTINCT FROM'object'OR v_o#>>'{source,sheet}'IS DISTINCT FROM p_sheet
    OR v_o#>>'{source,workbook_sha256}'IS DISTINCT FROM p_sha OR coalesce(v_o#>>'{source,row}','')!~'^[1-9][0-9]{0,5}$'
    OR v_o?|ARRAY['correct_option_ids','correct_answer','answer','is_correct','key','evidence']
   THEN RAISE EXCEPTION 'rtn_private_normalization_option_source_mismatch' USING ERRCODE='22023';END IF;
   v_orow:=(v_o#>>'{source,row}')::integer;
   v_expected:=encode(sha256(convert_to('['||to_json(p_sha)::text||','||to_json(p_sheet)::text||','||v_orow::text||',"option"]','UTF8')),'hex');
   IF v_o->>'id'IS DISTINCT FROM v_expected OR v_o#>>'{source,cell}'IS DISTINCT FROM'B'||v_orow::text OR v_orow<=v_last
   THEN RAISE EXCEPTION 'rtn_private_normalization_option_id_or_order' USING ERRCODE='22023';END IF;
   v_last:=v_orow;v_options:=v_options+1;
  END LOOP;
 END LOOP;
 RETURN jsonb_build_object('question_count',jsonb_array_length(p_questions),'option_count',v_options,
  'first_source_row',v_first,'last_source_row',v_lastq,'last_occupied_row',v_last,'question_ids',to_jsonb(v_ids));
END;$fn$;

CREATE FUNCTION public.get_rtn_private_normalization_status(p_actor_uid uuid,p_source_revision_id uuid,p_request_id uuid DEFAULT NULL,p_stage_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_descriptor jsonb;v_stage rtn_private.private_normalization_stages;BEGIN
 v_descriptor:=rtn_private.lock_private_normalization_context(p_actor_uid,p_source_revision_id);
 IF p_stage_id IS NOT NULL THEN
  SELECT * INTO v_stage FROM rtn_private.private_normalization_stages WHERE id=p_stage_id AND actor_uid=p_actor_uid
   AND source_revision_id=p_source_revision_id AND(p_request_id IS NULL OR request_id=p_request_id)FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'rtn_private_normalization_stage_unavailable' USING ERRCODE='42501';END IF;
 ELSIF p_request_id IS NOT NULL THEN
  SELECT * INTO v_stage FROM rtn_private.private_normalization_stages WHERE request_id=p_request_id AND actor_uid=p_actor_uid
   AND source_revision_id=p_source_revision_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'rtn_private_normalization_stage_unavailable' USING ERRCODE='42501';END IF;
 ELSE
  SELECT * INTO v_stage FROM rtn_private.private_normalization_stages WHERE actor_uid=p_actor_uid AND source_revision_id=p_source_revision_id
   ORDER BY(status IN('building','ready'))DESC,created_at DESC,id DESC LIMIT 1 FOR UPDATE;
 END IF;
 IF v_stage.id IS NOT NULL THEN PERFORM rtn_private.private_normalization_touch(v_stage.id,v_descriptor);END IF;
 RETURN rtn_private.private_normalization_response(v_stage.id,v_descriptor,false);
END;$fn$;

CREATE FUNCTION public.begin_rtn_private_normalization(p_actor_uid uuid,p_request_id uuid,p_source_revision_id uuid,
 p_expected_generation integer,p_expected_sha256 text,p_manifest jsonb)RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_descriptor jsonb;v_stage rtn_private.private_normalization_stages;v_other rtn_private.private_normalization_stages;
 v_manifest_sha text;v_fingerprint text;v_id uuid;BEGIN
 v_descriptor:=rtn_private.lock_private_normalization_context(p_actor_uid,p_source_revision_id);
 IF p_request_id IS NULL OR p_expected_generation IS NULL OR p_expected_generation<=0
  OR p_expected_sha256 IS DISTINCT FROM v_descriptor->>'sha256'
 THEN RAISE EXCEPTION 'rtn_private_normalization_invalid_begin' USING ERRCODE='22023';END IF;
 PERFORM rtn_private.validate_private_normalization_manifest(p_manifest,v_descriptor);
 v_manifest_sha:=encode(sha256(convert_to(p_manifest::text,'UTF8')),'hex');
 v_fingerprint:=encode(sha256(convert_to(jsonb_build_object('actor',p_actor_uid,'request',p_request_id,'revision',p_source_revision_id,
  'generation',p_expected_generation,'sha256',p_expected_sha256,'manifest',p_manifest)::text,'UTF8')),'hex');
 SELECT * INTO v_stage FROM rtn_private.private_normalization_stages WHERE request_id=p_request_id FOR UPDATE;
 IF FOUND THEN
  IF v_stage.actor_uid IS DISTINCT FROM p_actor_uid OR v_stage.request_sha256 IS DISTINCT FROM v_fingerprint
  THEN RAISE EXCEPTION 'rtn_private_normalization_request_conflict' USING ERRCODE='40001';END IF;
  PERFORM rtn_private.private_normalization_touch(v_stage.id,v_descriptor);
  RETURN rtn_private.private_normalization_response(v_stage.id,v_descriptor,true);
 END IF;
 IF NOT coalesce((v_descriptor->>'currentness')::boolean,false)OR NOT coalesce((v_descriptor->>'private_original_available')::boolean,false)
  OR p_expected_generation<>(v_descriptor->>'source_generation')::integer
 THEN RAISE EXCEPTION 'rtn_private_normalization_current_original_required' USING ERRCODE='40001';END IF;
 IF(v_descriptor->>'source_busy')::boolean THEN RETURN rtn_private.private_normalization_response(NULL,v_descriptor,false,'rtn_private_normalization_source_busy');END IF;
 IF jsonb_array_length(v_descriptor->'existing_normalizations')>0
 THEN RAISE EXCEPTION 'rtn_private_normalization_existing_revision_requires_review' USING ERRCODE='40001';END IF;
 SELECT * INTO v_other FROM rtn_private.private_normalization_stages WHERE source_id=(v_descriptor->>'source_id')::uuid
  AND expected_generation=p_expected_generation AND status IN('building','ready')FOR UPDATE;
 IF FOUND THEN
  IF rtn_private.private_normalization_touch(v_other.id,v_descriptor)
  THEN RAISE EXCEPTION 'rtn_private_normalization_source_busy' USING ERRCODE='40001';END IF;
 END IF;
 INSERT INTO rtn_private.private_normalization_stages(request_id,actor_uid,source_id,source_revision_id,expected_generation,source_sha256,
  parser_revision,manifest,manifest_sha256,request_sha256,bank_set_sha256)
 VALUES(p_request_id,p_actor_uid,(v_descriptor->>'source_id')::uuid,p_source_revision_id,p_expected_generation,p_expected_sha256,
  p_manifest->>'parser_revision',p_manifest,v_manifest_sha,v_fingerprint,v_descriptor->>'registered_bank_set_sha256')RETURNING id INTO v_id;
 RETURN rtn_private.private_normalization_response(v_id,v_descriptor,false);
END;$fn$;

CREATE FUNCTION public.stage_rtn_private_normalization_chunk(p_actor_uid uuid,p_stage_id uuid,p_parser_revision text,p_manifest_sha256 text,
 p_bank_code text,p_chunk_ordinal integer,p_chunk_json text,p_chunk_sha256 text)RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_stage rtn_private.private_normalization_stages;v_descriptor jsonb;v_prior rtn_private.private_normalization_chunks;
 v_bank jsonb;v_expected jsonb;v_questions jsonb;v_info jsonb;v_bytes integer;v_ids text[];v_received integer;BEGIN
 PERFORM rtn_private.assert_manual_import_actor(p_actor_uid);
 SELECT * INTO v_stage FROM rtn_private.private_normalization_stages WHERE id=p_stage_id AND actor_uid=p_actor_uid;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_private_normalization_stage_unavailable' USING ERRCODE='42501';END IF;
 v_descriptor:=rtn_private.lock_private_normalization_context(p_actor_uid,v_stage.source_revision_id);
 SELECT * INTO STRICT v_stage FROM rtn_private.private_normalization_stages WHERE id=p_stage_id FOR UPDATE;
 IF v_stage.parser_revision IS DISTINCT FROM p_parser_revision OR v_stage.manifest_sha256 IS DISTINCT FROM p_manifest_sha256
 THEN RAISE EXCEPTION 'rtn_private_normalization_parser_or_manifest_conflict' USING ERRCODE='40001';END IF;
 SELECT x INTO v_bank FROM jsonb_array_elements(v_stage.manifest->'banks')x WHERE x->>'code'=p_bank_code;
 IF v_bank IS NULL OR p_chunk_ordinal IS NULL OR p_chunk_ordinal NOT BETWEEN 0 AND 31 THEN RAISE EXCEPTION 'rtn_private_normalization_unknown_chunk' USING ERRCODE='22023';END IF;
 v_expected:=v_bank->'chunks'->p_chunk_ordinal;
 IF v_expected IS NULL OR p_chunk_json IS NULL OR octet_length(p_chunk_json)NOT BETWEEN 1 AND 1000000
  OR octet_length(p_chunk_json)<>(v_expected->>'raw_bytes')::integer
  OR p_chunk_sha256 IS DISTINCT FROM v_expected->>'sha256'
  OR encode(sha256(convert_to(p_chunk_json,'UTF8')),'hex')IS DISTINCT FROM p_chunk_sha256
 THEN RAISE EXCEPTION 'rtn_private_normalization_chunk_digest_conflict' USING ERRCODE='22023';END IF;
 SELECT * INTO v_prior FROM rtn_private.private_normalization_chunks WHERE stage_id=p_stage_id AND bank_code=p_bank_code AND ordinal=p_chunk_ordinal;
 IF FOUND THEN
  IF v_prior.raw_json IS DISTINCT FROM p_chunk_json OR v_prior.sha256 IS DISTINCT FROM p_chunk_sha256
  THEN RAISE EXCEPTION 'rtn_private_normalization_chunk_replay_conflict' USING ERRCODE='40001';END IF;
  PERFORM rtn_private.private_normalization_touch(p_stage_id,v_descriptor);
  RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,true);
 END IF;
 IF NOT rtn_private.private_normalization_touch(p_stage_id,v_descriptor)THEN RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false);END IF;
 IF(v_descriptor->>'source_busy')::boolean THEN RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false,'rtn_private_normalization_source_busy');END IF;
 v_questions:=rtn_private.parse_private_normalization_chunk(p_chunk_json);
 v_info:=rtn_private.inspect_private_energy_chunk(v_questions,v_bank->>'sheet',v_stage.source_sha256);v_bytes:=octet_length(v_questions::text);
 IF v_info->>'question_count'IS DISTINCT FROM v_expected->>'question_count'OR v_info->>'option_count'IS DISTINCT FROM v_expected->>'option_count'
  OR v_info->>'first_source_row'IS DISTINCT FROM v_expected->>'first_source_row'OR v_info->>'last_source_row'IS DISTINCT FROM v_expected->>'last_source_row'
 THEN RAISE EXCEPTION 'rtn_private_normalization_chunk_count_or_row_mismatch' USING ERRCODE='22023';END IF;
 SELECT array_agg(value ORDER BY ord)INTO v_ids FROM jsonb_array_elements_text(v_info->'question_ids')WITH ORDINALITY x(value,ord);
 IF EXISTS(SELECT 1 FROM rtn_private.private_normalization_chunks c WHERE c.stage_id=p_stage_id AND c.bank_code=p_bank_code
  AND(c.question_ids&&v_ids OR(c.ordinal<p_chunk_ordinal AND c.last_occupied_row>=(v_info->>'first_source_row')::integer)
    OR(c.ordinal>p_chunk_ordinal AND c.first_source_row<=(v_info->>'last_occupied_row')::integer)))
 THEN RAISE EXCEPTION 'rtn_private_normalization_duplicate_id_or_source_order' USING ERRCODE='22023';END IF;
 IF octet_length(v_stage.manifest::text)+v_stage.staged_jsonb_bytes+v_bytes>16777216
 THEN UPDATE rtn_private.private_normalization_stages SET status='aborted',error_code='rtn_private_normalization_stage_bytes_exceeded',updated_at=clock_timestamp()WHERE id=p_stage_id;
  RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false);END IF;
 INSERT INTO rtn_private.private_normalization_chunks(stage_id,bank_code,ordinal,raw_json,sha256,questions,raw_bytes,jsonb_bytes,
  question_count,option_count,first_source_row,last_source_row,last_occupied_row,question_ids)
 VALUES(p_stage_id,p_bank_code,p_chunk_ordinal,p_chunk_json,p_chunk_sha256,v_questions,octet_length(p_chunk_json),v_bytes,
  (v_info->>'question_count')::integer,(v_info->>'option_count')::integer,(v_info->>'first_source_row')::integer,
  (v_info->>'last_source_row')::integer,(v_info->>'last_occupied_row')::integer,v_ids);
 SELECT count(*)INTO v_received FROM rtn_private.private_normalization_chunks WHERE stage_id=p_stage_id;
 UPDATE rtn_private.private_normalization_stages SET staged_jsonb_bytes=staged_jsonb_bytes+v_bytes,
  status=CASE WHEN v_received=(manifest->>'chunk_count')::integer THEN'ready'ELSE'building'END,updated_at=clock_timestamp()WHERE id=p_stage_id;
 RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false);
END;$fn$;

CREATE FUNCTION public.finalize_rtn_private_normalization(p_actor_uid uuid,p_stage_id uuid,p_parser_revision text,p_manifest_sha256 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_stage rtn_private.private_normalization_stages;v_descriptor jsonb;v_bank jsonb;v_expected_chunk jsonb;
 v_chunk rtn_private.private_normalization_chunks;v_info jsonb;v_questions jsonb;v_banks jsonb:='[]';v_actual_bytes integer:=0;
 v_qcount integer;v_ocount integer;v_idsha text;v_ids jsonb;v_receipt jsonb;v_revisions jsonb;BEGIN
 PERFORM rtn_private.assert_manual_import_actor(p_actor_uid);
 SELECT * INTO v_stage FROM rtn_private.private_normalization_stages WHERE id=p_stage_id AND actor_uid=p_actor_uid;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_private_normalization_stage_unavailable' USING ERRCODE='42501';END IF;
 v_descriptor:=rtn_private.lock_private_normalization_context(p_actor_uid,v_stage.source_revision_id);
 SELECT * INTO STRICT v_stage FROM rtn_private.private_normalization_stages WHERE id=p_stage_id FOR UPDATE;
 IF v_stage.parser_revision IS DISTINCT FROM p_parser_revision OR v_stage.manifest_sha256 IS DISTINCT FROM p_manifest_sha256
 THEN RAISE EXCEPTION 'rtn_private_normalization_parser_or_manifest_conflict' USING ERRCODE='40001';END IF;
 IF v_stage.status='committed'THEN RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,true);END IF;
 IF NOT rtn_private.private_normalization_touch(p_stage_id,v_descriptor)THEN RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false);END IF;
 IF(v_descriptor->>'source_busy')::boolean THEN RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false,'rtn_private_normalization_source_busy');END IF;
 IF jsonb_array_length(v_descriptor->'existing_normalizations')>0 THEN
  UPDATE rtn_private.private_normalization_stages SET status='stale',error_code='rtn_private_normalization_existing_revision_requires_review',updated_at=clock_timestamp()WHERE id=p_stage_id;
  RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false);
 END IF;
 IF(SELECT count(*)FROM rtn_private.private_normalization_chunks WHERE stage_id=p_stage_id)<>(v_stage.manifest->>'chunk_count')::integer
 THEN RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false,'rtn_private_normalization_incomplete');END IF;
 -- Re-prove the exact complete chunk set before the single unchanged core call.
 -- Chunk rows are immutable; this also detects unexpected owner-side corruption.
 PERFORM rtn_private.validate_private_normalization_manifest(v_stage.manifest,v_descriptor);
 IF encode(sha256(convert_to(v_stage.manifest::text,'UTF8')),'hex')IS DISTINCT FROM v_stage.manifest_sha256
 THEN RAISE EXCEPTION 'rtn_private_normalization_manifest_digest_changed' USING ERRCODE='22023';END IF;
 FOR v_bank IN SELECT value FROM jsonb_array_elements(v_stage.manifest->'banks')LOOP
  FOR v_expected_chunk IN SELECT value FROM jsonb_array_elements(v_bank->'chunks')LOOP
   SELECT * INTO v_chunk FROM rtn_private.private_normalization_chunks WHERE stage_id=p_stage_id
    AND bank_code=v_bank->>'code'AND ordinal=(v_expected_chunk->>'ordinal')::integer;
   IF NOT FOUND THEN RAISE EXCEPTION 'rtn_private_normalization_final_chunk_missing' USING ERRCODE='22023';END IF;
   v_info:=rtn_private.inspect_private_energy_chunk(v_chunk.questions,v_bank->>'sheet',v_stage.source_sha256);
   IF v_chunk.sha256 IS DISTINCT FROM v_expected_chunk->>'sha256'
    OR encode(sha256(convert_to(v_chunk.raw_json,'UTF8')),'hex')IS DISTINCT FROM v_chunk.sha256
    OR octet_length(v_chunk.raw_json)<>v_chunk.raw_bytes OR v_chunk.raw_bytes<>(v_expected_chunk->>'raw_bytes')::integer
    OR octet_length(v_chunk.questions::text)<>v_chunk.jsonb_bytes
    OR rtn_private.parse_private_normalization_chunk(v_chunk.raw_json)IS DISTINCT FROM v_chunk.questions
    OR v_info->>'question_count'IS DISTINCT FROM v_expected_chunk->>'question_count'
    OR v_info->>'option_count'IS DISTINCT FROM v_expected_chunk->>'option_count'
    OR v_info->>'first_source_row'IS DISTINCT FROM v_expected_chunk->>'first_source_row'
    OR v_info->>'last_source_row'IS DISTINCT FROM v_expected_chunk->>'last_source_row'
   THEN RAISE EXCEPTION 'rtn_private_normalization_final_chunk_proof_mismatch' USING ERRCODE='22023';END IF;
   v_actual_bytes:=v_actual_bytes+v_chunk.jsonb_bytes;
  END LOOP;
  SELECT jsonb_agg(x.q ORDER BY c.ordinal,x.ord),count(*),sum(jsonb_array_length(x.q->'options')),
   encode(sha256(convert_to(string_agg(x.q->>'id',E'\n'ORDER BY c.ordinal,x.ord),'UTF8')),'hex')
  INTO v_questions,v_qcount,v_ocount,v_idsha FROM rtn_private.private_normalization_chunks c
   CROSS JOIN LATERAL jsonb_array_elements(c.questions)WITH ORDINALITY x(q,ord)
   WHERE c.stage_id=p_stage_id AND c.bank_code=v_bank->>'code';
  IF v_qcount<>(v_bank->>'question_count')::integer OR v_ocount<>(v_bank->>'option_count')::integer
   OR v_idsha IS DISTINCT FROM v_bank->>'question_ids_sha256'
  THEN RAISE EXCEPTION 'rtn_private_normalization_final_bank_proof_mismatch' USING ERRCODE='22023';END IF;
  v_banks:=v_banks||jsonb_build_array(jsonb_build_object('code',v_bank->>'code','title',v_bank->>'title','domain',v_bank->>'domain','questions',v_questions));
 END LOOP;
 IF v_actual_bytes<>v_stage.staged_jsonb_bytes THEN RAISE EXCEPTION 'rtn_private_normalization_final_byte_count_mismatch' USING ERRCODE='22023';END IF;
 IF octet_length(v_banks::text)+octet_length(v_stage.manifest::text)>16777216 THEN
  UPDATE rtn_private.private_normalization_stages SET status='aborted',error_code='rtn_private_normalization_stage_bytes_exceeded',updated_at=clock_timestamp()WHERE id=p_stage_id;
  RETURN rtn_private.private_normalization_response(p_stage_id,v_descriptor,false);
 END IF;
 IF md5((SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure('rtn_private.normalize_revision(uuid,jsonb,jsonb,text)')))<>'9e7e59bf3619d2f81b0033d22469a287'
 THEN RAISE EXCEPTION 'rtn_private_normalization_core_changed' USING ERRCODE='40001';END IF;
 v_ids:=rtn_private.normalize_revision(v_stage.source_revision_id,v_banks);
 SELECT jsonb_agg(jsonb_build_object('bank_id',b.id,'bank_revision_id',r.id,'code',b.code,'normalization_version',r.normalization_version,
  'normalized_sha256',r.normalized_sha256,'question_count',r.question_count)ORDER BY b.code)INTO v_revisions
 FROM rtn_private.banks b JOIN rtn_private.bank_revisions r ON r.bank_id=b.id AND r.source_revision_id=v_stage.source_revision_id
 WHERE b.source_id=v_stage.source_id AND b.parent_bank_id IS NULL;
 IF jsonb_array_length(v_ids)<>7 OR jsonb_array_length(v_revisions)<>7
 THEN RAISE EXCEPTION 'rtn_private_normalization_atomic_complete_source_required' USING ERRCODE='22023';END IF;
 v_receipt:=jsonb_build_object('source_id',v_stage.source_id,'source_revision_id',v_stage.source_revision_id,'source_sha256',v_stage.source_sha256,
  'source_generation',v_stage.expected_generation,'parser_revision',v_stage.parser_revision,'manifest_sha256',v_stage.manifest_sha256,
  'normalized_at',clock_timestamp(),'bank_revisions',v_revisions,'question_count',(v_stage.manifest->>'question_count')::integer,
  'option_count',(v_stage.manifest->>'option_count')::integer,'normalization_required',false,'automatic_verification_advanced',false);
 UPDATE rtn_private.private_normalization_stages SET status='committed',final_receipt=v_receipt,updated_at=clock_timestamp()WHERE id=p_stage_id;
 RETURN rtn_private.private_normalization_response(p_stage_id,rtn_private.private_normalization_descriptor(v_stage.source_revision_id),false);
END;$fn$;

-- Remove broad default ACL grantees on every newly created relation/function.
DO $new_acl$ DECLARE v_grant record;v_function record;v_table regclass;BEGIN
 FOREACH v_table IN ARRAY ARRAY['rtn_private.private_normalization_stages'::regclass,'rtn_private.private_normalization_chunks'::regclass]LOOP
  FOR v_grant IN SELECT DISTINCT a.grantee FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))a
   WHERE c.oid=v_table AND a.grantee<>c.relowner LOOP
   EXECUTE format('REVOKE ALL ON TABLE %s FROM %s',v_table,CASE WHEN v_grant.grantee=0 THEN'PUBLIC'ELSE quote_ident(pg_get_userbyid(v_grant.grantee))END);
  END LOOP;
 END LOOP;
 FOR v_function IN SELECT p.oid,p.proowner,p.oid::regprocedure::text signature,n.nspname,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE p.oid IN(
   'rtn_private.allow_energy_intake_attribution_erasure(text,jsonb,jsonb)'::regprocedure,
   'rtn_private.guard_private_normalization_stage()'::regprocedure,
   'rtn_private.private_normalization_descriptor(uuid)'::regprocedure,
   'rtn_private.lock_private_normalization_context(uuid,uuid)'::regprocedure,
   'rtn_private.private_normalization_response(uuid,jsonb,boolean,text)'::regprocedure,
   'rtn_private.private_normalization_touch(uuid,jsonb)'::regprocedure,
   'rtn_private.validate_private_normalization_manifest(jsonb,jsonb)'::regprocedure,
   'rtn_private.parse_private_normalization_chunk(text)'::regprocedure,
   'rtn_private.inspect_private_energy_chunk(jsonb,text,text)'::regprocedure,
   'public.get_rtn_private_normalization_status(uuid,uuid,uuid,uuid)'::regprocedure,
   'public.begin_rtn_private_normalization(uuid,uuid,uuid,integer,text,jsonb)'::regprocedure,
   'public.stage_rtn_private_normalization_chunk(uuid,uuid,text,text,text,integer,text,text)'::regprocedure,
   'public.finalize_rtn_private_normalization(uuid,uuid,text,text)'::regprocedure)LOOP
  FOR v_grant IN SELECT DISTINCT a.grantee FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
   WHERE p.oid=v_function.oid AND a.grantee<>p.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',v_function.signature,CASE WHEN v_grant.grantee=0 THEN'PUBLIC'ELSE quote_ident(pg_get_userbyid(v_grant.grantee))END);
  END LOOP;
  IF v_function.nspname='public'AND v_function.proname IN('begin_rtn_private_normalization','stage_rtn_private_normalization_chunk',
   'finalize_rtn_private_normalization','get_rtn_private_normalization_status')THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',v_function.signature);END IF;
 END LOOP;
END;$new_acl$;
DO $postconditions$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_pnorm_old_functions old LEFT JOIN pg_proc current_proc ON current_proc.oid=old.oid
   WHERE current_proc.oid IS NULL OR old.catalog IS DISTINCT FROM to_jsonb(current_proc))
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_pnorm_old_relations old LEFT JOIN pg_class current_rel ON current_rel.oid=old.oid
   WHERE current_rel.oid IS NULL OR old.relowner IS DISTINCT FROM current_rel.relowner OR old.relacl IS DISTINCT FROM current_rel.relacl
   OR old.relkind IS DISTINCT FROM current_rel.relkind OR old.relrowsecurity IS DISTINCT FROM current_rel.relrowsecurity
   OR old.relforcerowsecurity IS DISTINCT FROM current_rel.relforcerowsecurity)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_pnorm_old_policies old LEFT JOIN pg_policy current_policy ON current_policy.oid=old.oid
   WHERE current_policy.oid IS NULL OR old.catalog IS DISTINCT FROM to_jsonb(current_policy))
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_pnorm_old_namespaces old LEFT JOIN pg_namespace current_namespace ON current_namespace.oid=old.oid
   WHERE current_namespace.oid IS NULL OR old.nspowner IS DISTINCT FROM current_namespace.nspowner OR old.nspacl IS DISTINCT FROM current_namespace.nspacl)
 THEN RAISE EXCEPTION 'RTN_PRIVATE_NORMALIZATION_OLD_AUTHORITY_CHANGED';END IF;
 IF md5((SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure('rtn_private.normalize_revision(uuid,jsonb,jsonb,text)')))<>'9e7e59bf3619d2f81b0033d22469a287'
 THEN RAISE EXCEPTION 'RTN_PRIVATE_NORMALIZATION_CORE_CHANGED';END IF;
END;$postconditions$;

-- OFFLINE DRAFT: bounded parent-only pilot admission through normal admin auth.
-- No existing role, entitlement function, rollout stage, billing or grant is changed.
CREATE TEMP TABLE rtn_pilot_old_functions ON COMMIT DROP AS SELECT oid,to_jsonb(p)catalog FROM pg_proc p;
CREATE TEMP TABLE rtn_pilot_old_security ON COMMIT DROP AS
 SELECT c.oid,c.relowner,c.relacl,c.relkind,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private';
CREATE TEMP TABLE rtn_pilot_old_policies ON COMMIT DROP AS SELECT oid,to_jsonb(p)catalog FROM pg_policy p;
CREATE TEMP TABLE rtn_pilot_old_namespaces ON COMMIT DROP AS SELECT oid,nspowner,nspacl FROM pg_namespace WHERE nspname IN('public','rtn_private');
DO $preflight$ BEGIN
 IF current_user<>'postgres'OR to_regclass('rtn_private.scoped_pilot_access_events')IS NOT NULL
  OR to_regprocedure('public.grant_rtn_scoped_pilot_access(uuid,uuid,uuid,boolean,text,text)')IS NOT NULL
  OR to_regprocedure('rtn_private.assert_admin()')IS NULL
  OR to_regclass('rtn_private.pilot_grants')IS NULL
 THEN RAISE EXCEPTION 'RTN_SCOPED_PILOT_REQUIRES_FRESH_OWNER_INSTALL';END IF;
END;$preflight$;

CREATE TABLE rtn_private.scoped_pilot_access_events(
 request_id uuid PRIMARY KEY,actor_id uuid,actor_erased boolean NOT NULL DEFAULT false,organization_id uuid NOT NULL,
 parent_bank_id uuid NOT NULL,source_id uuid NOT NULL,expected_granted boolean NOT NULL,
 previously_granted boolean NOT NULL,grant_added boolean NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason))BETWEEN 10 AND 4000),
 evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object'AND evidence<>'{}'::jsonb AND octet_length(evidence::text)<=16384),
 request_sha256 text CHECK(request_sha256~'^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(expected_granted=previously_granted AND grant_added=NOT previously_granted),
 CHECK((actor_id IS NULL)=actor_erased AND(request_sha256 IS NULL)=actor_erased),
 CHECK(organization_id IN('cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid,
  '0e29e728-bcc5-46e6-a339-066fb1e9c726'::uuid,'f7701297-2c10-4f8e-8123-4016cee9984f'::uuid))
);
ALTER TABLE rtn_private.scoped_pilot_access_events ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION rtn_private.guard_scoped_energy_pilot_event()RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF rtn_private.allow_energy_intake_attribution_erasure(TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW))THEN RETURN NEW;END IF;
 RAISE EXCEPTION 'rtn_history_is_immutable' USING ERRCODE='42501';
END;$fn$;
CREATE TRIGGER rtn_scoped_pilot_events_frozen BEFORE UPDATE ON rtn_private.scoped_pilot_access_events
 FOR EACH ROW EXECUTE FUNCTION rtn_private.guard_scoped_energy_pilot_event();
CREATE TRIGGER rtn_scoped_pilot_events_no_delete BEFORE DELETE ON rtn_private.scoped_pilot_access_events
 FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER rtn_scoped_pilot_events_no_truncate BEFORE TRUNCATE ON rtn_private.scoped_pilot_access_events
 FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();

-- Evidence is TEXT at the public boundary: authenticate BEFORE bounded JSONB parsing.
CREATE FUNCTION rtn_private.parse_scoped_energy_pilot_evidence(p_raw text)RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE v_stripped text;v_match text[];v_token text;v_exponent text;v_exp integer;v_budget bigint;v_result jsonb;BEGIN
 IF p_raw IS NULL OR octet_length(p_raw)NOT BETWEEN 1 AND 16384
 THEN RAISE EXCEPTION 'rtn_scoped_pilot_evidence_bounds' USING ERRCODE='22023';END IF;
 v_stripped:=regexp_replace(p_raw,$json_string$"(?:[^"\\]|\\.)*"$json_string$,'""','g');
 v_budget:=octet_length(p_raw)+(length(v_stripped)-length(replace(replace(v_stripped,',',''),':','')));
 FOR v_match IN SELECT regexp_matches(v_stripped,'-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?','g')LOOP
  v_token:=v_match[1];
  IF length(v_token)>128 THEN RAISE EXCEPTION 'rtn_scoped_pilot_evidence_numeric_bounds' USING ERRCODE='22023';END IF;
  v_exponent:=substring(v_token FROM '[eE]([+-]?[0-9]+)$');
  IF v_exponent IS NOT NULL THEN
   IF length(regexp_replace(v_exponent,'^[+-]',''))>6 THEN RAISE EXCEPTION 'rtn_scoped_pilot_evidence_numeric_bounds' USING ERRCODE='22023';END IF;
   v_exp:=v_exponent::integer;
   v_budget:=v_budget+greatest(abs(v_exp)+length(split_part(lower(v_token),'e',1))+3-length(v_token),0);
  END IF;
  IF v_budget>16384 THEN RAISE EXCEPTION 'rtn_scoped_pilot_evidence_numeric_expansion_bounds' USING ERRCODE='22023';END IF;
 END LOOP;
 v_result:=p_raw::jsonb;
 IF jsonb_typeof(v_result)IS DISTINCT FROM'object'OR v_result='{}'::jsonb OR octet_length(v_result::text)>16384
 THEN RAISE EXCEPTION 'rtn_scoped_pilot_evidence_object_required' USING ERRCODE='22023';END IF;
 RETURN v_result;
END;$fn$;

CREATE FUNCTION public.grant_rtn_scoped_pilot_access(p_request_id uuid,p_organization_id uuid,p_parent_bank_id uuid,
 p_expected_granted boolean,p_reason text,p_evidence_json text)RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_actor uuid;v_bank rtn_private.banks;v_source rtn_private.sources;v_event rtn_private.scoped_pilot_access_events;
 v_prior boolean;v_added boolean:=false;v_fingerprint text;v_evidence jsonb;BEGIN
 v_actor:=rtn_private.assert_admin();
 v_evidence:=rtn_private.parse_scoped_energy_pilot_evidence(p_evidence_json);
 IF p_request_id IS NULL OR p_organization_id IS NULL OR p_parent_bank_id IS NULL OR p_expected_granted IS NULL
  OR p_organization_id NOT IN('cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid,
   '0e29e728-bcc5-46e6-a339-066fb1e9c726'::uuid,'f7701297-2c10-4f8e-8123-4016cee9984f'::uuid)
  OR length(btrim(coalesce(p_reason,'')))NOT BETWEEN 10 AND 4000 OR p_reason~'[[:cntrl:]]'
  OR jsonb_typeof(v_evidence)IS DISTINCT FROM'object'OR v_evidence='{}'::jsonb OR octet_length(v_evidence::text)>16384
 THEN RAISE EXCEPTION 'rtn_scoped_pilot_invalid_request' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(v_actor::text,42007));
 SELECT * INTO v_bank FROM rtn_private.banks WHERE id=p_parent_bank_id;
 IF NOT FOUND OR v_bank.parent_bank_id IS NOT NULL OR v_bank.code NOT IN('ENERGY-I','ENERGY-II','ENERGY-III','ENERGY-IV',
  'ENERGY-V','ENERGY-V (непром. потребители)','ENERGY-VI')
 THEN RAISE EXCEPTION 'rtn_scoped_pilot_parent_out_of_scope' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn:source:'||v_bank.source_id::text,20261114));
 SELECT * INTO STRICT v_source FROM rtn_private.sources WHERE id=v_bank.source_id FOR UPDATE;
 SELECT * INTO STRICT v_bank FROM rtn_private.banks WHERE id=p_parent_bank_id FOR SHARE;
 IF v_bank.code NOT IN('ENERGY-I','ENERGY-II','ENERGY-III','ENERGY-IV','ENERGY-V','ENERGY-V (непром. потребители)','ENERGY-VI')
  OR v_bank.source_id IS DISTINCT FROM v_source.id OR v_bank.parent_bank_id IS NOT NULL
  OR NOT v_source.active OR v_source.code<>'rtn-energy-supervision-public'OR v_source.parser<>'energy-xlsx'OR v_source.sheet IS NOT NULL
 THEN RAISE EXCEPTION 'rtn_scoped_pilot_source_out_of_scope' USING ERRCODE='22023';END IF;
 PERFORM 1 FROM rtn_private.rollout_state WHERE id=1 AND stage='pilot'FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_scoped_pilot_phase_required' USING ERRCODE='40001';END IF;
 PERFORM 1 FROM public.organizations WHERE id=p_organization_id FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_scoped_pilot_organization_unavailable' USING ERRCODE='22023';END IF;
 IF rtn_private.assert_admin()IS DISTINCT FROM v_actor THEN RAISE EXCEPTION 'rtn_admin_required' USING ERRCODE='42501';END IF;
 v_fingerprint:=encode(sha256(convert_to(jsonb_build_object('actor',v_actor,'request',p_request_id,
  'organization',p_organization_id,'parent_bank',p_parent_bank_id,'source',v_source.id,
  'expected_granted',p_expected_granted,'reason',p_reason,'evidence',v_evidence)::text,'UTF8')),'hex');
 SELECT * INTO v_event FROM rtn_private.scoped_pilot_access_events WHERE request_id=p_request_id;
 IF FOUND THEN
  IF v_event.actor_id IS DISTINCT FROM v_actor OR v_event.request_sha256 IS DISTINCT FROM v_fingerprint
  THEN RAISE EXCEPTION 'rtn_scoped_pilot_request_conflict' USING ERRCODE='40001';END IF;
  IF NOT EXISTS(SELECT 1 FROM rtn_private.pilot_grants WHERE organization_id=p_organization_id AND bank_id=p_parent_bank_id)
  THEN RAISE EXCEPTION 'rtn_scoped_pilot_replayed_grant_no_longer_present' USING ERRCODE='40001';END IF;
  RETURN jsonb_build_object('request_id',v_event.request_id,'organization_id',v_event.organization_id,'parent_bank_id',v_event.parent_bank_id,
   'source_id',v_event.source_id,'granted',true,'previously_granted',v_event.previously_granted,
   'grant_added',v_event.grant_added,'created_at',v_event.created_at,'replayed',true);
 END IF;
 SELECT EXISTS(SELECT 1 FROM rtn_private.pilot_grants WHERE organization_id=p_organization_id AND bank_id=p_parent_bank_id)INTO v_prior;
 IF v_prior IS DISTINCT FROM p_expected_granted THEN RAISE EXCEPTION 'rtn_scoped_pilot_grant_state_changed' USING ERRCODE='40001';END IF;
 IF NOT v_prior THEN
  INSERT INTO rtn_private.pilot_grants(organization_id,bank_id)VALUES(p_organization_id,p_parent_bank_id)
   ON CONFLICT DO NOTHING RETURNING true INTO v_added;
  IF NOT FOUND THEN RAISE EXCEPTION 'rtn_scoped_pilot_grant_state_changed' USING ERRCODE='40001';END IF;
 END IF;
 INSERT INTO rtn_private.scoped_pilot_access_events(request_id,actor_id,organization_id,parent_bank_id,source_id,expected_granted,
  previously_granted,grant_added,reason,evidence,request_sha256)
 VALUES(p_request_id,v_actor,p_organization_id,p_parent_bank_id,v_source.id,p_expected_granted,v_prior,v_added,p_reason,v_evidence,v_fingerprint)
 RETURNING * INTO v_event;
 RETURN jsonb_build_object('request_id',v_event.request_id,'organization_id',v_event.organization_id,'parent_bank_id',v_event.parent_bank_id,
  'source_id',v_event.source_id,'granted',true,'previously_granted',v_event.previously_granted,
  'grant_added',v_event.grant_added,'created_at',v_event.created_at,'replayed',false);
END;$fn$;

DO $new_acl$ DECLARE v_grant record;v_function regprocedure:='public.grant_rtn_scoped_pilot_access(uuid,uuid,uuid,boolean,text,text)'::regprocedure;BEGIN
 FOR v_grant IN SELECT DISTINCT a.grantee FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))a
  WHERE c.oid='rtn_private.scoped_pilot_access_events'::regclass AND a.grantee<>c.relowner LOOP
  EXECUTE format('REVOKE ALL ON TABLE rtn_private.scoped_pilot_access_events FROM %s',
   CASE WHEN v_grant.grantee=0 THEN'PUBLIC'ELSE quote_ident(pg_get_userbyid(v_grant.grantee))END);
 END LOOP;
 FOR v_grant IN SELECT DISTINCT a.grantee FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
  WHERE p.oid=v_function AND a.grantee<>p.proowner LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',v_function,
   CASE WHEN v_grant.grantee=0 THEN'PUBLIC'ELSE quote_ident(pg_get_userbyid(v_grant.grantee))END);
 END LOOP;
 FOR v_grant IN SELECT DISTINCT a.grantee FROM pg_proc f CROSS JOIN LATERAL aclexplode(coalesce(f.proacl,acldefault('f',f.proowner)))a
  WHERE f.oid='rtn_private.guard_scoped_energy_pilot_event()'::regprocedure AND a.grantee<>f.proowner LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION rtn_private.guard_scoped_energy_pilot_event() FROM %s',
   CASE WHEN v_grant.grantee=0 THEN'PUBLIC'ELSE quote_ident(pg_get_userbyid(v_grant.grantee))END);
 END LOOP;
 FOR v_grant IN SELECT DISTINCT a.grantee FROM pg_proc f CROSS JOIN LATERAL aclexplode(coalesce(f.proacl,acldefault('f',f.proowner)))a
  WHERE f.oid='rtn_private.parse_scoped_energy_pilot_evidence(text)'::regprocedure AND a.grantee<>f.proowner LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION rtn_private.parse_scoped_energy_pilot_evidence(text) FROM %s',
   CASE WHEN v_grant.grantee=0 THEN'PUBLIC'ELSE quote_ident(pg_get_userbyid(v_grant.grantee))END);
 END LOOP;
 EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',v_function);
END;$new_acl$;
DO $postconditions$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_pilot_old_functions old LEFT JOIN pg_proc current_proc ON current_proc.oid=old.oid
   WHERE current_proc.oid IS NULL OR old.catalog IS DISTINCT FROM to_jsonb(current_proc))
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_pilot_old_security old LEFT JOIN pg_class current_rel ON current_rel.oid=old.oid
   WHERE current_rel.oid IS NULL OR old.relowner IS DISTINCT FROM current_rel.relowner OR old.relacl IS DISTINCT FROM current_rel.relacl
   OR old.relkind IS DISTINCT FROM current_rel.relkind OR old.relrowsecurity IS DISTINCT FROM current_rel.relrowsecurity
   OR old.relforcerowsecurity IS DISTINCT FROM current_rel.relforcerowsecurity)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_pilot_old_policies old LEFT JOIN pg_policy current_policy ON current_policy.oid=old.oid
   WHERE current_policy.oid IS NULL OR old.catalog IS DISTINCT FROM to_jsonb(current_policy))
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_pilot_old_namespaces old LEFT JOIN pg_namespace current_namespace ON current_namespace.oid=old.oid
   WHERE current_namespace.oid IS NULL OR old.nspowner IS DISTINCT FROM current_namespace.nspowner OR old.nspacl IS DISTINCT FROM current_namespace.nspacl)
 THEN RAISE EXCEPTION 'RTN_SCOPED_PILOT_OLD_AUTHORITY_CHANGED';END IF;
END;$postconditions$;

-- The following preserve existing definitions/authority outside the exact reviewed insertions.
CREATE OR REPLACE FUNCTION rtn_private.erase_account_links(p_user uuid, p_request uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE job public.account_deletion_jobs%ROWTYPE;org uuid;BEGIN
 IF p_user IS NULL OR auth.role() IS DISTINCT FROM 'service_role'
  OR current_setting('sintagma.account_deletion_erase_user',true) IS DISTINCT FROM p_user::text
  OR NOT EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=p_user)
 THEN RAISE EXCEPTION 'rtn_confirmed_account_erasure_required' USING ERRCODE='42501';END IF;
 SELECT * INTO job FROM public.account_deletion_jobs WHERE id=p_request AND user_id=p_user
  AND state='cleanup_pending' AND consent_version='full-personal-data-v1' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_confirmed_account_erasure_job_required' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text,42007));
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(rtn_private.personal_counts(p_user))x WHERE x->>'column'='content_reference_requires_review')
 THEN RAISE EXCEPTION 'RTN_PERSONAL_CONTENT_RETENTION_REVIEW_REQUIRED' USING ERRCODE='P0001';END IF;
 INSERT INTO rtn_private.erasure_contexts VALUES(pg_backend_pid(),txid_current(),p_user,p_request);
 UPDATE rtn_private.private_normalization_stages SET actor_uid=NULL,actor_erased=true,request_sha256=NULL,
  status=CASE WHEN status IN('building','ready')THEN'aborted'ELSE status END,
  error_code=CASE WHEN status IN('building','ready')THEN'rtn_private_normalization_actor_erased'ELSE error_code END WHERE actor_uid=p_user;
 UPDATE rtn_private.scoped_pilot_access_events SET actor_id=NULL,actor_erased=true,request_sha256=NULL,
  reason='Авторская атрибуция удалена по подтверждённому запросу.',evidence='{"redacted":true,"basis":"confirmed_account_erasure"}' WHERE actor_id=p_user;
 DELETE FROM rtn_private.personal_deliveries WHERE recipient_user_id=p_user;
 DELETE FROM rtn_private.personal_subscriptions WHERE user_id=p_user;
 -- Anonymous quota/activity counters are deliberately NOT decremented.
 PERFORM rtn_private.erase_personal_usage(p_user);
 INSERT INTO rtn_private.erased_learning_totals(organization_id,bank_id,release_id,month_start,started_count,submitted_count,passed_count,score_sum)
 SELECT a.organization_id,a.bank_id,t.release_id,date_trunc('month',t.started_at AT TIME ZONE 'Europe/Moscow')::date,
  count(*),count(*)FILTER(WHERE t.status='submitted'),count(*)FILTER(WHERE t.passed),coalesce(sum(t.score)FILTER(WHERE t.status='submitted'),0)
 FROM rtn_private.attempts t JOIN rtn_private.assignments a ON a.id=t.assignment_id WHERE t.student_user_id=p_user
 GROUP BY a.organization_id,a.bank_id,t.release_id,date_trunc('month',t.started_at AT TIME ZONE 'Europe/Moscow')::date
 ORDER BY a.organization_id,a.bank_id,t.release_id,date_trunc('month',t.started_at AT TIME ZONE 'Europe/Moscow')::date
 ON CONFLICT(organization_id,bank_id,release_id,month_start) DO UPDATE SET
  started_count=rtn_private.erased_learning_totals.started_count+excluded.started_count,
  submitted_count=rtn_private.erased_learning_totals.submitted_count+excluded.submitted_count,
  passed_count=rtn_private.erased_learning_totals.passed_count+excluded.passed_count,
  score_sum=rtn_private.erased_learning_totals.score_sum+excluded.score_sum;
 DELETE FROM rtn_private.attempts WHERE student_user_id=p_user; -- cascades target drafts only
 DELETE FROM rtn_private.assignments WHERE student_user_id=p_user;
 UPDATE rtn_private.assignments SET assigned_by=NULL WHERE assigned_by=p_user;
 UPDATE rtn_private.settings SET updated_by=NULL WHERE updated_by=p_user;
 UPDATE rtn_private.check_runs SET requested_by=NULL,organization_id=NULL,requester_erased=true,error=NULL,result_metadata='{"requester_redacted":true}' WHERE requested_by=p_user;
 UPDATE rtn_private.key_sets SET reviewed_by=NULL,review_note='Авторская атрибуция удалена по подтверждённому запросу.' WHERE reviewed_by=p_user;
 UPDATE rtn_private.releases SET published_by=NULL,release_note='Авторская атрибуция удалена по подтверждённому запросу.' WHERE published_by=p_user;
 UPDATE rtn_private.rollout_events SET actor_id=NULL,reason='Авторская атрибуция удалена по подтверждённому запросу.',evidence='{"redacted":true,"basis":"confirmed_account_erasure"}' WHERE actor_id=p_user;
 IF coalesce((job.snapshot->>'emptyOrganization')::boolean,false) THEN
  org:=(job.snapshot->>'organizationId')::uuid;
  -- Meaningful shared RTN history is a snapshot ownership blocker. Only
  -- empty-tenant preferences and technical pilot exceptions may disappear.
  IF rtn_private.organization_retention_count(org,p_user)>0 THEN RAISE EXCEPTION 'RTN_ORGANIZATION_OWNERSHIP_TRANSFER_REQUIRED' USING ERRCODE='P0001';END IF;
  DELETE FROM rtn_private.settings WHERE organization_id=org;
  DELETE FROM rtn_private.pilot_grants WHERE organization_id=org;
 END IF;
 IF rtn_private.personal_counts(p_user)<>'[]'::jsonb THEN RAISE EXCEPTION 'RTN_PERSONAL_ERASURE_INCOMPLETE' USING ERRCODE='P0001';END IF;
 DELETE FROM rtn_private.erasure_contexts WHERE backend_pid=pg_backend_pid() AND transaction_id=txid_current() AND subject_user_id=p_user AND request_id=p_request;
END;$function$
;
CREATE OR REPLACE FUNCTION rtn_private.personal_counts(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t record;r jsonb;v jsonb;n bigint;unhandled bigint;result jsonb:='[]';BEGIN
 IF p_user IS NULL THEN RETURN result;END IF;
 -- The private schema has no ordinary PostgREST exposure. Inspect declared UUID
 -- links AND exact UUID occurrences in copies; do not claim universal discovery
 -- of undeclared names/third-party personal text in arbitrary learning content.
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='rtn_private' AND tablename<>'erasure_contexts' ORDER BY tablename LOOP
  n:=0;unhandled:=0;
  FOR r IN EXECUTE format('SELECT to_jsonb(x) FROM rtn_private.%I x',t.tablename) LOOP
   IF position(p_user::text IN r::text)=0 THEN CONTINUE;END IF;
   n:=n+1;v:=r;
   IF t.tablename IN('assignments','attempts') AND r->>'student_user_id'=p_user::text THEN CONTINUE;
   ELSIF t.tablename IN('monthly_completions','monthly_active_learners') AND r->>'user_id'=p_user::text THEN CONTINUE;
   ELSIF t.tablename='activity_events' AND r->>'learner_id'=p_user::text THEN CONTINUE;
   ELSIF t.tablename='personal_subscriptions' AND r->>'user_id'=p_user::text THEN v:=r-'user_id';
   ELSIF t.tablename='personal_deliveries' AND r->>'recipient_user_id'=p_user::text THEN v:=r-'recipient_user_id';
   ELSIF t.tablename='key_sets' AND r->>'reviewed_by'=p_user::text THEN v:=r-ARRAY['reviewed_by','review_note'];
   ELSIF t.tablename='releases' AND r->>'published_by'=p_user::text THEN v:=r-ARRAY['published_by','release_note'];
   ELSIF t.tablename='rollout_events' AND r->>'actor_id'=p_user::text THEN v:=r-ARRAY['actor_id','reason','evidence'];
   ELSIF t.tablename='private_normalization_stages' AND r->>'actor_uid'=p_user::text THEN v:=r-ARRAY['actor_uid','actor_erased','request_sha256','status','error_code'];
   ELSIF t.tablename='scoped_pilot_access_events' AND r->>'actor_id'=p_user::text THEN v:=r-ARRAY['actor_id','actor_erased','request_sha256','reason','evidence'];
   ELSIF t.tablename='check_runs' AND r->>'requested_by'=p_user::text THEN v:=r-ARRAY['requested_by','error','result_metadata'];
   ELSIF t.tablename='settings' AND r->>'updated_by'=p_user::text THEN v:=r-'updated_by';
   ELSIF t.tablename='assignments' AND r->>'assigned_by'=p_user::text THEN v:=r-'assigned_by';
   END IF;
   IF position(p_user::text IN v::text)>0 THEN unhandled:=unhandled+1;END IF;
  END LOOP;
  IF n>0 THEN result:=result||jsonb_build_array(jsonb_build_object('table','rtn_private.'||t.tablename,'column','personal_link','count',n));END IF;
  IF unhandled>0 THEN result:=result||jsonb_build_array(jsonb_build_object('table','rtn_private.'||t.tablename,'column','content_reference_requires_review','count',unhandled));END IF;
 END LOOP;
 SELECT count(*) INTO n FROM rtn_private.attempt_drafts d JOIN rtn_private.attempts a ON a.id=d.attempt_id WHERE a.student_user_id=p_user;
 IF n>0 THEN result:=result||jsonb_build_array(jsonb_build_object('table','rtn_private.attempt_drafts','column','attempt_subject','count',n));END IF;
 SELECT count(*) INTO n FROM rtn_private.assignments a JOIN public.profiles p ON p.id=a.student_id
 WHERE(p.user_id=p_user OR a.student_user_id=p_user)AND a.student_user_id IS DISTINCT FROM p.user_id;
 IF n>0 THEN result:=result||jsonb_build_array(jsonb_build_object('table','rtn_private.assignments','column','content_reference_requires_review','count',n));END IF;
 SELECT count(*) INTO n FROM rtn_private.attempts attempt_row JOIN rtn_private.assignments a ON a.id=attempt_row.assignment_id
 WHERE(attempt_row.student_user_id=p_user OR a.student_user_id=p_user)AND(attempt_row.student_user_id IS DISTINCT FROM a.student_user_id OR attempt_row.organization_id IS DISTINCT FROM a.organization_id);
 IF n>0 THEN result:=result||jsonb_build_array(jsonb_build_object('table','rtn_private.attempts','column','content_reference_requires_review','count',n));END IF;
 RETURN result;
END;$function$
;
DO $privacy_postconditions$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_pnorm_old_functions old LEFT JOIN pg_proc f ON f.oid=old.oid
  WHERE f.oid IS NULL OR CASE WHEN old.oid IN('rtn_private.personal_counts(uuid)'::regprocedure,'rtn_private.erase_account_links(uuid,uuid)'::regprocedure)
   THEN old.catalog-'prosrc'IS DISTINCT FROM to_jsonb(f)-'prosrc'ELSE old.catalog IS DISTINCT FROM to_jsonb(f)END)
 THEN RAISE EXCEPTION 'RTN_ENERGY_OLD_FUNCTION_AUTHORITY_CHANGED';END IF;
 IF md5((SELECT prosrc FROM pg_proc WHERE oid='rtn_private.erase_account_links(uuid,uuid)'::regprocedure))<>'d590e3440b273a6d6065bb95add29a4b' OR md5(pg_get_functiondef('rtn_private.erase_account_links(uuid,uuid)'::regprocedure))<>'681d0b779c8748c5c9962883d8c002f1'
 THEN RAISE EXCEPTION 'RTN_ENERGY_PRIVACY_POSTIMAGE_CHANGED';END IF;
 IF md5((SELECT prosrc FROM pg_proc WHERE oid='rtn_private.personal_counts(uuid)'::regprocedure))<>'348cb203b39c827f8fac998ffd977d6e' OR md5(pg_get_functiondef('rtn_private.personal_counts(uuid)'::regprocedure))<>'bd51dd92c5ac36d157c1fbde403a5998'
 THEN RAISE EXCEPTION 'RTN_ENERGY_PRIVACY_POSTIMAGE_CHANGED';END IF;
END;$privacy_postconditions$;
