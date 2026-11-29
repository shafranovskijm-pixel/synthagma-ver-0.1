-- Forward-only, source-preserving reviewed display and training context for NEW keys.
-- Canonical originals/normalizations, old keys/releases/attempts and schedules
-- are never rewritten. The fingerprint binds an editorial correction; it is
-- not automatic proof that the display or training context is substantively correct.
CREATE TEMP TABLE rtn_display_old_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p)catalog,p.prosrc,
  CASE WHEN p.oid IN(to_regprocedure('public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)'),
    to_regprocedure('rtn_private.public_questions(jsonb)')) THEN pg_get_functiondef(p.oid) ELSE NULL END definition
 FROM pg_proc p;
CREATE TEMP TABLE rtn_display_old_relations ON COMMIT DROP AS
 SELECT c.oid,c.relowner,c.relacl,c.relkind,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private';
CREATE TEMP TABLE rtn_display_old_policies ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p)catalog FROM pg_policy p WHERE p.polrelid IN(SELECT oid FROM pg_temp.rtn_display_old_relations);
CREATE TEMP TABLE rtn_display_old_namespace ON COMMIT DROP AS
 SELECT oid,nspowner,nspacl FROM pg_namespace WHERE nspname='rtn_private';

DO $preflight$ DECLARE wanted record;actual_function pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres'
  OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='rtn_private' AND p.proname IN('valid_reviewed_display','valid_reviewed_question_annotations'))
 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_PREIMAGE_CHANGED';END IF;
 FOR wanted IN SELECT * FROM(VALUES
  ('public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)','f4afd2f9d53f21d813d47a215b32a796','938968cde0bc9d015873db2a07f4f34a',true,'v','u','{postgres=X/postgres,authenticated=X/postgres}'),
  ('rtn_private.public_questions(jsonb)','f9a419b31ae1f1202869f0470f3fdf4d','62c0f4365a40696067ec1cd434f68445',false,'i','u','{postgres=X/postgres}')
 )x(signature,body_md5,definition_md5,security_definer,volatility,parallel_mode,acl)LOOP
  SELECT * INTO actual_function FROM pg_proc WHERE oid=to_regprocedure(wanted.signature);
  IF actual_function.oid IS NULL OR md5(actual_function.prosrc)IS DISTINCT FROM wanted.body_md5
   OR md5(pg_get_functiondef(actual_function.oid))IS DISTINCT FROM wanted.definition_md5
   OR pg_get_userbyid(actual_function.proowner)<>'postgres' OR actual_function.prosecdef IS DISTINCT FROM wanted.security_definer
   OR actual_function.provolatile::text IS DISTINCT FROM wanted.volatility OR actual_function.proparallel::text IS DISTINCT FROM wanted.parallel_mode
   OR actual_function.proacl::text IS DISTINCT FROM wanted.acl OR pg_get_function_result(actual_function.oid)<>'jsonb'
   OR actual_function.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
  THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_PREIMAGE_CHANGED:%',wanted.signature;END IF;
 END LOOP;
 -- A previously accepted unvalidated field must never become trusted just by
 -- installing the projection. Stop for manual inspection, never backfill it.
 IF EXISTS(SELECT 1 FROM rtn_private.bank_revisions r CROSS JOIN LATERAL jsonb_array_elements(r.questions)q
    WHERE q?|ARRAY['reviewed_display_text','display_review','training_context','context_review'])
  OR EXISTS(SELECT 1 FROM rtn_private.key_sets k CROSS JOIN LATERAL jsonb_array_elements(k.questions)q
    WHERE q?|ARRAY['reviewed_display_text','display_review','training_context','context_review'])
  OR EXISTS(SELECT 1 FROM rtn_private.attempts a CROSS JOIN LATERAL jsonb_array_elements(a.question_snapshot)q
    WHERE q?|ARRAY['reviewed_display_text','display_review','training_context','context_review'])
  OR EXISTS(SELECT 1 FROM rtn_private.attempts a CROSS JOIN LATERAL jsonb_array_elements(a.key_snapshot)q
    WHERE q?|ARRAY['reviewed_display_text','display_review','training_context','context_review'])
 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_EXISTING_UNVALIDATED_FIELDS';END IF;
END;$preflight$;

