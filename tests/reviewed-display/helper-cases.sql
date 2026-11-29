-- Focused pure-function checks. Run ONLY in an isolated owned test DB.
-- No migration or production table/function is installed by this test file.
BEGIN;
CREATE TEMP TABLE rtn_annotations_test_context(value boolean)ON COMMIT DROP;
CREATE FUNCTION pg_temp.rtn_annotations_binding(p_question jsonb,p_source_question jsonb,p_source_sha text)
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
CREATE FUNCTION pg_temp.rtn_annotations_old_projection(p_questions jsonb)RETURNS jsonb
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q->>'id','number',q->'number','text',q->>'text',
  'options_origin',coalesce(q->>'options_origin','official'),'expected_correct_count',CASE WHEN jsonb_typeof(q->'correct_option_ids')='array' THEN jsonb_array_length(q->'correct_option_ids') ELSE NULL END,'options',
  (SELECT coalesce(jsonb_agg(jsonb_build_object('id',o->>'id','text',o->>'text') ORDER BY m),'[]'::jsonb)
   FROM jsonb_array_elements(q->'options') WITH ORDINALITY z(o,m))) ORDER BY n),'[]'::jsonb)
 FROM jsonb_array_elements(p_questions) WITH ORDINALITY a(q,n)
$fn$;
CREATE FUNCTION pg_temp.rtn_annotations_new_projection(p_questions jsonb)RETURNS jsonb
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q->>'id','number',q->'number','text',q->>'text',
  'options_origin',coalesce(q->>'options_origin','official'),'expected_correct_count',CASE WHEN jsonb_typeof(q->'correct_option_ids')='array' THEN jsonb_array_length(q->'correct_option_ids') ELSE NULL END,'options',
  (SELECT coalesce(jsonb_agg(jsonb_build_object('id',o->>'id','text',o->>'text') ORDER BY m),'[]'::jsonb)
   FROM jsonb_array_elements(q->'options') WITH ORDINALITY z(o,m)))
  ||CASE WHEN q?'reviewed_display_text' THEN jsonb_build_object('reviewed_display_text',q->>'reviewed_display_text') ELSE '{}'::jsonb END
  ||CASE WHEN q?'training_context' THEN jsonb_build_object('training_context',q->>'training_context') ELSE '{}'::jsonb END ORDER BY n),'[]'::jsonb)
 FROM jsonb_array_elements(p_questions) WITH ORDINALITY a(q,n)
$fn$;

-- Only constructs test inputs; validity is decided by the actual helper body.
CREATE FUNCTION pg_temp.rtn_annotation_question(p_original jsonb,p_field text,p_value text,p_source_sha text)
 RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE review_field text;digest_field text;schema_name text;BEGIN
 IF p_field='reviewed_display_text' THEN
  review_field:='display_review';digest_field:='display_text_sha256';schema_name:='rtn-reviewed-display-v1';
 ELSIF p_field='training_context' THEN
  review_field:='context_review';digest_field:='context_sha256';schema_name:='rtn-training-context-v1';
 ELSE RAISE EXCEPTION 'Unknown test field';END IF;
 RETURN p_original||jsonb_build_object(p_field,p_value,review_field,jsonb_build_object(
  'schema',schema_name,'question_id',p_original->>'id','source_sha256',p_source_sha,
  'canonical_text_sha256',encode(sha256(convert_to(p_original->>'text','UTF8')),'hex'),
  digest_field,encode(sha256(convert_to(p_value,'UTF8')),'hex'),
  'reason','Проверена отдельная учебная аннотация по официальному оригиналу.'));
END;$fn$;

