\set ON_ERROR_STOP on
-- Synthetic legacy rows exist BEFORE the bridge's nullable columns/triggers/index are installed.
SET ROLE postgres;
INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser,active)VALUES
 ('cc300000-0000-4000-8000-000000000001','BRIDGE-OLD-SENTINEL','Synthetic historical original','https://www.gosnadzor.ru/service/list/native-bridge-fixture/','https://www.gosnadzor.ru/upload/old-fixture.pdf','a1','industrial-pdf',false);
INSERT INTO rtn_private.banks(id,source_id,code,title,domain)VALUES
 ('cc400000-0000-4000-8000-000000000001','cc300000-0000-4000-8000-000000000001','B.OLD-SENTINEL','Synthetic historical bank','industrial-safety');
INSERT INTO rtn_private.source_revisions(id,source_id,sha256,original_path,media_type,byte_size,document_url)VALUES
 ('cc500000-0000-4000-8000-000000000001','cc300000-0000-4000-8000-000000000001',repeat('d',64),'old-fixture/d.pdf','application/pdf',100,'https://www.gosnadzor.ru/upload/old-fixture.pdf');
INSERT INTO rtn_private.bank_revisions(id,bank_id,source_revision_id,questions,normalized_sha256,normalization_note,question_count)VALUES
 ('cc600000-0000-4000-8000-000000000001','cc400000-0000-4000-8000-000000000001','cc500000-0000-4000-8000-000000000001','[{"id":"oldq","number":1,"text":"Synthetic archived original","options":[]}]',repeat('e',64),'Synthetic historical normalization',1);
INSERT INTO rtn_private.key_sets(id,bank_id,bank_revision_id,questions,display_title,source_generation,review_note,reviewed_by)VALUES
 ('cc700000-0000-4000-8000-000000000001','cc400000-0000-4000-8000-000000000001','cc600000-0000-4000-8000-000000000001','[{"id":"oldq","number":1,"text":"Synthetic archived original","options_origin":"authorial_training","options":[{"id":"a","text":"Synthetic archived answer"}],"correct_option_ids":["a"]}]','Synthetic archived teaching version',1,'Synthetic historical review fixture','81000000-0000-4000-8000-000000000999');
INSERT INTO rtn_private.releases(id,bank_id,key_set_id,effective_from,release_note,published_by)VALUES
 ('cc800000-0000-4000-8000-000000000001','cc400000-0000-4000-8000-000000000001','cc700000-0000-4000-8000-000000000001','2024-01-01','Synthetic historical release fixture','81000000-0000-4000-8000-000000000999');
INSERT INTO rtn_private.assignments(id,organization_id,bank_id,student_id,student_user_id,assigned_by,status)VALUES
 ('cc900000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','cc400000-0000-4000-8000-000000000001','71000000-0000-4000-8000-000000000101','81000000-0000-4000-8000-000000000101','81000000-0000-4000-8000-000000000999','completed');
INSERT INTO rtn_private.attempts(id,organization_id,assignment_id,student_user_id,release_id,title_snapshot,code_snapshot,question_snapshot,key_snapshot,status,started_at,submitted_at,answers,correct,total,score,passed)
 SELECT'cca00000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','cc900000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000101','cc800000-0000-4000-8000-000000000001','Synthetic archived teaching version','B.OLD-SENTINEL',rtn_private.public_questions(questions),questions,'submitted','2024-01-02T00:00:00Z','2024-01-02T00:01:00Z','{"oldq":["a"]}',1,1,100,true FROM rtn_private.key_sets WHERE id='cc700000-0000-4000-8000-000000000001';
DO $capture$DECLARE t text;j jsonb;BEGIN
 FOREACH t IN ARRAY ARRAY['sources','banks','source_revisions','bank_revisions','key_sets','releases','assignments','attempts']LOOP
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(x)ORDER BY id),''[]''::jsonb)FROM rtn_private.%I x',t)INTO j;
  PERFORM lab.keep('bridge.preinstall.'||t,j);
 END LOOP;
END;$capture$;
CREATE FUNCTION lab.bridge_old_rows_exact()RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE t text;before jsonb;after jsonb;projection text;BEGIN
 FOREACH t IN ARRAY ARRAY['sources','banks','source_revisions','bank_revisions','key_sets','releases','assignments','attempts']LOOP
  before:=lab.ctx('bridge.preinstall.'||t);
  projection:=CASE WHEN t='attempts'THEN'to_jsonb(x)-''managed_binding_revision_id''-''managed_enrollment_id''-''managed_learning_epoch'''ELSE'to_jsonb(x)'END;
  EXECUTE format('SELECT coalesce(jsonb_agg(%s ORDER BY id),''[]''::jsonb)FROM rtn_private.%I x WHERE id IN(SELECT(z->>''id'')::uuid FROM jsonb_array_elements($1)z)',projection,t)INTO after USING before;
  IF after IS DISTINCT FROM before THEN RAISE EXCEPTION'preinstall old rows changed: %',t;END IF;
 END LOOP;RETURN true;END;$f$;