CREATE FUNCTION rtn_private.valid_reviewed_question_annotations(p_question jsonb,p_source_question jsonb,p_source_sha text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE annotation_kind text;value_field text;review_field text;digest_field text;schema_name text;
 max_chars integer;annotation_text text;metadata jsonb;field_key text;expected_keys text[];reason text;
 -- Match ECMAScript trim whitespace and Unicode scalar length used by the API.
 whitespace constant text:=U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]';
 -- JSONB rejects U+0000 before this function. Reject the other C0/C1 controls,
 -- bidi controls, line separators and invisible presentation separators.
 forbidden constant text:=U&'[\0001-\001F\007F-\009F\061C\200B\200E\200F\2028\2029\202A-\202E\2060\2066-\2069\FEFF]';BEGIN
 IF NOT coalesce(p_question?|ARRAY['reviewed_display_text','display_review','training_context','context_review'],false) THEN RETURN true;END IF;
 IF jsonb_typeof(p_question)IS DISTINCT FROM 'object' OR jsonb_typeof(p_source_question)IS DISTINCT FROM 'object'
  OR coalesce(p_source_sha,'')!~'^[0-9a-f]{64}$'
  OR p_source_question->>'id' IS DISTINCT FROM p_question->>'id'
  OR p_source_question->>'text' IS DISTINCT FROM p_question->>'text'
  OR p_source_question->'number' IS DISTINCT FROM p_question->'number'
 THEN RETURN false;END IF;
 FOREACH annotation_kind IN ARRAY ARRAY['display','context'] LOOP
  IF annotation_kind='display' THEN
   value_field:='reviewed_display_text';review_field:='display_review';digest_field:='display_text_sha256';schema_name:='rtn-reviewed-display-v1';max_chars:=30000;
  ELSE
   value_field:='training_context';review_field:='context_review';digest_field:='context_sha256';schema_name:='rtn-training-context-v1';max_chars:=1000;
  END IF;
  IF p_question?value_field OR p_question?review_field THEN
   IF jsonb_typeof(p_question->value_field)IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_question->review_field)IS DISTINCT FROM 'object' THEN RETURN false;END IF;
   annotation_text:=p_question->>value_field;metadata:=p_question->review_field;
   IF length(annotation_text)NOT BETWEEN 1 AND max_chars OR annotation_text~('^'||whitespace||'*$')
    OR annotation_text~forbidden OR(annotation_kind='display' AND annotation_text=p_source_question->>'text')
   THEN RETURN false;END IF;
   SELECT array_agg(k ORDER BY k)INTO expected_keys FROM unnest(ARRAY['canonical_text_sha256',digest_field,'question_id','reason','schema','source_sha256'])k;
   IF(SELECT array_agg(k ORDER BY k)FROM jsonb_object_keys(metadata)k)IS DISTINCT FROM expected_keys THEN RETURN false;END IF;
   FOREACH field_key IN ARRAY expected_keys LOOP
    IF jsonb_typeof(metadata->field_key)IS DISTINCT FROM 'string' THEN RETURN false;END IF;
   END LOOP;
   reason:=metadata->>'reason';
   IF metadata->>'schema' IS DISTINCT FROM schema_name
    OR metadata->>'question_id' IS DISTINCT FROM p_source_question->>'id'
    OR metadata->>'source_sha256' IS DISTINCT FROM p_source_sha
    OR metadata->>'canonical_text_sha256' IS DISTINCT FROM encode(sha256(convert_to(p_source_question->>'text','UTF8')),'hex')
    OR metadata->>digest_field IS DISTINCT FROM encode(sha256(convert_to(annotation_text,'UTF8')),'hex')
    OR length(reason)>2000 OR length(regexp_replace(reason,'^'||whitespace||'+|'||whitespace||'+$','','g'))NOT BETWEEN 10 AND 2000
    OR reason~forbidden
   THEN RETURN false;END IF;
  END IF;
 END LOOP;
 RETURN true;
END;$fn$;
DO $helper_acl$ DECLARE item record;BEGIN
 FOR item IN SELECT DISTINCT a.grantee FROM pg_proc p
  CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
  WHERE p.oid='rtn_private.valid_reviewed_question_annotations(jsonb,jsonb,text)'::regprocedure AND a.grantee<>p.proowner LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION rtn_private.valid_reviewed_question_annotations(jsonb,jsonb,text) FROM %s',
   CASE WHEN item.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(item.grantee))END);
 END LOOP;
END;$helper_acl$;