DO $cases$ DECLARE original jsonb;question jsonb;context_question jsonb;both_question jsonb;
 mutant jsonb;projected jsonb;value_field text;review_field text;digest_field text;control text;blank text;
 max_chars integer;source_sha text:='69349ffd501308449e68a7f46caf416808faec2795ae72f8f424f7eea9d49bcc';cases integer:=0;BEGIN
 original:=jsonb_build_object('id','source-q166','number',166,'text','Исходная форму-лировка',
  'options_origin','authorial_training','options',jsonb_build_array(jsonb_build_object('id','a','text','Первый'),jsonb_build_object('id','b','text','Второй')),
  'correct_option_ids',jsonb_build_array('a','b'));
 IF pg_temp.rtn_annotations_binding(original,original,source_sha)IS NOT true THEN RAISE EXCEPTION 'Legacy source changed';END IF;cases:=cases+1;
 FOREACH value_field IN ARRAY ARRAY['reviewed_display_text','training_context'] LOOP
  IF value_field='reviewed_display_text' THEN review_field:='display_review';digest_field:='display_text_sha256';max_chars:=30000;
  ELSE review_field:='context_review';digest_field:='context_sha256';max_chars:=1000;END IF;
  question:=pg_temp.rtn_annotation_question(original,value_field,'Проведение экспертизы промышленной безопасности',source_sha);
  IF pg_temp.rtn_annotations_binding(question,original,source_sha)IS NOT true THEN RAISE EXCEPTION 'Positive annotation rejected:%',value_field;END IF;cases:=cases+1;
  FOR mutant IN SELECT value FROM jsonb_array_elements(jsonb_build_array(
   question-review_field,question-value_field,
   jsonb_set(question,ARRAY[value_field],'null'),jsonb_set(question,ARRAY[value_field],to_jsonb(4)),
   jsonb_set(question,ARRAY[review_field],'[]'),
   jsonb_set(question,ARRAY[review_field,'schema'],to_jsonb('wrong'::text)),
   jsonb_set(question,ARRAY[review_field,'question_id'],to_jsonb('other-question'::text)),
   jsonb_set(question,ARRAY[review_field,'source_sha256'],to_jsonb(repeat('0',64))),
   jsonb_set(question,ARRAY[review_field,'canonical_text_sha256'],to_jsonb(repeat('0',64))),
   jsonb_set(question,ARRAY[review_field,digest_field],to_jsonb(repeat('0',64))),
   jsonb_set(question,ARRAY[review_field,'reason'],to_jsonb('short'::text)),
   jsonb_set(question,ARRAY[review_field,'reason'],to_jsonb(repeat(' ',20))),
   jsonb_set(question,ARRAY[review_field,'reason'],to_jsonb(repeat(U&'\00A0',20))),
   jsonb_set(question,ARRAY[review_field,'extra'],to_jsonb(true)),
   jsonb_set(question,ARRAY[review_field,'reason'],to_jsonb(5)),
   jsonb_set(question,'{text}',to_jsonb('Changed canonical text'::text)),
   jsonb_set(question,'{id}',to_jsonb('other-id'::text)),jsonb_set(question,'{number}',to_jsonb(165))
  ))LOOP
   IF pg_temp.rtn_annotations_binding(mutant,original,source_sha)IS NOT false THEN RAISE EXCEPTION 'Invalid binding accepted:%/case%',value_field,cases;END IF;cases:=cases+1;
  END LOOP;
  FOREACH control IN ARRAY ARRAY[chr(1),chr(9),chr(10),chr(13),chr(31),chr(127),chr(133),U&'\061C',U&'\200B',U&'\200E',U&'\200F',U&'\2028',U&'\2029',U&'\202A',U&'\202E',U&'\2060',U&'\2066',U&'\2069',U&'\FEFF']LOOP
   mutant:=pg_temp.rtn_annotation_question(original,value_field,'До'||control||'после',source_sha);
   IF pg_temp.rtn_annotations_binding(mutant,original,source_sha)IS NOT false THEN RAISE EXCEPTION 'Control accepted:%/case%',value_field,cases;END IF;cases:=cases+1;
   mutant:=jsonb_set(question,ARRAY[review_field,'reason'],to_jsonb('Причина до'||control||'после'));
   IF pg_temp.rtn_annotations_binding(mutant,original,source_sha)IS NOT false THEN RAISE EXCEPTION 'Reason control accepted:%/case%',value_field,cases;END IF;cases:=cases+1;
  END LOOP;
  FOREACH blank IN ARRAY ARRAY['','   ',U&'\00A0',U&'\2000\2005\3000']LOOP
   mutant:=pg_temp.rtn_annotation_question(original,value_field,blank,source_sha);
   IF pg_temp.rtn_annotations_binding(mutant,original,source_sha)IS NOT false THEN RAISE EXCEPTION 'Unicode blank accepted:%',value_field;END IF;cases:=cases+1;
  END LOOP;
  mutant:=pg_temp.rtn_annotation_question(original,value_field,repeat('🙂',max_chars),source_sha);
  IF pg_temp.rtn_annotations_binding(mutant,original,source_sha)IS NOT true THEN RAISE EXCEPTION 'Unicode scalar boundary rejected:%',value_field;END IF;cases:=cases+1;
  mutant:=pg_temp.rtn_annotation_question(original,value_field,repeat('🙂',max_chars+1),source_sha);
  IF pg_temp.rtn_annotations_binding(mutant,original,source_sha)IS NOT false THEN RAISE EXCEPTION 'Unicode scalar overflow accepted:%',value_field;END IF;cases:=cases+1;
 END LOOP;
 question:=pg_temp.rtn_annotation_question(original,'reviewed_display_text','Исправленная формулировка',source_sha);
 context_question:=pg_temp.rtn_annotation_question(original,'training_context','Проведение экспертизы промышленной безопасности',source_sha);
 both_question:=question||context_question;
 IF pg_temp.rtn_annotations_binding(both_question,original,source_sha)IS NOT true THEN RAISE EXCEPTION 'Two valid independent annotations rejected';END IF;cases:=cases+1;
 mutant:=jsonb_set(both_question,'{context_review,source_sha256}',to_jsonb(repeat('0',64)));
 IF pg_temp.rtn_annotations_binding(mutant,original,source_sha)IS NOT false THEN RAISE EXCEPTION 'Valid display masked forged context';END IF;cases:=cases+1;
 mutant:=jsonb_set(both_question,'{display_review,source_sha256}',to_jsonb(repeat('0',64)));
 IF pg_temp.rtn_annotations_binding(mutant,original,source_sha)IS NOT false THEN RAISE EXCEPTION 'Valid context masked forged display';END IF;cases:=cases+1;
 IF pg_temp.rtn_annotations_binding(context_question,original,repeat('0',64))IS NOT false THEN RAISE EXCEPTION 'Actual source mismatch accepted';END IF;cases:=cases+1;
 projected:=pg_temp.rtn_annotations_new_projection(jsonb_build_array(both_question))->0;
 IF projected->>'text' IS DISTINCT FROM original->>'text'
  OR projected->>'reviewed_display_text' IS DISTINCT FROM question->>'reviewed_display_text'
  OR projected->>'training_context' IS DISTINCT FROM context_question->>'training_context'
  OR projected->>'id' IS DISTINCT FROM original->>'id' OR(projected->>'expected_correct_count')::integer<>2
  OR projected?|ARRAY['display_review','context_review','correct_option_ids','canonical_text_sha256','context_sha256','display_text_sha256']
 THEN RAISE EXCEPTION 'Projection changed canonical data or leaked private review';END IF;cases:=cases+1;
 IF pg_temp.rtn_annotations_new_projection(jsonb_build_array(original))
  IS DISTINCT FROM pg_temp.rtn_annotations_old_projection(jsonb_build_array(original))
 THEN RAISE EXCEPTION 'Legacy projection is not exact';END IF;cases:=cases+1;
 RAISE NOTICE 'RTN_REVIEWED_ANNOTATION_PURE_CASES_PASSED:%',cases;
END;$cases$;
ROLLBACK;
