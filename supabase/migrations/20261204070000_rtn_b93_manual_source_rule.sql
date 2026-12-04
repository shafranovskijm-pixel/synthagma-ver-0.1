-- PREPARED ONLY: narrow B.9.3 source-rule schema candidate; not installed.
-- One atomic DO statement: replace one closed CHECK after its exact accepted preimage.
-- No source/bank registration, originals, questions, answers, grants, queues,
-- backoffs, source dates, schedules, releases, attempts or client rows are written.
-- Existing genuine-admin registration/upload/normalization functions are not changed.
DO $b93_closed_rule$
DECLARE
 v_check pg_constraint%ROWTYPE;
 v_sources_before jsonb;v_banks_before jsonb;
 v_metadata_before jsonb;v_metadata_after jsonb;
 v_functions_before jsonb;v_functions_after jsonb;
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('rtn_private') IS NULL
  OR to_regclass('rtn_private.sources') IS NULL OR to_regclass('rtn_private.banks') IS NULL
 THEN RAISE EXCEPTION 'RTN_B93_CHECK_CONTEXT_CHANGED';END IF;
 -- Hold the complete source rows, including all existing backoff fields, stable.
 LOCK TABLE rtn_private.sources IN ACCESS EXCLUSIVE MODE;
 LOCK TABLE rtn_private.banks IN SHARE MODE;
 SELECT * INTO STRICT v_check FROM pg_constraint c
  WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check';
 IF v_check.contype<>'c' OR NOT v_check.convalidated OR v_check.condeferrable OR v_check.condeferred
  OR NOT v_check.conislocal OR v_check.coninhcount<>0 OR v_check.connoinherit OR v_check.conparentid<>0
  OR obj_description(v_check.oid,'pg_constraint') IS NOT NULL
  OR pg_get_constraintdef(v_check.oid,true) IS DISTINCT FROM 'CHECK (trusted_anchor_rule = ANY (ARRAY[''a1''::text, ''energy-xlsx''::text, ''b1-1''::text]))'
  OR EXISTS(SELECT 1 FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)
   AND(pg_get_userbyid(c.relowner)<>'postgres' OR NOT c.relrowsecurity OR c.relforcerowsecurity))
  OR EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
   WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass) AND a.grantee<>c.relowner)
  OR EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass))
 THEN RAISE EXCEPTION 'RTN_B93_CHECK_PREIMAGE_CHANGED';END IF;
 IF EXISTS(SELECT 1 FROM rtn_private.sources WHERE code='rtn-industrial-b9-3-public' OR trusted_anchor_rule='b9-3')
  OR EXISTS(SELECT 1 FROM rtn_private.banks WHERE code IN('B.9.3','Б.9.3'))
 THEN RAISE EXCEPTION 'RTN_B93_SOURCE_ALREADY_PRESENT';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id),'[]'::jsonb) INTO v_sources_before FROM rtn_private.sources s;
 SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.id),'[]'::jsonb) INTO v_banks_before FROM rtn_private.banks b;
 SELECT jsonb_build_object(
  'namespace',(SELECT to_jsonb(n) FROM pg_namespace n WHERE n.oid='rtn_private'::regnamespace),
  'relations',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'columns',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attrelid,a.attnum) FROM pg_attribute a WHERE a.attrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass) AND a.attnum>0 AND NOT a.attisdropped),
  'defaults',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.adrelid,d.adnum),'[]'::jsonb) FROM pg_attrdef d WHERE d.adrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'other_constraints',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass) AND NOT(c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check')),
  'indexes',(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.indexrelid) FROM pg_index i WHERE i.indrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'triggers',(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_trigger t WHERE t.tgrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.oid),'[]'::jsonb) FROM pg_policy p WHERE p.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'comments',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.classoid,d.objoid,d.objsubid),'[]'::jsonb) FROM pg_description d WHERE
   (d.classoid='pg_class'::regclass AND d.objoid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)) OR
   (d.classoid='pg_constraint'::regclass AND d.objoid IN(SELECT c.oid FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass) AND NOT(c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check'))))) INTO v_metadata_before;
 SELECT coalesce(jsonb_agg(jsonb_build_object('catalog',to_jsonb(p),'definition',pg_get_functiondef(p.oid)) ORDER BY p.oid),'[]'::jsonb)
  INTO v_functions_before FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='rtn_private' OR(n.nspname='public' AND p.proname~'(^|_)rtn(_|$)');
 ALTER TABLE rtn_private.sources DROP CONSTRAINT sources_trusted_anchor_rule_check;
 ALTER TABLE rtn_private.sources ADD CONSTRAINT sources_trusted_anchor_rule_check
  CHECK(trusted_anchor_rule IN('a1','energy-xlsx','b1-1','b9-3'));
 SELECT * INTO STRICT v_check FROM pg_constraint c
  WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check';
 IF v_check.contype<>'c' OR NOT v_check.convalidated OR v_check.condeferrable OR v_check.condeferred
  OR NOT v_check.conislocal OR v_check.coninhcount<>0 OR v_check.connoinherit OR v_check.conparentid<>0
  OR obj_description(v_check.oid,'pg_constraint') IS NOT NULL
  OR pg_get_constraintdef(v_check.oid,true) IS DISTINCT FROM 'CHECK (trusted_anchor_rule = ANY (ARRAY[''a1''::text, ''energy-xlsx''::text, ''b1-1''::text, ''b9-3''::text]))'
  OR v_sources_before IS DISTINCT FROM(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id),'[]'::jsonb) FROM rtn_private.sources s)
  OR v_banks_before IS DISTINCT FROM(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.id),'[]'::jsonb) FROM rtn_private.banks b)
 THEN RAISE EXCEPTION 'RTN_B93_CHECK_POSTIMAGE_OR_OLD_ROWS_CHANGED';END IF;
 SELECT jsonb_build_object(
  'namespace',(SELECT to_jsonb(n) FROM pg_namespace n WHERE n.oid='rtn_private'::regnamespace),
  'relations',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'columns',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attrelid,a.attnum) FROM pg_attribute a WHERE a.attrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass) AND a.attnum>0 AND NOT a.attisdropped),
  'defaults',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.adrelid,d.adnum),'[]'::jsonb) FROM pg_attrdef d WHERE d.adrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'other_constraints',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass) AND NOT(c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check')),
  'indexes',(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.indexrelid) FROM pg_index i WHERE i.indrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'triggers',(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_trigger t WHERE t.tgrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.oid),'[]'::jsonb) FROM pg_policy p WHERE p.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
  'comments',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.classoid,d.objoid,d.objsubid),'[]'::jsonb) FROM pg_description d WHERE
   (d.classoid='pg_class'::regclass AND d.objoid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)) OR
   (d.classoid='pg_constraint'::regclass AND d.objoid IN(SELECT c.oid FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass) AND NOT(c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check'))))) INTO v_metadata_after;
 IF v_metadata_before IS DISTINCT FROM v_metadata_after THEN RAISE EXCEPTION 'RTN_B93_OTHER_CATALOG_CHANGED';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('catalog',to_jsonb(p),'definition',pg_get_functiondef(p.oid)) ORDER BY p.oid),'[]'::jsonb)
  INTO v_functions_after FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='rtn_private' OR(n.nspname='public' AND p.proname~'(^|_)rtn(_|$)');
 IF v_functions_before IS DISTINCT FROM v_functions_after THEN RAISE EXCEPTION 'RTN_B93_FUNCTION_METADATA_CHANGED';END IF;
END;$b93_closed_rule$;
