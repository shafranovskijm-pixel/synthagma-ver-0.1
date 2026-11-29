-- OFFLINE NEW guard candidate. Not installed; independent review/new bounded qualification required.
-- Does not write source/questions/keys/releases/attempts/grants/ledger or change any other function.
DO $b11_printed_two_guard$
DECLARE v_oid oid:=to_regprocedure('public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)');
 v_before_header jsonb;v_other_functions jsonb;
 v_postimage constant text:=$b11_review_postimage$CREATE OR REPLACE FUNCTION public.review_rtn_keys(p_bank_id uuid, p_bank_revision_id uuid, p_questions jsonb, p_review_note text, p_module jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE display_source_sha text;bounds jsonb;editorial date;actor uuid;rev rtn_private.bank_revisions;kid uuid;q jsonb;orig jsonb;target_bank uuid:=p_bank_id;target_rev uuid:=p_bank_revision_id;parent rtn_private.banks;full_bank boolean:=coalesce(p_module->>'kind'='full_bank',false);v_title text;generation integer;BEGIN
 PERFORM rtn_private.lock_actor();
 actor:=rtn_private.assert_admin();
 bounds:=rtn_private.normative_bounds(p_module,p_questions);
 SELECT * INTO rev FROM rtn_private.bank_revisions WHERE id=p_bank_revision_id AND bank_id=p_bank_id;
 IF NOT FOUND OR NOT rtn_private.valid_questions(p_questions,true)
  OR((p_module IS NULL OR full_bank) AND jsonb_array_length(p_questions)<>rev.question_count)
  OR(p_module IS NOT NULL AND jsonb_array_length(p_questions)>rev.question_count)
 THEN RAISE EXCEPTION 'rtn_complete_review_required' USING ERRCODE='22023';END IF;
 -- Serialize child coverage numbering and review context with official checks,
 -- normalization corrections, and publication using the same source lock.
 PERFORM 1 FROM rtn_private.sources WHERE id=(SELECT source_id FROM rtn_private.banks WHERE id=p_bank_id) FOR UPDATE;
 SELECT sha256 INTO STRICT display_source_sha FROM rtn_private.source_revisions WHERE id=rev.source_revision_id;
 FOR q IN SELECT value FROM jsonb_array_elements(p_questions) LOOP
  SELECT x INTO orig FROM jsonb_array_elements(rev.questions)x WHERE x->>'id'=q->>'id' AND x->>'text'=q->>'text' AND x->'number'=q->'number';
  IF orig IS NULL
  THEN RAISE EXCEPTION 'rtn_review_source_mismatch' USING ERRCODE='22023';END IF;
  -- This immutable B.1.1 original prints exactly two answers for these six
  -- source numbers. Unknown counts on the other questions remain unknown.
  IF display_source_sha='3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53'
   AND orig->>'number' IN('11','54','61','112','145','162')
   AND jsonb_array_length(q->'correct_option_ids')IS DISTINCT FROM 2
  THEN RAISE EXCEPTION 'rtn_b11_printed_two_answers_required' USING ERRCODE='22023';END IF;
  IF NOT rtn_private.valid_reviewed_question_annotations(q,orig,display_source_sha)
  THEN RAISE EXCEPTION 'rtn_review_annotation_binding_mismatch' USING ERRCODE='22023';END IF;
  IF jsonb_array_length(orig->'options')=0 THEN
   IF q->>'options_origin' IS DISTINCT FROM 'authorial_training' THEN RAISE EXCEPTION 'rtn_authorial_options_must_be_explicit' USING ERRCODE='22023';END IF;
  ELSIF rtn_private.public_questions(jsonb_build_array(orig))->0->'options' IS DISTINCT FROM rtn_private.public_questions(jsonb_build_array(q))->0->'options'
  THEN RAISE EXCEPTION 'rtn_official_options_mismatch' USING ERRCODE='22023';END IF;
 END LOOP;
 IF p_module IS NOT NULL AND NOT rtn_private.valid_materials(p_module->'materials') THEN RAISE EXCEPTION 'rtn_valid_learning_materials_required' USING ERRCODE='22023';END IF;
 IF p_module IS NOT NULL AND NOT full_bank THEN
  IF nullif(btrim(p_module->>'code'),'') IS NULL OR nullif(btrim(p_module->>'title'),'') IS NULL OR nullif(btrim(p_module->>'domain'),'') IS NULL
  OR NOT rtn_private.valid_materials(p_module->'materials') THEN RAISE EXCEPTION 'rtn_invalid_module' USING ERRCODE='22023';END IF;
  SELECT * INTO STRICT parent FROM rtn_private.banks WHERE id=p_bank_id;
  IF parent.parent_bank_id IS NOT NULL THEN RAISE EXCEPTION 'rtn_nested_module_forbidden' USING ERRCODE='22023';END IF;
  INSERT INTO rtn_private.banks(source_id,code,title,domain,parent_bank_id) VALUES(parent.source_id,p_module->>'code',p_module->>'title',p_module->>'domain',parent.id)
   ON CONFLICT(code) DO NOTHING RETURNING id INTO target_bank;
  IF target_bank IS NULL THEN SELECT id INTO target_bank FROM rtn_private.banks WHERE code=p_module->>'code' AND parent_bank_id=parent.id;END IF;
  IF target_bank IS NULL THEN RAISE EXCEPTION 'rtn_module_registration_conflict' USING ERRCODE='40001';END IF;
  INSERT INTO rtn_private.bank_revisions(bank_id,source_revision_id,questions,question_count,parent_bank_revision_id,previous_revision_id,normalization_version,normalized_sha256,normalization_note)
   SELECT target_bank,rev.source_revision_id,subset,jsonb_array_length(p_questions),rev.id,
    (SELECT id FROM rtn_private.bank_revisions p WHERE p.bank_id=target_bank AND p.source_revision_id=rev.source_revision_id ORDER BY normalization_version DESC LIMIT 1),
    coalesce((SELECT max(normalization_version) FROM rtn_private.bank_revisions p WHERE p.bank_id=target_bank AND p.source_revision_id=rev.source_revision_id),0)+1,
    encode(sha256(convert_to(subset::text,'UTF8')),'hex'),'Reviewed module subset of normalization '||rev.id::text
   FROM(SELECT jsonb_agg(x ORDER BY n)subset FROM jsonb_array_elements(rev.questions) WITH ORDINALITY z(x,n) WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(p_questions)q2 WHERE q2->>'id'=x->>'id'))subset_source
   ON CONFLICT(bank_id,parent_bank_revision_id,normalized_sha256) DO NOTHING RETURNING id INTO target_rev;
  IF target_rev IS NULL THEN
   SELECT id INTO target_rev FROM rtn_private.bank_revisions WHERE bank_id=target_bank AND parent_bank_revision_id=rev.id AND question_count=jsonb_array_length(p_questions)
    AND questions=(SELECT jsonb_agg(x ORDER BY n) FROM jsonb_array_elements(rev.questions) WITH ORDINALITY z(x,n) WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(p_questions)q2 WHERE q2->>'id'=x->>'id'));
  END IF;
  IF target_rev IS NULL THEN RAISE EXCEPTION 'rtn_module_coverage_conflict' USING ERRCODE='40001';END IF;
  INSERT INTO rtn_private.pilot_grants(organization_id,bank_id) SELECT organization_id,target_bank FROM rtn_private.pilot_grants WHERE bank_id=parent.id ON CONFLICT DO NOTHING;
 END IF;
 SELECT coalesce(nullif(btrim(p_module->>'title'),''),b.title) INTO v_title FROM rtn_private.banks b WHERE b.id=target_bank;
 SELECT s.source_generation INTO generation FROM rtn_private.banks b JOIN rtn_private.sources s ON s.id=b.source_id WHERE b.id=target_bank;
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn:review:'||target_rev::text,20261114));
 editorial:=rtn_private.editorial_deadline(p_module,clock_timestamp());
 SELECT id INTO kid FROM rtn_private.key_sets WHERE bank_id=target_bank AND bank_revision_id=target_rev AND reviewed_by=actor
  AND questions=p_questions AND materials=coalesce(p_module->'materials','[]') AND editorial_review_before IS NOT DISTINCT FROM editorial AND normative_cutoff_at IS NOT DISTINCT FROM(bounds->>'cutoff_at')::timestamptz AND normative_limits=bounds->'limits' AND display_title=v_title AND source_generation=generation AND review_note=p_review_note ORDER BY reviewed_at,id LIMIT 1;
 IF kid IS NOT NULL THEN RETURN jsonb_build_object('key_set_id',kid,'bank_id',target_bank,'bank_revision_id',target_rev,'key_status','reviewed','reviewed_by',actor,'replayed',true);END IF;
 INSERT INTO rtn_private.key_sets(bank_id,bank_revision_id,questions,materials,display_title,source_generation,review_note,reviewed_by,reviewed_at,normative_cutoff_at,normative_limits,editorial_review_before)
  VALUES(target_bank,target_rev,p_questions,coalesce(p_module->'materials','[]'),v_title,generation,p_review_note,actor,clock_timestamp(),(bounds->>'cutoff_at')::timestamptz,bounds->'limits',editorial) RETURNING id INTO kid;
 RETURN jsonb_build_object('key_set_id',kid,'bank_id',target_bank,'bank_revision_id',target_rev,'key_status','reviewed','reviewed_by',actor,'replayed',false);