DO $narrow_hooks$ DECLARE original record;changed text;anchor text;replacement text;BEGIN
 SELECT * INTO STRICT original FROM pg_temp.rtn_display_old_functions
  WHERE oid='public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)'::regprocedure;
 changed:=original.prosrc;
 anchor:='DECLARE bounds jsonb;';replacement:='DECLARE display_source_sha text;bounds jsonb;';
 IF(length(changed)-length(replace(changed,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_ANCHOR_CHANGED';END IF;
 changed:=replace(changed,anchor,replacement);
 anchor:=' FOR q IN SELECT value FROM jsonb_array_elements(p_questions) LOOP';
 replacement:=E' SELECT sha256 INTO STRICT display_source_sha FROM rtn_private.source_revisions WHERE id=rev.source_revision_id;\n'||anchor;
 IF(length(changed)-length(replace(changed,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_ANCHOR_CHANGED';END IF;
 changed:=replace(changed,anchor,replacement);
 anchor:=$source_match$  THEN RAISE EXCEPTION 'rtn_review_source_mismatch' USING ERRCODE='22023';END IF;$source_match$;
 replacement:=anchor||E'\n  IF NOT rtn_private.valid_reviewed_question_annotations(q,orig,display_source_sha)\n  THEN RAISE EXCEPTION ''rtn_review_annotation_binding_mismatch'' USING ERRCODE=''22023'';END IF;';
 IF(length(changed)-length(replace(changed,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_ANCHOR_CHANGED';END IF;
 changed:=replace(changed,anchor,replacement);
 IF md5(changed)<>'e50a7941472043a907059374189b70a3' THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_POSTIMAGE_CHANGED';END IF;
 EXECUTE replace(original.definition,original.prosrc,changed);

 SELECT * INTO STRICT original FROM pg_temp.rtn_display_old_functions WHERE oid='rtn_private.public_questions(jsonb)'::regprocedure;
 anchor:=$anchor$   FROM jsonb_array_elements(q->'options') WITH ORDINALITY z(o,m))) ORDER BY n),'[]'::jsonb)$anchor$;
 replacement:=$replacement$   FROM jsonb_array_elements(q->'options') WITH ORDINALITY z(o,m)))
  ||CASE WHEN q?'reviewed_display_text' THEN jsonb_build_object('reviewed_display_text',q->>'reviewed_display_text') ELSE '{}'::jsonb END
  ||CASE WHEN q?'training_context' THEN jsonb_build_object('training_context',q->>'training_context') ELSE '{}'::jsonb END ORDER BY n),'[]'::jsonb)$replacement$;
 IF(length(original.prosrc)-length(replace(original.prosrc,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_PROJECTION_ANCHOR_CHANGED';END IF;
 changed:=replace(original.prosrc,anchor,replacement);
 IF md5(changed)<>'27866add34f45276de6de25b16be5928' THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_POSTIMAGE_CHANGED';END IF;
 EXECUTE replace(original.definition,original.prosrc,changed);
END;$narrow_hooks$;

DO $postconditions$ DECLARE helper pg_proc%ROWTYPE;BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_display_old_functions old LEFT JOIN pg_proc actual ON actual.oid=old.oid
  WHERE actual.oid IS NULL OR CASE
   WHEN old.oid='public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)'::regprocedure THEN
    old.catalog-'prosrc' IS DISTINCT FROM to_jsonb(actual)-'prosrc' OR md5(actual.prosrc)<>'e50a7941472043a907059374189b70a3'
   WHEN old.oid='rtn_private.public_questions(jsonb)'::regprocedure THEN
    old.catalog-'prosrc' IS DISTINCT FROM to_jsonb(actual)-'prosrc' OR md5(actual.prosrc)<>'27866add34f45276de6de25b16be5928'
   ELSE old.catalog IS DISTINCT FROM to_jsonb(actual)END)
  OR(SELECT count(*)FROM pg_proc)<>(SELECT count(*)+1 FROM pg_temp.rtn_display_old_functions)
 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_UNEXPECTED_FUNCTION_DELTA';END IF;
 SELECT * INTO STRICT helper FROM pg_proc WHERE oid='rtn_private.valid_reviewed_question_annotations(jsonb,jsonb,text)'::regprocedure;
 IF pg_get_userbyid(helper.proowner)<>'postgres' OR helper.prosecdef OR helper.provolatile<>'i' OR helper.proparallel<>'u'
  OR helper.proacl::text IS DISTINCT FROM '{postgres=X/postgres}'
  OR helper.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
  OR pg_get_function_result(helper.oid)<>'boolean' OR md5(helper.prosrc)<>'b2c27f304c2714edd67267be6139dfdc'
 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_HELPER_AUTHORITY_CHANGED';END IF;
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_display_old_relations old LEFT JOIN pg_class actual ON actual.oid=old.oid
   WHERE actual.oid IS NULL OR old.relowner IS DISTINCT FROM actual.relowner OR old.relacl IS DISTINCT FROM actual.relacl
    OR old.relkind IS DISTINCT FROM actual.relkind OR old.relrowsecurity IS DISTINCT FROM actual.relrowsecurity
    OR old.relforcerowsecurity IS DISTINCT FROM actual.relforcerowsecurity)
  OR(SELECT count(*)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private')
    <>(SELECT count(*)FROM pg_temp.rtn_display_old_relations)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_display_old_policies old LEFT JOIN pg_policy actual ON actual.oid=old.oid
    WHERE actual.oid IS NULL OR old.catalog IS DISTINCT FROM to_jsonb(actual))
  OR(SELECT count(*)FROM pg_policy p WHERE p.polrelid IN(SELECT oid FROM pg_temp.rtn_display_old_relations))
    <>(SELECT count(*)FROM pg_temp.rtn_display_old_policies)
  OR EXISTS(SELECT 1 FROM pg_temp.rtn_display_old_namespace old LEFT JOIN pg_namespace actual ON actual.oid=old.oid
    WHERE actual.oid IS NULL OR old.nspowner IS DISTINCT FROM actual.nspowner OR old.nspacl IS DISTINCT FROM actual.nspacl)
 THEN RAISE EXCEPTION 'RTN_REVIEW_ANNOTATIONS_UNEXPECTED_RELATION_OR_RLS_DELTA';END IF;
END;$postconditions$;