END;$function$
$b11_review_postimage$;
BEGIN
 IF current_user<>'postgres'OR v_oid IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.oid=v_oid
   AND p.pronamespace='public'::regnamespace AND p.proname='review_rtn_keys'
   AND pg_get_userbyid(p.proowner)='postgres' AND p.proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
   AND p.prokind='f'AND p.prosecdef AND p.provolatile='v'AND l.lanname='plpgsql'
   AND p.proconfig=ARRAY['search_path=pg_catalog, public'] AND p.prorettype='jsonb'::regtype
   AND p.pronargs=5 AND p.pronargdefaults=1 AND p.proargnames=ARRAY['p_bank_id','p_bank_revision_id','p_questions','p_review_note','p_module']
   AND p.proargmodes IS NULL AND p.proallargtypes IS NULL
   AND md5(p.prosrc)='e50a7941472043a907059374189b70a3'
   AND md5(pg_get_functiondef(p.oid))='af2edee6ac2ff822201dbea1dac93d62')
 THEN RAISE EXCEPTION 'RTN_B11_PRINTED_TWO_REQUIRES_EXACT_FRESH_PREIMAGE';END IF;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT v_before_header FROM pg_proc p WHERE p.oid=v_oid;
 SELECT (SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.oid),'[]'::jsonb)FROM pg_proc p WHERE p.oid<>v_oid) INTO v_other_functions;
 -- pg_get_functiondef has no outer statement separator. Add that separator,
 -- outside the exact proposed definition, before the one dynamic execution.
 EXECUTE v_postimage||';';
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=v_oid
   AND to_jsonb(p)-'prosrc'=v_before_header
   AND md5(p.prosrc)='d03d57d6b3db7cf27908f36ed920187c'
   AND md5(pg_get_functiondef(p.oid))='3830c6adc37bbc00fe151464e201db0c')
  OR v_other_functions IS DISTINCT FROM (SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.oid),'[]'::jsonb)FROM pg_proc p WHERE p.oid<>v_oid)
 THEN RAISE EXCEPTION 'RTN_B11_PRINTED_TWO_POSTIMAGE_OR_OTHER_FUNCTION_CHANGED';END IF;
END;$b11_printed_two_guard$;
