SET ROLE postgres;
-- EXACT QUALIFIED MAIN SOURCE: 20261114123000_rtn_account_erasure.sql
BEGIN;
-- Integrate only RTN-owned personal links into the existing confirmed erasure
-- workflow. This migration NEVER invokes account erasure or deletes an account.

-- SELECT-only live preimage capture, project d57ddcdf-2d1b-42ec-8bfb-3484123b5ff2,
-- 2026-11-14. Preserve existing owner/ACL/config and every unrelated body byte.
CREATE TEMP TABLE rtn_erasure_old_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p)-'prosrc' AS metadata,p.prosrc,pg_get_functiondef(p.oid) AS definition
 FROM pg_proc p WHERE p.oid IN(
  to_regprocedure('public.account_deletion_erase_data(uuid,text)'),
  to_regprocedure('public.account_deletion_snapshot(uuid)'),
  to_regprocedure('public.uc_scoped_journal_personal_counts(uuid)'),
  to_regprocedure('rtn_private.reject_mutation()'),to_regprocedure('rtn_private.freeze_attempt()'),
  to_regprocedure('public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)'),to_regprocedure('public.publish_rtn_release(uuid,date,text)'),
  to_regprocedure('public.save_rtn_settings(uuid,boolean,boolean)'),to_regprocedure('public.request_rtn_source_check(uuid,uuid)'),
  to_regprocedure('public.set_rtn_rollout_stage(text,integer,uuid,text,jsonb)'),to_regprocedure('public.assign_rtn_training(uuid,uuid,uuid[],uuid)'));
DO $preimage$ DECLARE expected record;actual pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'RTN_ERASURE_REQUIRES_EXISTING_POSTGRES_OWNER';END IF;
 FOR expected IN SELECT * FROM(VALUES
  ('public.account_deletion_erase_data(uuid,text)','a13f74f6687fff498ac1628830458560','a496bbcd2154d994c9e83888313a84a3','v','search_path=pg_catalog, public, storage','{postgres=X/postgres,service_role=X/postgres,sandbox_exec_atxwvjxbqjgkbjlhsdch=X/postgres}'),
  ('public.account_deletion_snapshot(uuid)','c6e55ea2001e24e7849875210d44baad','aaa5cc6d382e87fd1b513f0632f7ea2f','s','search_path=pg_catalog, public, storage','{postgres=X/postgres,service_role=X/postgres,sandbox_exec_atxwvjxbqjgkbjlhsdch=X/postgres}'),
  ('public.uc_scoped_journal_personal_counts(uuid)','f8f7b3be7cf578aafc26c66c46864ec9','4824a861df1f690d3c4e6b0e23a5832a','s','search_path=pg_catalog, public','{postgres=X/postgres}')
 )x(signature,body_md5,definition_md5,volatility,config,acl) LOOP
  SELECT * INTO actual FROM pg_proc WHERE oid=to_regprocedure(expected.signature);
  IF actual.oid IS NULL OR md5(actual.prosrc) IS DISTINCT FROM expected.body_md5
   OR md5(pg_get_functiondef(actual.oid)) IS DISTINCT FROM expected.definition_md5
   OR pg_get_userbyid(actual.proowner)<>'postgres' OR actual.proacl::text IS DISTINCT FROM expected.acl
   OR actual.proconfig IS DISTINCT FROM ARRAY[expected.config] OR NOT actual.prosecdef
   OR actual.provolatile::text<>expected.volatility
  THEN RAISE EXCEPTION 'RTN_ERASURE_LIVE_PREIMAGE_OR_AUTHORITY_CHANGED:%',expected.signature;END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_temp.rtn_erasure_old_functions)<>11
  OR to_regprocedure('rtn_private.erase_personal_usage(uuid)') IS NULL
  OR to_regclass('rtn_private.attempt_drafts') IS NULL
 THEN RAISE EXCEPTION 'RTN_ERASURE_REQUIRES_REVIEWED_BASE_QUOTA_AND_DRAFTS';END IF;
 IF md5((SELECT prosrc FROM pg_proc WHERE oid='rtn_private.reject_mutation()'::regprocedure))<>'fc8ca8c8def34c589fdc59179d98031c'
  OR md5((SELECT prosrc FROM pg_proc WHERE oid='rtn_private.freeze_attempt()'::regprocedure))<>'f2234ae90d3c6b90aa47791495ab3efc'
 THEN RAISE EXCEPTION 'RTN_ERASURE_BASE_IMMUTABILITY_PREIMAGE_CHANGED';END IF;
 FOR expected IN SELECT * FROM(VALUES
  ('public.assign_rtn_training(uuid,uuid,uuid[],uuid)','0dab3b01227afaf531635becdf00b200'),
  ('public.publish_rtn_release(uuid,date,text)','8712abd115875f97add8a00d3115197f'),
  ('public.request_rtn_source_check(uuid,uuid)','e736883d1eb95853e65299a19037f284'),
  ('public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)','ccadcd11d2a9f11d7bbe85f32d69b427'),
  ('public.save_rtn_settings(uuid,boolean,boolean)','97aae32458ab9586a0132b9847b2bdf9'),
  ('public.set_rtn_rollout_stage(text,integer,uuid,text,jsonb)','07d9db01a778e728a05c8a98fe7b61fa')
 )x(signature,body_md5) LOOP
  SELECT * INTO actual FROM pg_proc WHERE oid=to_regprocedure(expected.signature);
  IF actual.oid IS NULL OR md5(actual.prosrc) IS DISTINCT FROM expected.body_md5 OR pg_get_userbyid(actual.proowner)<>'postgres'
   OR actual.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
   OR actual.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public'] OR NOT actual.prosecdef OR actual.provolatile<>'v'
  THEN RAISE EXCEPTION 'RTN_ERASURE_WRITER_PREIMAGE_OR_AUTHORITY_CHANGED:%',expected.signature;END IF;
 END LOOP;
END;$preimage$;

-- Actor-attributed writes join the confirmed erasure subject lock before
-- source/organization/rollout locks, and revalidate after waiting.
CREATE FUNCTION rtn_private.lock_actor() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE actor uuid:=auth.uid();BEGIN
 IF NOT rtn_private.actor_allowed() THEN RAISE EXCEPTION 'rtn_active_actor_required' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,42007));
 IF NOT rtn_private.actor_allowed() OR EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=actor)
 THEN RAISE EXCEPTION 'rtn_active_actor_required' USING ERRCODE='42501';END IF;
 RETURN actor;
END;$fn$;
DO $actor_fences$ DECLARE f record;old record;body text;anchor text;replacement text;BEGIN
 FOR f IN SELECT * FROM(VALUES
  ('public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)'),('public.publish_rtn_release(uuid,date,text)'),
  ('public.save_rtn_settings(uuid,boolean,boolean)'),('public.request_rtn_source_check(uuid,uuid)'),
  ('public.set_rtn_rollout_stage(text,integer,uuid,text,jsonb)')
 )x(signature) LOOP
  SELECT * INTO STRICT old FROM pg_temp.rtn_erasure_old_functions WHERE oid=to_regprocedure(f.signature);
  anchor:=E'BEGIN\n';
  IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1
  THEN RAISE EXCEPTION 'RTN_ERASURE_ACTOR_FENCE_ANCHOR_CHANGED:%',f.signature;END IF;
  body:=replace(old.prosrc,anchor,anchor||E' PERFORM rtn_private.lock_actor();\n');
  EXECUTE replace(old.definition,old.prosrc,body);
 END LOOP;
 SELECT * INTO STRICT old FROM pg_temp.rtn_erasure_old_functions WHERE oid='public.assign_rtn_training(uuid,uuid,uuid[],uuid)'::regprocedure;
 anchor:='FOR quota_user IN SELECT DISTINCT p2.user_id FROM public.profiles p2 WHERE p2.id=ANY(p_student_ids) AND p2.organization_id=p_organization_id ORDER BY p2.user_id LOOP';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_ERASURE_ASSIGNMENT_SUBJECT_SET_CHANGED';END IF;
 replacement:='FOR quota_user IN SELECT subject.user_id FROM(SELECT auth.uid() AS user_id UNION SELECT p2.user_id FROM public.profiles p2 WHERE p2.id=ANY(p_student_ids) AND p2.organization_id=p_organization_id)subject ORDER BY subject.user_id LOOP';
 body:=replace(old.prosrc,anchor,replacement);
 anchor:=' PERFORM pg_advisory_xact_lock(hashtextextended(p_organization_id::text,42));';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_ERASURE_ASSIGNMENT_ORGANIZATION_LOCK_CHANGED';END IF;
 body:=replace(body,anchor,E' PERFORM rtn_private.lock_actor();\n PERFORM rtn_private.assert_staff(p_organization_id,''courses.write'');PERFORM rtn_private.assert_staff(p_organization_id,''students.write'');PERFORM rtn_private.assert_entitled(p_organization_id,p_bank_id);\n'||anchor);
 EXECUTE replace(old.definition,old.prosrc,body);
END;$actor_fences$;

CREATE TABLE rtn_private.erasure_contexts(
 backend_pid integer NOT NULL,transaction_id bigint NOT NULL,subject_user_id uuid NOT NULL,
 request_id uuid NOT NULL,PRIMARY KEY(backend_pid,transaction_id,subject_user_id)
);
CREATE TABLE rtn_private.erased_learning_totals(
 organization_id uuid NOT NULL REFERENCES public.organizations(id),bank_id uuid NOT NULL REFERENCES rtn_private.banks(id),
 release_id uuid NOT NULL REFERENCES rtn_private.releases(id),month_start date NOT NULL,
 started_count bigint NOT NULL CHECK(started_count>=0),submitted_count bigint NOT NULL CHECK(submitted_count>=0),
 passed_count bigint NOT NULL CHECK(passed_count>=0),score_sum numeric NOT NULL CHECK(score_sum>=0),
 PRIMARY KEY(organization_id,bank_id,release_id,month_start)
);
ALTER TABLE rtn_private.erasure_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE rtn_private.erased_learning_totals ENABLE ROW LEVEL SECURITY;

-- VOLATILE is intentional: this guard must see a context inserted earlier in
-- the same erasure RPC. It never creates a context or grants erasure authority.
CREATE FUNCTION rtn_private.erasure_allowed(p_user uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT coalesce(p_user IS NOT NULL AND auth.role()='service_role'
 AND current_setting('sintagma.account_deletion_erase_user',true)=p_user::text
 AND EXISTS(SELECT 1 FROM public.account_deletion_revocations r WHERE r.user_id=p_user)
 AND EXISTS(SELECT 1 FROM rtn_private.erasure_contexts c JOIN public.account_deletion_jobs j ON j.id=c.request_id
  WHERE c.backend_pid=pg_backend_pid() AND c.transaction_id=txid_current() AND c.subject_user_id=p_user
   AND j.user_id=p_user AND j.state='cleanup_pending' AND j.consent_version='full-personal-data-v1'),false)
$fn$;

CREATE FUNCTION rtn_private.personal_counts(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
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
   ELSIF t.tablename='key_sets' AND r->>'reviewed_by'=p_user::text THEN v:=r-ARRAY['reviewed_by','review_note'];
   ELSIF t.tablename='releases' AND r->>'published_by'=p_user::text THEN v:=r-ARRAY['published_by','release_note'];
   ELSIF t.tablename='rollout_events' AND r->>'actor_id'=p_user::text THEN v:=r-ARRAY['actor_id','reason','evidence'];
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
END;$fn$;

CREATE FUNCTION rtn_private.organization_retention_count(p_org uuid,p_user uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT(SELECT count(*) FROM rtn_private.assignments WHERE organization_id=p_org)
 +(SELECT count(*) FROM rtn_private.erased_learning_totals WHERE organization_id=p_org)
 +(SELECT count(*) FROM rtn_private.monthly_activity_totals WHERE organization_id=p_org)
 +(SELECT count(*) FROM rtn_private.monthly_used_banks WHERE organization_id=p_org)
 +(SELECT count(*) FROM rtn_private.check_runs WHERE organization_id=p_org AND requested_by IS DISTINCT FROM p_user)
$fn$;

-- Nullable attribution is required to remove the erased editor's identity.
-- Normative originals, questions, materials, release IDs and grades stay frozen.
ALTER TABLE rtn_private.key_sets ALTER COLUMN reviewed_by DROP NOT NULL;
ALTER TABLE rtn_private.releases ALTER COLUMN published_by DROP NOT NULL;
ALTER TABLE rtn_private.rollout_events ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE rtn_private.assignments ALTER COLUMN assigned_by DROP NOT NULL;
ALTER TABLE rtn_private.settings ALTER COLUMN updated_by DROP NOT NULL;
ALTER TABLE rtn_private.check_runs ADD COLUMN requester_erased boolean NOT NULL DEFAULT false;
DO $manual_constraint$ DECLARE name text;BEGIN
 SELECT conname INTO name FROM pg_constraint WHERE conrelid='rtn_private.check_runs'::regclass AND contype='c'
  AND pg_get_constraintdef(oid)='CHECK (((kind = ''manual''::text) = ((organization_id IS NOT NULL) AND (requested_by IS NOT NULL))))';
 IF name IS NULL THEN RAISE EXCEPTION 'RTN_ERASURE_MANUAL_CHECK_CONSTRAINT_CHANGED';END IF;
 EXECUTE format('ALTER TABLE rtn_private.check_runs DROP CONSTRAINT %I',name);
END;$manual_constraint$;
ALTER TABLE rtn_private.check_runs ADD CONSTRAINT rtn_manual_request_attribution CHECK(
 (kind='manual' AND((NOT requester_erased AND organization_id IS NOT NULL AND requested_by IS NOT NULL)
  OR(requester_erased AND requested_by IS NULL)))
 OR(kind IN('daily','weekly') AND organization_id IS NULL AND requested_by IS NULL AND NOT requester_erased)
);

CREATE FUNCTION rtn_private.allowed_redaction(p_table text,p_old jsonb,p_new jsonb) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE subject uuid;allowed text[];BEGIN
 IF p_table='key_sets' THEN
  subject:=(p_old->>'reviewed_by')::uuid;allowed:=ARRAY['reviewed_by','review_note'];
  IF p_new->>'reviewed_by' IS NOT NULL OR p_new->>'review_note' IS DISTINCT FROM 'Авторская атрибуция удалена по подтверждённому запросу.' THEN RETURN false;END IF;
 ELSIF p_table='releases' THEN
  subject:=(p_old->>'published_by')::uuid;allowed:=ARRAY['published_by','release_note'];
  IF p_new->>'published_by' IS NOT NULL OR p_new->>'release_note' IS DISTINCT FROM 'Авторская атрибуция удалена по подтверждённому запросу.' THEN RETURN false;END IF;
 ELSIF p_table='rollout_events' THEN
  subject:=(p_old->>'actor_id')::uuid;allowed:=ARRAY['actor_id','reason','evidence'];
  IF p_new->>'actor_id' IS NOT NULL OR p_new->>'reason' IS DISTINCT FROM 'Авторская атрибуция удалена по подтверждённому запросу.'
   OR p_new->'evidence' IS DISTINCT FROM '{"redacted":true,"basis":"confirmed_account_erasure"}'::jsonb THEN RETURN false;END IF;
 ELSE RETURN false;
 END IF;
 RETURN subject IS NOT NULL AND rtn_private.erasure_allowed(subject) AND p_old-allowed=p_new-allowed;
END;$fn$;

-- Preserve trigger function authority and all normal immutability checks.
DO $immutable_patch$ DECLARE p record;body text;patched text;definition text;BEGIN
 SELECT * INTO STRICT p FROM pg_temp.rtn_erasure_old_functions WHERE oid='rtn_private.reject_mutation()'::regprocedure;
 IF p.prosrc IS DISTINCT FROM ' BEGIN RAISE EXCEPTION ''rtn_history_is_immutable'' USING ERRCODE=''42501'';END;'
 THEN RAISE EXCEPTION 'RTN_ERASURE_IMMUTABLE_GUARD_PREIMAGE_CHANGED';END IF;
 body:=$body$ BEGIN
 IF TG_OP='UPDATE' AND TG_TABLE_SCHEMA='rtn_private'
  AND rtn_private.allowed_redaction(TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW)) THEN RETURN NEW;END IF;
 RAISE EXCEPTION 'rtn_history_is_immutable' USING ERRCODE='42501';END;$body$;
 EXECUTE replace(p.definition,p.prosrc,body);
 SELECT * INTO STRICT p FROM pg_temp.rtn_erasure_old_functions WHERE oid='rtn_private.freeze_attempt()'::regprocedure;
 patched:=replace(p.prosrc,E'BEGIN\n',E'BEGIN\n IF TG_OP=''DELETE'' AND rtn_private.erasure_allowed(OLD.student_user_id) THEN RETURN OLD;END IF;\n');
 IF patched=p.prosrc OR position('NEW.total IS DISTINCT FROM OLD.total' IN p.prosrc)=0
 THEN RAISE EXCEPTION 'RTN_ERASURE_ATTEMPT_GUARD_PREIMAGE_CHANGED';END IF;
 EXECUTE replace(p.definition,p.prosrc,patched);
END;$immutable_patch$;

CREATE FUNCTION rtn_private.personal_link_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $fn$
DECLARE before jsonb:=to_jsonb(OLD);after_row jsonb;subject uuid;allowed text[];BEGIN
 IF TG_OP='DELETE' THEN
  IF TG_TABLE_NAME='assignments' AND rtn_private.erasure_allowed(OLD.student_user_id) THEN RETURN OLD;END IF;
  RAISE EXCEPTION 'rtn_personal_link_delete_requires_confirmed_erasure' USING ERRCODE='42501';
 END IF;
 after_row:=to_jsonb(NEW);
 IF TG_TABLE_NAME='assignments' THEN
  IF NEW.assigned_by IS NOT DISTINCT FROM OLD.assigned_by THEN RETURN NEW;END IF;
  subject:=OLD.assigned_by;allowed:=ARRAY['assigned_by'];
  IF NEW.assigned_by IS NOT NULL THEN RAISE EXCEPTION 'rtn_assignment_attribution_is_immutable' USING ERRCODE='42501';END IF;
 ELSIF TG_TABLE_NAME='settings' THEN
  IF NEW.updated_by IS NOT NULL OR NEW.updated_by IS NOT DISTINCT FROM OLD.updated_by THEN RETURN NEW;END IF;
  subject:=OLD.updated_by;allowed:=ARRAY['updated_by'];
 ELSIF TG_TABLE_NAME='check_runs' THEN
  IF NEW.requested_by IS NOT DISTINCT FROM OLD.requested_by AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id
   AND NEW.requester_erased IS NOT DISTINCT FROM OLD.requester_erased THEN RETURN NEW;END IF;
  subject:=OLD.requested_by;allowed:=ARRAY['requested_by','organization_id','requester_erased','error','result_metadata'];
  IF NEW.requested_by IS NOT NULL OR NEW.organization_id IS NOT NULL OR NOT NEW.requester_erased
   OR NEW.error IS NOT NULL OR NEW.result_metadata IS DISTINCT FROM '{"requester_redacted":true}'::jsonb
  THEN RAISE EXCEPTION 'rtn_check_attribution_redaction_invalid' USING ERRCODE='42501';END IF;
 ELSE RAISE EXCEPTION 'rtn_unknown_personal_link_guard' USING ERRCODE='42501';
 END IF;
 IF subject IS NOT NULL AND rtn_private.erasure_allowed(subject) AND before-allowed=after_row-allowed THEN RETURN NEW;END IF;
 RAISE EXCEPTION 'rtn_personal_link_redaction_requires_confirmed_erasure' USING ERRCODE='42501';
END;$fn$;
CREATE TRIGGER rtn_assignment_personal_link BEFORE UPDATE OR DELETE ON rtn_private.assignments FOR EACH ROW EXECUTE FUNCTION rtn_private.personal_link_guard();
CREATE TRIGGER rtn_settings_personal_link BEFORE UPDATE ON rtn_private.settings FOR EACH ROW EXECUTE FUNCTION rtn_private.personal_link_guard();
CREATE TRIGGER rtn_check_personal_link BEFORE UPDATE ON rtn_private.check_runs FOR EACH ROW EXECUTE FUNCTION rtn_private.personal_link_guard();

CREATE FUNCTION rtn_private.erase_account_links(p_user uuid,p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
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
END;$fn$;

DO $bridges$ DECLARE old record;definition text;body text;anchor text;BEGIN
 SELECT * INTO STRICT old FROM pg_temp.rtn_erasure_old_functions WHERE oid='public.account_deletion_erase_data(uuid,text)'::regprocedure;
 anchor:=' PERFORM pg_advisory_xact_lock(hashtextextended(u::text,42007));';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_ERASURE_CORE_SUBJECT_LOCK_CHANGED';END IF;
 body:=replace(old.prosrc,anchor,anchor||E'\n SELECT organization_id INTO v_org FROM public.profiles WHERE user_id=u;\n IF v_org IS NOT NULL THEN\n  PERFORM pg_advisory_xact_lock(hashtextextended(v_org::text,42));\n  PERFORM 1 FROM public.organizations WHERE id=v_org FOR UPDATE;\n END IF;');
 anchor:=' DELETE FROM public.profiles WHERE user_id=u;';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_ERASURE_EARLY_HOOK_ANCHOR_CHANGED';END IF;
 body:=replace(body,anchor,E' PERFORM rtn_private.erase_account_links(u,j.id);\n'||anchor);
 EXECUTE replace(old.definition,old.prosrc,body);
 SELECT * INTO STRICT old FROM pg_temp.rtn_erasure_old_functions WHERE oid='public.uc_scoped_journal_personal_counts(uuid)'::regprocedure;
 IF right(btrim(old.prosrc),1)=';' THEN RAISE EXCEPTION 'RTN_ERASURE_COUNT_EXPRESSION_CHANGED';END IF;
 body:=E'\n SELECT ('||old.prosrc||E') || rtn_private.personal_counts(p_user)\n';
 EXECUTE replace(old.definition,old.prosrc,body);
 SELECT * INTO STRICT old FROM pg_temp.rtn_erasure_old_functions WHERE oid='public.account_deletion_snapshot(uuid)'::regprocedure;
 body:=old.prosrc;
 anchor:=' IF v_org_shared>0 THEN v_blockers:=';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_ERASURE_ORGANIZATION_SNAPSHOT_ANCHOR_CHANGED';END IF;
 body:=replace(body,anchor,E' v_org_shared:=v_org_shared+rtn_private.organization_retention_count(v_org,p_user_id);\n'||anchor);
 anchor:=' v_categories:=v_categories||jsonb_build_array(jsonb_build_object(''key'',''security_record''';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_ERASURE_PERSONAL_SNAPSHOT_ANCHOR_CHANGED';END IF;
 body:=replace(body,anchor,$addition$ SELECT coalesce(sum((x->>'count')::bigint),0)INTO v_count FROM jsonb_array_elements(rtn_private.personal_counts(p_user_id))x;
 IF v_count>0 THEN v_categories:=v_categories||jsonb_build_array(jsonb_build_object('key','rtn_training','label','Ростехнадзор: личные назначения и попытки удаляются, атрибуция обезличивается; анонимная статистика сохраняется','count',v_count,'action','delete_or_anonymize'));END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(rtn_private.personal_counts(p_user_id))x WHERE x->>'column'='content_reference_requires_review')THEN
  v_blockers:=v_blockers||jsonb_build_array(jsonb_build_object('code','RTN_PERSONAL_CONTENT_RETENTION_REVIEW_REQUIRED','message','Есть личная ссылка в общей учебной редакции. До удаления нужна отдельная проверка; материалы и результаты других лиц не изменяются.'));
 END IF;
$addition$||anchor);
 EXECUTE replace(old.definition,old.prosrc,body);
END;$bridges$;

-- Newly created helpers/tables remain owner-only, including environments with
-- provider-specific default grants. Existing erasure entrypoint ACLs stay exact.
DO $new_acl$ DECLARE r record;g record;BEGIN
 FOR r IN SELECT p.oid,p.proowner,p.oid::regprocedure::text signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='rtn_private' AND p.proname IN('lock_actor','erasure_allowed','personal_counts','organization_retention_count','allowed_redaction','personal_link_guard','erase_account_links') LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT proacl FROM pg_proc WHERE oid=r.oid),acldefault('f',r.proowner)))a WHERE a.grantee<>r.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',r.signature,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
 END LOOP;
 FOR r IN SELECT c.oid,c.relowner,c.oid::regclass::text identity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='rtn_private' AND c.relname IN('erasure_contexts','erased_learning_totals') LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT relacl FROM pg_class WHERE oid=r.oid),acldefault('r',r.relowner)))a WHERE a.grantee<>r.relowner LOOP
   EXECUTE format('REVOKE ALL ON TABLE %s FROM %s',r.identity,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
 END LOOP;
END;$new_acl$;
DO $postimage$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_erasure_old_functions old LEFT JOIN pg_proc p ON p.oid=old.oid WHERE p.oid IS NULL OR to_jsonb(p)-'prosrc' IS DISTINCT FROM old.metadata)
 THEN RAISE EXCEPTION 'RTN_ERASURE_EXISTING_FUNCTION_AUTHORITY_CHANGED';END IF;
 IF position('rtn_private.erase_account_links(u,j.id)' IN pg_get_functiondef('public.account_deletion_erase_data(uuid,text)'::regprocedure))=0
  OR position('rtn_private.personal_counts(p_user)' IN pg_get_functiondef('public.uc_scoped_journal_personal_counts(uuid)'::regprocedure))=0
 THEN RAISE EXCEPTION 'RTN_ERASURE_BRIDGE_INCOMPLETE';END IF;
END;$postimage$;
UPDATE rtn_private.rollout_state SET privacy_integration_ready=true WHERE id=1;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261114124000_rtn_normative_review_admission.sql
BEGIN;
-- A source PDF staying byte-identical does not renew a normative review.
-- Admission uses an immutable, explicitly reviewed deadline, independent of
-- source-check timestamps. Existing active attempts/results remain frozen.
CREATE TEMP TABLE rtn_normative_old_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p)-'prosrc' AS metadata,p.prosrc,pg_get_functiondef(p.oid) AS definition
 FROM pg_proc p WHERE p.oid IN(
  to_regprocedure('public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)'),
  to_regprocedure('public.publish_rtn_release(uuid,date,text)'),
  to_regprocedure('public.assign_rtn_training(uuid,uuid,uuid[],uuid)'),
  to_regprocedure('public.start_rtn_attempt(uuid)'),
  to_regprocedure('public.get_rtn_workspace(uuid)'),
  to_regprocedure('public.get_rtn_student_workspace()'),
  to_regprocedure('public.get_rtn_assignment(uuid)'),
  to_regprocedure('public.get_rtn_editorial_workspace()'));
DO $preimage$ DECLARE expected record;actual pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM rtn_private.rollout_state WHERE quota_integration_ready AND privacy_integration_ready)
  OR to_regprocedure('rtn_private.lock_actor()') IS NULL OR to_regprocedure('rtn_private.erasure_allowed(uuid)') IS NULL
  OR(SELECT count(*) FROM pg_temp.rtn_normative_old_functions)<>8
 THEN RAISE EXCEPTION 'RTN_NORMATIVE_REQUIRES_REVIEWED_QUOTA_DRAFT_PRIVACY';END IF;
 FOR expected IN SELECT * FROM(VALUES
  ('public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)','601100b092669ded55374dd041a53281'),
  ('public.publish_rtn_release(uuid,date,text)','af41bfb9b5a4d33684ace3c77ecc9c74'),
  ('public.assign_rtn_training(uuid,uuid,uuid[],uuid)','b1b0f254074ef2dabdc7dac714c6a52d'),
  ('public.start_rtn_attempt(uuid)','2f10919cb8b5080e3df8817e3d81dc16'),
  ('public.get_rtn_workspace(uuid)','409b1667afb34808dce69499898d3578'),
  ('public.get_rtn_student_workspace()','ac98481d6a0fc2ce233999bae58a9a5b'),
  ('public.get_rtn_assignment(uuid)','28efb5100855d2d709faa7bb50e80e51'),
  ('public.get_rtn_editorial_workspace()','eb3e599346fceba5b6385ee62ebd1c8f')
 )x(signature,body_md5) LOOP
  SELECT * INTO actual FROM pg_proc WHERE oid=to_regprocedure(expected.signature);
  IF actual.oid IS NULL OR md5(actual.prosrc) IS DISTINCT FROM expected.body_md5 OR pg_get_userbyid(actual.proowner)<>'postgres'
   OR actual.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
   OR actual.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public'] OR NOT actual.prosecdef
  THEN RAISE EXCEPTION 'RTN_NORMATIVE_PREIMAGE_OR_AUTHORITY_CHANGED:%',expected.signature;END IF;
 END LOOP;
END;$preimage$;

ALTER TABLE rtn_private.key_sets
 ADD COLUMN normative_cutoff_at timestamptz,
 ADD COLUMN editorial_review_before date,
 ADD COLUMN normative_limits jsonb NOT NULL DEFAULT '[]',
 ADD CONSTRAINT rtn_normative_limits_shape CHECK(jsonb_typeof(normative_limits)='array'
  AND jsonb_array_length(normative_limits)<=100000
  AND((normative_cutoff_at IS NULL AND normative_limits='[]') OR(normative_cutoff_at IS NOT NULL AND jsonb_array_length(normative_limits)>0))),
 ADD CONSTRAINT rtn_editorial_weekly_window CHECK(editorial_review_before IS NULL OR(
  editorial_review_before<=(reviewed_at AT TIME ZONE 'Europe/Moscow')::date+7
  AND normative_cutoff_at IS NOT NULL AND normative_cutoff_at<=editorial_review_before::timestamp AT TIME ZONE 'Europe/Moscow'));
-- No invented historical backfill: a previous review without a declared date
-- remains usable by its already-started frozen attempts, but needs a new review
-- before it can admit a new assignment/attempt. No old row is rewritten.

CREATE FUNCTION rtn_private.normative_bounds(p_module jsonb,p_questions jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE item record;declared text;day date;cutoff timestamptz;minimum timestamptz;limits jsonb:='[]';BEGIN
 IF octet_length(coalesce(p_module,'null')::text)+octet_length(coalesce(p_questions,'null')::text)>33554432
 THEN RAISE EXCEPTION 'rtn_normative_metadata_too_large' USING ERRCODE='22023';END IF;
 -- Traverse objects/arrays only. The exact path and declared field distinguish
 -- an editorial review deadline from a document's declared validity limit.
 FOR item IN
  WITH RECURSIVE nodes(value,path,depth) AS(
   SELECT jsonb_build_object('module',p_module,'questions',p_questions),ARRAY[]::text[],0
   UNION ALL
   SELECT child.value,n.path||child.key,n.depth+1 FROM nodes n
   CROSS JOIN LATERAL(
    SELECT key,value FROM jsonb_each(CASE WHEN jsonb_typeof(n.value)='object' THEN n.value ELSE '{}'::jsonb END)
    UNION ALL
    SELECT (ordinality-1)::text,value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(n.value)='array' THEN n.value ELSE '[]'::jsonb END) WITH ORDINALITY
   )child WHERE n.depth<32 AND jsonb_typeof(child.value) IN('object','array')
  )
  SELECT n.path,e.key,e.value,n.value->>'url' source_url FROM nodes n
  CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(n.value)='object' THEN n.value ELSE '{}'::jsonb END)e
  WHERE e.key IN('valid_until','normative_valid_until','review_before','review_required_before')
  ORDER BY n.path,e.key
 LOOP
  IF jsonb_typeof(item.value) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'rtn_invalid_normative_date' USING ERRCODE='22023';END IF;
  declared:=item.value#>>'{}';
  IF declared !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR left(declared,4)='0000'
  THEN RAISE EXCEPTION 'rtn_invalid_normative_date' USING ERRCODE='22023';END IF;
  BEGIN day:=declared::date;EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
   RAISE EXCEPTION 'rtn_invalid_normative_date' USING ERRCODE='22023';END;
  IF to_char(day,'YYYY-MM-DD')<>declared THEN RAISE EXCEPTION 'rtn_invalid_normative_date' USING ERRCODE='22023';END IF;
  cutoff:=day::timestamp AT TIME ZONE 'Europe/Moscow';
  IF minimum IS NULL OR cutoff<minimum THEN minimum:=cutoff;END IF;
  limits:=limits||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('path',item.path||item.key,'field',item.key,'date',declared,
   'kind',CASE WHEN item.key IN('review_before','review_required_before') THEN 'editorial_review' ELSE 'declared_validity' END,
   'source_url',CASE WHEN item.source_url ~ '^https?://' THEN left(item.source_url,4000) END,'exclusive',true,'timezone','Europe/Moscow')));
  IF jsonb_array_length(limits)>100000 THEN RAISE EXCEPTION 'rtn_normative_metadata_too_large' USING ERRCODE='22023';END IF;
 END LOOP;
 -- Deep containers cannot silently hide an earlier deadline.
 IF EXISTS(WITH RECURSIVE nodes(value,depth) AS(
  SELECT jsonb_build_object('module',p_module,'questions',p_questions),0
  UNION ALL SELECT child.value,n.depth+1 FROM nodes n CROSS JOIN LATERAL(
   SELECT value FROM jsonb_each(CASE WHEN jsonb_typeof(n.value)='object' THEN n.value ELSE '{}'::jsonb END)
   UNION ALL SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(n.value)='array' THEN n.value ELSE '[]'::jsonb END)
  )child WHERE n.depth<33 AND jsonb_typeof(child.value) IN('object','array')
 )SELECT 1 FROM nodes WHERE depth=33)
 THEN RAISE EXCEPTION 'rtn_normative_metadata_too_deep' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('cutoff_at',minimum,'limits',limits);
END;$fn$;

CREATE FUNCTION rtn_private.editorial_deadline(p_module jsonb,p_reviewed_at timestamptz) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
DECLARE value date;BEGIN
 IF NOT coalesce(p_module?'review_before',false) THEN RETURN NULL;END IF;
 -- normative_bounds validates the exact ISO calendar date before this helper
 -- is used. A nested evidence review date cannot substitute for this field.
 IF p_reviewed_at IS NULL OR jsonb_typeof(p_module->'review_before') IS DISTINCT FROM 'string'
  OR(p_module->>'review_before') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 THEN RAISE EXCEPTION 'rtn_invalid_normative_date' USING ERRCODE='22023';END IF;
 BEGIN value:=(p_module->>'review_before')::date;EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
  RAISE EXCEPTION 'rtn_invalid_normative_date' USING ERRCODE='22023';END;
 IF value>(p_reviewed_at AT TIME ZONE 'Europe/Moscow')::date+7
 THEN RAISE EXCEPTION 'rtn_editorial_review_deadline_exceeds_week' USING ERRCODE='22023';END IF;
 RETURN value;
END;$fn$;
CREATE FUNCTION rtn_private.normative_current(p_key_set uuid,p_at timestamptz) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT coalesce((SELECT editorial_review_before IS NOT NULL
  AND editorial_review_before<=(reviewed_at AT TIME ZONE 'Europe/Moscow')::date+7
  AND normative_cutoff_at IS NOT NULL AND p_at<normative_cutoff_at
  AND p_at<editorial_review_before::timestamp AT TIME ZONE 'Europe/Moscow'
  FROM rtn_private.key_sets WHERE id=p_key_set),false)
$fn$;
CREATE FUNCTION rtn_private.assert_normative_current(p_key_set uuid,p_at timestamptz) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE cutoff timestamptz;editorial date;BEGIN
 SELECT normative_cutoff_at,editorial_review_before INTO cutoff,editorial FROM rtn_private.key_sets WHERE id=p_key_set;
 IF NOT FOUND OR NOT rtn_private.normative_current(p_key_set,p_at) THEN
  RAISE EXCEPTION 'rtn_normative_review_required' USING ERRCODE='22023',DETAIL=CASE WHEN editorial IS NULL THEN 'weekly_editorial_review_deadline_required' ELSE 'review_deadline_reached' END;
 END IF;
END;$fn$;
CREATE FUNCTION rtn_private.assert_bank_normative_current(p_bank uuid,p_at timestamptz) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE key_set uuid;BEGIN
 -- Select the latest applicable edition FIRST. Filtering by freshness here
 -- would silently fall back to an older edition, which is forbidden.
 SELECT key_set_id INTO key_set FROM rtn_private.releases WHERE bank_id=p_bank AND effective_from<=(p_at AT TIME ZONE 'Europe/Moscow')::date
  ORDER BY effective_from DESC,published_at DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_released_bank_required' USING ERRCODE='22023';END IF;
 PERFORM rtn_private.assert_normative_current(key_set,p_at);
END;$fn$;

DO $hooks$ DECLARE old record;body text;anchor text;BEGIN
 SELECT * INTO STRICT old FROM pg_temp.rtn_normative_old_functions WHERE oid='public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)'::regprocedure;
 body:=replace(old.prosrc,'DECLARE actor uuid;','DECLARE bounds jsonb;editorial date;actor uuid;');
 anchor:=' actor:=rtn_private.assert_admin();';
 body:=replace(body,anchor,anchor||E'\n bounds:=rtn_private.normative_bounds(p_module,p_questions);');
 anchor:='AND questions=p_questions AND materials=coalesce(p_module->''materials'',''[]'')';
 body:=replace(body,' SELECT id INTO kid FROM rtn_private.key_sets',E' editorial:=rtn_private.editorial_deadline(p_module,clock_timestamp());\n SELECT id INTO kid FROM rtn_private.key_sets');
 body:=replace(body,anchor,anchor||' AND editorial_review_before IS NOT DISTINCT FROM editorial AND normative_cutoff_at IS NOT DISTINCT FROM(bounds->>''cutoff_at'')::timestamptz AND normative_limits=bounds->''limits''');
 body:=replace(body,'INSERT INTO rtn_private.key_sets(bank_id,bank_revision_id,questions,materials,display_title,source_generation,review_note,reviewed_by)',
  'INSERT INTO rtn_private.key_sets(bank_id,bank_revision_id,questions,materials,display_title,source_generation,review_note,reviewed_by,reviewed_at,normative_cutoff_at,normative_limits,editorial_review_before)');
 body:=replace(body,'v_title,generation,p_review_note,actor) RETURNING id INTO kid;',
  'v_title,generation,p_review_note,actor,clock_timestamp(),(bounds->>''cutoff_at'')::timestamptz,bounds->''limits'',editorial) RETURNING id INTO kid;');
 IF body=old.prosrc OR position('normative_limits=bounds' IN body)=0 OR position('bounds->''limits'',editorial) RETURNING' IN body)=0
 THEN RAISE EXCEPTION 'RTN_NORMATIVE_REVIEW_ANCHOR_CHANGED';END IF;
 EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_normative_old_functions WHERE oid='public.publish_rtn_release(uuid,date,text)'::regprocedure;
 anchor:=' INSERT INTO rtn_private.releases(bank_id,key_set_id,effective_from,release_note,published_by)';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_NORMATIVE_PUBLICATION_ANCHOR_CHANGED';END IF;
 body:=replace(old.prosrc,anchor,E' PERFORM rtn_private.assert_normative_current(k.id,greatest(clock_timestamp(),p_effective_from::timestamp AT TIME ZONE ''Europe/Moscow''));\n'||anchor);
 EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_normative_old_functions WHERE oid='public.assign_rtn_training(uuid,uuid,uuid[],uuid)'::regprocedure;
 anchor:=E' FOR sid IN SELECT DISTINCT unnest(p_student_ids) LOOP';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_NORMATIVE_ASSIGNMENT_ANCHOR_CHANGED';END IF;
 body:=replace(old.prosrc,anchor,E' PERFORM rtn_private.assert_bank_normative_current(p_bank_id,clock_timestamp());\n'||anchor);
 EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_normative_old_functions WHERE oid='public.start_rtn_attempt(uuid)'::regprocedure;
 anchor:='  INSERT INTO rtn_private.attempts(organization_id,assignment_id,student_user_id,release_id,title_snapshot,code_snapshot,question_snapshot,key_snapshot,total)';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_NORMATIVE_START_ANCHOR_CHANGED';END IF;
 body:=replace(old.prosrc,anchor,E'  PERFORM rtn_private.assert_normative_current(k.id,clock_timestamp());\n'||anchor);
 body:=replace(body,'WHERE bank_id=a.bank_id AND effective_from<=(now() AT TIME ZONE ''Europe/Moscow'')::date',
  'WHERE bank_id=a.bank_id AND effective_from<=(clock_timestamp() AT TIME ZONE ''Europe/Moscow'')::date');
 EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_normative_old_functions WHERE oid='public.get_rtn_workspace(uuid)'::regprocedure;
 body:=replace(old.prosrc,'''available_for_training'',r.id IS NOT NULL AND rtn_private.entitled(p_organization_id,b.id)',
  '''normative_status'',CASE WHEN rtn_private.normative_current(active_k.id,clock_timestamp()) THEN ''current'' ELSE ''review_required'' END,''normative_cutoff_at'',CASE WHEN active_k.editorial_review_before IS NOT NULL THEN active_k.normative_cutoff_at END,'||E'\n  '||
  '''available_for_training'',r.id IS NOT NULL AND rtn_private.entitled(p_organization_id,b.id) AND rtn_private.normative_current(active_k.id,clock_timestamp())');
 IF body=old.prosrc THEN RAISE EXCEPTION 'RTN_NORMATIVE_WORKSPACE_ANCHOR_CHANGED';END IF;EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_normative_old_functions WHERE oid='public.get_rtn_student_workspace()'::regprocedure;
 anchor:='''access_allowed'',rtn_private.entitled(a.organization_id,b.id),';
 body:=replace(old.prosrc,anchor,anchor||E'\n  ''can_start'',rtn_private.entitled(a.organization_id,b.id) AND rtn_private.normative_current(current_k.id,clock_timestamp()),\n  ''normative_status'',CASE WHEN rtn_private.normative_current(current_k.id,clock_timestamp()) THEN ''current'' ELSE ''review_required'' END,''normative_cutoff_at'',CASE WHEN current_k.editorial_review_before IS NOT NULL THEN current_k.normative_cutoff_at END,''last_attempt_status'',t.status,');
 IF body=old.prosrc THEN RAISE EXCEPTION 'RTN_NORMATIVE_STUDENT_ANCHOR_CHANGED';END IF;EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_normative_old_functions WHERE oid='public.get_rtn_assignment(uuid)'::regprocedure;
 anchor:='''status'',a.status),';
 body:=replace(old.prosrc,anchor,'''status'',a.status,''can_start'',rtn_private.normative_current(k.id,clock_timestamp()),''normative_status'',CASE WHEN rtn_private.normative_current(k.id,clock_timestamp()) THEN ''current'' ELSE ''review_required'' END,''normative_cutoff_at'',CASE WHEN k.editorial_review_before IS NOT NULL THEN k.normative_cutoff_at END),');
 IF body=old.prosrc THEN RAISE EXCEPTION 'RTN_NORMATIVE_ASSIGNMENT_DETAIL_ANCHOR_CHANGED';END IF;EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_normative_old_functions WHERE oid='public.get_rtn_editorial_workspace()'::regprocedure;
 anchor:='''material_count'',jsonb_array_length(k.materials),';
 body:=replace(old.prosrc,anchor,anchor||'''normative_status'',CASE WHEN rtn_private.normative_current(k.id,clock_timestamp()) THEN ''current'' ELSE ''review_required'' END,''normative_cutoff_at'',k.normative_cutoff_at,''editorial_review_before'',k.editorial_review_before,''normative_limits'',k.normative_limits,');
 IF body=old.prosrc THEN RAISE EXCEPTION 'RTN_NORMATIVE_EDITORIAL_ANCHOR_CHANGED';END IF;EXECUTE replace(old.definition,old.prosrc,body);
END;$hooks$;

-- Provider-specific default grants must not expose a new private helper.
DO $new_acl$ DECLARE r record;g record;BEGIN
 FOR r IN SELECT p.oid,p.proowner,p.oid::regprocedure::text signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='rtn_private' AND p.proname IN('normative_bounds','editorial_deadline','normative_current','assert_normative_current','assert_bank_normative_current') LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT proacl FROM pg_proc WHERE oid=r.oid),acldefault('f',r.proowner)))a WHERE a.grantee<>r.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',r.signature,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
 END LOOP;
END;$new_acl$;
DO $postimage$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_normative_old_functions old LEFT JOIN pg_proc p ON p.oid=old.oid WHERE p.oid IS NULL OR to_jsonb(p)-'prosrc' IS DISTINCT FROM old.metadata)
 THEN RAISE EXCEPTION 'RTN_NORMATIVE_EXISTING_FUNCTION_AUTHORITY_CHANGED';END IF;
END;$postimage$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261114121000_rtn_source_scheduler.sql
BEGIN;
-- Provider-owned atomic payload: RTN scheduling is configured ONLY through
-- supabase--create_http_schedule after the managed cron_auth helper is ready.
-- Declarative desired state lives beside rtn-source-cron/schedule.json.
-- This preflight does not create/rotate a Vault secret, hand-author an HTTP
-- cron command, alter an old schedule, or grant any browser cron authority.
DO $ready$ BEGIN
 IF to_regprocedure('public.enqueue_due_rtn_checks()') IS NULL
  OR to_regprocedure('public.claim_rtn_check(uuid)') IS NULL
  OR to_regprocedure('public.complete_rtn_check(uuid,uuid,jsonb)') IS NULL
  OR NOT EXISTS(SELECT 1 FROM rtn_private.rollout_state WHERE id=1 AND quota_integration_ready AND privacy_integration_ready)
  OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='rtn_private' AND table_name='key_sets' AND column_name='editorial_review_before')
 THEN RAISE EXCEPTION 'RTN_MANAGED_SCHEDULER_REQUIRES_COMPLETE_REVIEWED_SCHEMA';END IF;
END;$ready$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261120130000_rtn_global_updates.sql
BEGIN;
-- Shared public-source RTN update metadata only. No personal subscription,
-- delivery, ingestion authority, source fetch, historical projection or schedule
-- is enabled here. Existing course/result/RTN history and guards are untouched.
CREATE TEMP TABLE rtn_updates_existing_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p) AS catalog FROM pg_proc p;
DO $precondition$ DECLARE expected record;actual pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' OR to_regclass('rtn_private.rollout_state') IS NULL
  OR to_regprocedure('rtn_private.assert_staff(uuid,text)') IS NULL
  OR to_regprocedure('rtn_private.assert_entitled(uuid,uuid)') IS NULL
  OR to_regprocedure('rtn_private.entitled(uuid,uuid)') IS NULL
  OR to_regprocedure('rtn_private.personal_counts(uuid)') IS NULL
  OR to_regprocedure('rtn_private.lock_actor()') IS NULL
 THEN RAISE EXCEPTION 'RTN_UPDATES_REQUIRES_INSTALLED_REVIEWED_BASE';END IF;
 IF to_regclass('rtn_private.news_sources') IS NOT NULL OR to_regclass('rtn_private.update_events') IS NOT NULL
  OR to_regprocedure('public.get_rtn_updates(uuid,text,text,bigint,integer)') IS NOT NULL
  OR to_regprocedure('public.get_rtn_update(uuid,uuid)') IS NOT NULL
  OR to_regprocedure('public.get_rtn_update_summary(uuid)') IS NOT NULL
 THEN RAISE EXCEPTION 'RTN_UPDATES_ALREADY_EXISTS_REQUIRES_READBACK';END IF;
 -- Bound to root's SELECT-only actual managed authority capture20Nov10:33UTC.
 -- These bodies/authorities are required, never replaced by this migration.
 FOR expected IN SELECT * FROM(VALUES
  ('rtn_private.actor_allowed()','6adb3d9af11b2c5c07826dccb18f871a','s'),
  ('rtn_private.assert_entitled(uuid,uuid)','3830455633b8df1b36aeb684201c65ca','s'),
  ('rtn_private.assert_staff(uuid,text)','7821002b867b0a082c7798a382d3a70d','s'),
  ('rtn_private.personal_counts(uuid)','e3e42d1bd3065bbcff2cd2a75a59d3b4','s'),
  ('rtn_private.lock_actor()','d5723b819f698349820eeac316b0a668','v'),
  ('rtn_private.organization_retention_count(uuid,uuid)','78763e875bcada85981df96922d1f0c9','s'),
  ('rtn_private.erase_account_links(uuid,uuid)','54a692cd9a6d72451f896242a595b88e','v')
 )x(signature,body_md5,volatility) LOOP
  SELECT * INTO actual FROM pg_proc WHERE oid=to_regprocedure(expected.signature);
  IF actual.oid IS NULL OR md5(actual.prosrc) IS DISTINCT FROM expected.body_md5
   OR NOT actual.prosecdef OR actual.provolatile::text IS DISTINCT FROM expected.volatility
   OR pg_get_userbyid(actual.proowner)<>'postgres' OR actual.proacl::text IS DISTINCT FROM '{postgres=X/postgres}'
   OR actual.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
  THEN RAISE EXCEPTION 'RTN_UPDATES_AUTHORITY_PREIMAGE_CHANGED:%',expected.signature;END IF;
 END LOOP;
END;$precondition$;

-- A fixed identity rather than a caller-selected address. RSS is a finite
-- discovery window; no successful RSS fetch can prove complete archive coverage.
CREATE TABLE rtn_private.news_sources(
 id smallint PRIMARY KEY CHECK(id=1),
 code text NOT NULL UNIQUE CHECK(code='official-news-rss'),
 feed_url text NOT NULL CHECK(feed_url='https://www.gosnadzor.ru/news/rss/'),
 title text NOT NULL CHECK(title='Новости Ростехнадзора'),
 last_checked_at timestamptz,last_success_at timestamptz,
 last_status text NOT NULL DEFAULT 'never_checked' CHECK(last_status IN('never_checked','success','partial','error','blocked')),
 coverage_kind text NOT NULL DEFAULT 'unknown' CHECK(coverage_kind IN('unknown','finite_rss_window','verified_archive_interval')),
 coverage_from timestamptz,coverage_until timestamptz,
 last_error_code text CHECK(last_error_code IS NULL OR last_error_code ~ '^RTN_NEWS_[A-Z0-9_]{1,80}$'),
 CHECK(last_success_at IS NULL OR(last_checked_at IS NOT NULL AND last_success_at<=last_checked_at)),
 CHECK((coverage_from IS NULL)=(coverage_until IS NULL)),
 CHECK(coverage_from IS NULL OR coverage_from<=coverage_until),
 CHECK(coverage_kind<>'verified_archive_interval' OR coverage_from IS NOT NULL),
 CHECK(last_status NOT IN('error','blocked') OR last_error_code IS NOT NULL)
);
INSERT INTO rtn_private.news_sources(id,code,feed_url,title)
 VALUES(1,'official-news-rss','https://www.gosnadzor.ru/news/rss/','Новости Ростехнадзора');

-- One append-only UUID resolves the same event in the feed, homepage and future
-- personal delivery. No actor, organization, recipient, arbitrary JSON/HTML,
-- original file path or answer payload is copied into this global catalogue.
CREATE TABLE rtn_private.update_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE CHECK(sequence BETWEEN 1 AND 9007199254740991),
 kind text NOT NULL CHECK(kind IN('news','source_change','bank_release')),
 topic text NOT NULL CHECK(topic ~ '^[a-z][a-z0-9_-]{0,63}$'),
 event_key text NOT NULL CHECK(length(event_key) BETWEEN 1 AND 1024),
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 previous_event_id uuid UNIQUE REFERENCES rtn_private.update_events(id),
 news_source_id smallint REFERENCES rtn_private.news_sources(id),
 bank_id uuid REFERENCES rtn_private.banks(id),
 source_revision_id uuid REFERENCES rtn_private.source_revisions(id),
 release_id uuid REFERENCES rtn_private.releases(id),
 canonical_url text NOT NULL CHECK(length(canonical_url)<=2048),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 1000 AND title !~ '[<>[:cntrl:]]'),
 source_excerpt text NOT NULL DEFAULT '' CHECK(length(source_excerpt)<=600 AND source_excerpt !~ '[<>[:cntrl:]]'),
 own_summary text NOT NULL DEFAULT '' CHECK(length(own_summary)<=600 AND own_summary !~ '[<>[:cntrl:]]'),
 published_at timestamptz,effective_from date,
 observed_at timestamptz NOT NULL DEFAULT now(),
 historical boolean NOT NULL DEFAULT true,
 notifiable boolean NOT NULL DEFAULT false CHECK(NOT historical OR NOT notifiable),
 UNIQUE(kind,event_key,content_sha256),
 CHECK((kind='news' AND news_source_id IS NOT NULL AND news_source_id=1 AND bank_id IS NULL AND source_revision_id IS NULL AND release_id IS NULL
   AND published_at IS NOT NULL AND effective_from IS NULL
   AND topic IN('general','industrial-safety','energy_supervision_knowledge_check')
   AND canonical_url ~ '^https://www[.]gosnadzor[.]ru/news/[1-9][0-9]{0,5}/[1-9][0-9]{0,11}/$'
   AND event_key=canonical_url)
  OR(kind='source_change' AND news_source_id IS NULL AND bank_id IS NOT NULL AND source_revision_id IS NOT NULL
   AND release_id IS NULL AND previous_event_id IS NULL AND published_at IS NULL AND effective_from IS NULL)
  OR(kind='bank_release' AND news_source_id IS NULL AND bank_id IS NOT NULL AND source_revision_id IS NOT NULL
   AND release_id IS NOT NULL AND previous_event_id IS NULL AND published_at IS NOT NULL AND effective_from IS NOT NULL))
);
CREATE UNIQUE INDEX rtn_updates_first_version ON rtn_private.update_events(kind,event_key) WHERE previous_event_id IS NULL;
CREATE INDEX rtn_updates_feed_cursor ON rtn_private.update_events(sequence DESC);
CREATE INDEX rtn_updates_kind_topic_cursor ON rtn_private.update_events(kind,topic,sequence DESC);
ALTER TABLE rtn_private.news_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE rtn_private.update_events ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION rtn_private.validate_update_event() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $fn$
DECLARE prior rtn_private.update_events%ROWTYPE;b rtn_private.banks%ROWTYPE;sr rtn_private.source_revisions%ROWTYPE;
 r rtn_private.releases%ROWTYPE;actual_source uuid;BEGIN
 -- Serialize first/correction insertions by the canonical identity. Unique
 -- constraints still reject duplicate content and competing successor versions.
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.kind||':'||NEW.event_key,42020));
 IF NEW.previous_event_id IS NOT NULL THEN
  SELECT * INTO prior FROM rtn_private.update_events WHERE id=NEW.previous_event_id;
  IF prior.id IS NULL OR prior.kind IS DISTINCT FROM NEW.kind OR prior.event_key IS DISTINCT FROM NEW.event_key
   OR prior.sequence>=NEW.sequence OR prior.content_sha256=NEW.content_sha256
   OR EXISTS(SELECT 1 FROM rtn_private.update_events WHERE kind=NEW.kind AND event_key=NEW.event_key AND sequence>prior.sequence)
  THEN RAISE EXCEPTION 'rtn_update_correction_requires_current_same_identity' USING ERRCODE='23514';END IF;
 END IF;
 IF NEW.kind<>'news' THEN
  SELECT * INTO b FROM rtn_private.banks WHERE id=NEW.bank_id;
  SELECT * INTO sr FROM rtn_private.source_revisions WHERE id=NEW.source_revision_id;
  IF b.id IS NULL OR sr.id IS NULL OR b.source_id IS DISTINCT FROM sr.source_id
   OR NEW.topic IS DISTINCT FROM b.domain OR NEW.canonical_url IS DISTINCT FROM sr.document_url
   OR NEW.content_sha256 IS DISTINCT FROM sr.sha256
  THEN RAISE EXCEPTION 'rtn_update_requires_exact_bank_source' USING ERRCODE='23514';END IF;
  IF NEW.kind='source_change' THEN
   IF NEW.event_key IS DISTINCT FROM NEW.bank_id::text||':'||NEW.source_revision_id::text
   THEN RAISE EXCEPTION 'rtn_update_source_identity_invalid' USING ERRCODE='23514';END IF;
  ELSE
   SELECT * INTO r FROM rtn_private.releases WHERE id=NEW.release_id;
   SELECT br.source_revision_id INTO actual_source FROM rtn_private.key_sets k
    JOIN rtn_private.bank_revisions br ON br.id=k.bank_revision_id WHERE k.id=r.key_set_id;
   IF r.id IS NULL OR r.bank_id IS DISTINCT FROM NEW.bank_id OR actual_source IS DISTINCT FROM NEW.source_revision_id
    OR NEW.event_key IS DISTINCT FROM NEW.release_id::text OR NEW.published_at IS DISTINCT FROM r.published_at
    OR NEW.effective_from IS DISTINCT FROM r.effective_from
   THEN RAISE EXCEPTION 'rtn_update_requires_exact_published_release' USING ERRCODE='23514';END IF;
  END IF;
 END IF;
 RETURN NEW;
END;$fn$;
CREATE FUNCTION rtn_private.reject_update_event_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $fn$
BEGIN RAISE EXCEPTION 'rtn_update_history_is_immutable' USING ERRCODE='42501';END;$fn$;
CREATE TRIGGER rtn_updates_validate BEFORE INSERT ON rtn_private.update_events
 FOR EACH ROW EXECUTE FUNCTION rtn_private.validate_update_event();
CREATE TRIGGER rtn_updates_immutable BEFORE UPDATE OR DELETE ON rtn_private.update_events
 FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_update_event_mutation();
CREATE TRIGGER rtn_updates_no_truncate BEFORE TRUNCATE ON rtn_private.update_events
 FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_update_event_mutation();

-- This projection is explicit so future internal columns cannot leak to a
-- browser. It contains no unread count or personal notification semantics.
CREATE FUNCTION rtn_private.update_event_payload(e rtn_private.update_events) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('id',e.id,'sequence',e.sequence,'kind',e.kind,'topic',e.topic,
  'previous_event_id',e.previous_event_id,'bank_id',e.bank_id,'source_revision_id',e.source_revision_id,'release_id',e.release_id,
  'canonical_url',e.canonical_url,'title',e.title,'source_excerpt',e.source_excerpt,'own_summary',e.own_summary,
  'published_at',e.published_at,'effective_from',e.effective_from,'observed_at',e.observed_at,
  'historical',e.historical,'notifiable',e.notifiable)
$fn$;
CREATE FUNCTION rtn_private.update_source_health() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('code',s.code,'feed_url',s.feed_url,'last_checked_at',s.last_checked_at,
  'last_success_at',s.last_success_at,'status',s.last_status,'coverage_kind',s.coverage_kind,
  'coverage_from',s.coverage_from,'coverage_until',s.coverage_until,'error_code',s.last_error_code,
  'complete_archive',false) FROM rtn_private.news_sources s WHERE s.id=1
$fn$;

CREATE FUNCTION public.get_rtn_updates(p_organization_id uuid,p_kind text DEFAULT NULL,p_topic text DEFAULT NULL,
 p_before_sequence bigint DEFAULT NULL,p_limit integer DEFAULT 20) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE items jsonb;more boolean;next_cursor bigint;BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.read');
 PERFORM rtn_private.assert_entitled(p_organization_id);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR(p_before_sequence IS NOT NULL AND p_before_sequence NOT BETWEEN 1 AND 9007199254740991)
  OR(p_kind IS NOT NULL AND p_kind NOT IN('news','source_change','bank_release','questions'))
  OR(p_topic IS NOT NULL AND p_topic !~ '^[a-z][a-z0-9_-]{0,63}$')
 THEN RAISE EXCEPTION 'rtn_update_filter_invalid' USING ERRCODE='22023';END IF;
 WITH page AS MATERIALIZED(
  SELECT e FROM rtn_private.update_events e
  WHERE(p_before_sequence IS NULL OR e.sequence<p_before_sequence)
   AND(p_kind IS NULL OR e.kind=p_kind OR(p_kind='questions' AND e.kind IN('source_change','bank_release')))
   AND(p_topic IS NULL OR e.topic=p_topic) AND(e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id))
  ORDER BY e.sequence DESC LIMIT p_limit+1
 ),selected AS(SELECT e FROM page ORDER BY(e).sequence DESC LIMIT p_limit)
 SELECT coalesce(jsonb_agg(rtn_private.update_event_payload(e) ORDER BY(e).sequence DESC),'[]'::jsonb),
  (SELECT count(*)>p_limit FROM page),min((e).sequence) INTO items,more,next_cursor FROM selected;
 RETURN jsonb_build_object('events',items,'has_more',more,'next_before_sequence',CASE WHEN more THEN next_cursor END,
  'source_health',rtn_private.update_source_health());
END;$fn$;
CREATE FUNCTION public.get_rtn_update(p_organization_id uuid,p_event_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE event rtn_private.update_events%ROWTYPE;BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.read');
 PERFORM rtn_private.assert_entitled(p_organization_id);
 SELECT * INTO event FROM rtn_private.update_events WHERE id=p_event_id;
 IF event.id IS NULL OR(event.bank_id IS NOT NULL AND NOT rtn_private.entitled(p_organization_id,event.bank_id))
 THEN RAISE EXCEPTION 'rtn_update_not_available' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('event',rtn_private.update_event_payload(event),'source_health',rtn_private.update_source_health());
END;$fn$;
CREATE FUNCTION public.get_rtn_update_summary(p_organization_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE n integer;latest jsonb;BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.read');
 PERFORM rtn_private.assert_entitled(p_organization_id);
 WITH recent AS MATERIALIZED(SELECT e FROM rtn_private.update_events e
  WHERE e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id) ORDER BY e.sequence DESC LIMIT 1001)
 SELECT count(*)::integer,(SELECT rtn_private.update_event_payload(e) FROM recent ORDER BY(e).sequence DESC LIMIT 1) INTO n,latest FROM recent;
 RETURN jsonb_build_object('latest_event',latest,'event_count',least(n,1000),'count_is_lower_bound',n>1000,
  'count_semantics','known_events_not_unread','source_health',rtn_private.update_source_health());
END;$fn$;

-- Scrub actual provider default grants on new OIDs only, including unknown
-- provider-role defaults. No role, schema grant, old function or default ACL is
-- broadened or changed. New tables/sequences have no direct client grants.
DO $acl$ DECLARE f record;g record;t record;BEGIN
 FOR f IN SELECT p.oid,p.proowner,p.oid::regprocedure AS signature,n.nspname
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE NOT EXISTS(SELECT 1 FROM pg_temp.rtn_updates_existing_functions old WHERE old.oid=p.oid)
   AND(n.nspname='rtn_private' OR(n.nspname='public' AND p.proname IN('get_rtn_updates','get_rtn_update','get_rtn_update_summary'))) LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT proacl FROM pg_proc WHERE oid=f.oid),acldefault('f',f.proowner)))a
   WHERE a.grantee<>f.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',f.signature,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
  IF f.nspname='public' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);END IF;
 END LOOP;
 FOR t IN SELECT c.oid,c.relowner,c.relkind,c.oid::regclass AS qualified_name FROM pg_class c
  WHERE c.oid IN('rtn_private.news_sources'::regclass,'rtn_private.update_events'::regclass,
   pg_get_serial_sequence('rtn_private.update_events','sequence')::regclass) LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT relacl FROM pg_class WHERE oid=t.oid),acldefault(CASE WHEN t.relkind='S' THEN 's'::"char" ELSE 'r'::"char" END,t.relowner)))a
   WHERE a.grantee<>t.relowner LOOP
   EXECUTE format('REVOKE ALL ON %s %s FROM %s',CASE WHEN t.relkind='S' THEN 'SEQUENCE' ELSE 'TABLE' END,t.qualified_name,
    CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_updates_existing_functions old JOIN pg_proc p ON p.oid=old.oid WHERE old.catalog IS DISTINCT FROM to_jsonb(p))
 THEN RAISE EXCEPTION 'RTN_UPDATES_EXISTING_FUNCTION_CHANGED';END IF;
END;$acl$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261120140000_rtn_personal_notifications.sql
BEGIN;
-- Personal RTN opt-in and own-pull delivery. Candidate; no history projection,
-- source fetch, schedule, impersonation, business-data or account erasure here.
CREATE TEMP TABLE rtn_personal_old_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p) AS catalog,p.prosrc,
 CASE WHEN p.oid IN(to_regprocedure('rtn_private.personal_counts(uuid)'),
  to_regprocedure('rtn_private.erase_account_links(uuid,uuid)'),to_regprocedure('rtn_private.organization_retention_count(uuid,uuid)'))
 THEN pg_get_functiondef(p.oid) END AS definition FROM pg_proc p;
DO $precondition$ DECLARE e record;p pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'RTN_PERSONAL_REQUIRES_EXISTING_OWNER';END IF;
 FOR e IN SELECT * FROM(VALUES
  ('rtn_private.actor_allowed()','6adb3d9af11b2c5c07826dccb18f871a','s'),
  ('rtn_private.assert_staff(uuid,text)','7821002b867b0a082c7798a382d3a70d','s'),
  ('rtn_private.assert_entitled(uuid,uuid)','3830455633b8df1b36aeb684201c65ca','s'),
  ('rtn_private.lock_actor()','d5723b819f698349820eeac316b0a668','v'),
  ('rtn_private.personal_counts(uuid)','e3e42d1bd3065bbcff2cd2a75a59d3b4','s'),
  ('rtn_private.erase_account_links(uuid,uuid)','54a692cd9a6d72451f896242a595b88e','v'),
  ('rtn_private.organization_retention_count(uuid,uuid)','78763e875bcada85981df96922d1f0c9','s')
 )x(signature,body_md5,volatility) LOOP
  SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure(e.signature);
  IF p.oid IS NULL OR md5(p.prosrc) IS DISTINCT FROM e.body_md5 OR pg_get_userbyid(p.proowner)<>'postgres'
   OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres}' OR NOT p.prosecdef
   OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public'] OR p.provolatile::text<>e.volatility
  THEN RAISE EXCEPTION 'RTN_PERSONAL_AUTHORITY_PREIMAGE_CHANGED:%',e.signature;END IF;
 END LOOP;
 IF to_regclass('rtn_private.update_events') IS NULL
  OR to_regprocedure('rtn_private.update_event_payload(rtn_private.update_events)') IS NULL
  OR to_regprocedure('public.get_rtn_update(uuid,uuid)') IS NULL
  OR to_regprocedure('rtn_private.erasure_allowed(uuid)') IS NULL
  OR to_regprocedure('rtn_private.entitled(uuid,uuid)') IS NULL
 THEN RAISE EXCEPTION 'RTN_PERSONAL_REQUIRES_REVIEWED_GLOBAL_AND_ERASURE';END IF;
 IF to_regclass('rtn_private.personal_subscriptions') IS NOT NULL OR to_regclass('rtn_private.personal_deliveries') IS NOT NULL
  OR to_regprocedure('public.get_my_rtn_subscription(uuid)') IS NOT NULL
  OR to_regprocedure('public.save_my_rtn_subscription(uuid,boolean,text[],text[],bigint)') IS NOT NULL
  OR to_regprocedure('public.get_my_rtn_notifications(uuid,bigint,integer)') IS NOT NULL
  OR to_regprocedure('public.mark_my_rtn_notifications_read(uuid,uuid[])') IS NOT NULL
  OR EXISTS(SELECT 1 FROM pg_proc np JOIN pg_namespace n ON n.oid=np.pronamespace WHERE n.nspname='rtn_private'
   AND np.proname IN('personal_topic_options','personal_subscription_valid','personal_subscription_payload','lock_personal_subject','personal_notification_link_guard'))
 THEN RAISE EXCEPTION 'RTN_PERSONAL_ALREADY_EXISTS_REQUIRES_READBACK';END IF;
END;$precondition$;

CREATE TABLE rtn_private.personal_subscriptions(
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 topics text[] NOT NULL DEFAULT '{}',kinds text[] NOT NULL DEFAULT '{}',
 generation bigint NOT NULL CHECK(generation>=1),
 enabled_since timestamptz,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(organization_id,user_id),
 CHECK(cardinality(topics)<=32 AND cardinality(kinds)<=3),
 CHECK(NOT enabled OR(cardinality(topics)>0 AND cardinality(kinds)>0 AND enabled_since IS NOT NULL))
);
CREATE TABLE rtn_private.personal_deliveries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,recipient_user_id uuid NOT NULL,
 event_id uuid NOT NULL REFERENCES rtn_private.update_events(id) ON DELETE RESTRICT,
 subscription_generation bigint NOT NULL CHECK(subscription_generation>=1),
 delivered_at timestamptz NOT NULL DEFAULT clock_timestamp(),read_at timestamptz,
 UNIQUE(organization_id,recipient_user_id,event_id),
 FOREIGN KEY(organization_id,recipient_user_id) REFERENCES rtn_private.personal_subscriptions(organization_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX rtn_personal_unread ON rtn_private.personal_deliveries(organization_id,recipient_user_id) WHERE read_at IS NULL;
ALTER TABLE rtn_private.personal_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE rtn_private.personal_deliveries ENABLE ROW LEVEL SECURITY;

-- Only the currently authorized organization topic vocabulary is selectable.
CREATE FUNCTION rtn_private.personal_topic_options(p_org uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT ARRAY(SELECT topic FROM(
  SELECT 'general'::text AS topic UNION
  SELECT b.domain FROM rtn_private.banks b WHERE rtn_private.entitled(p_org,b.id)
   AND b.domain ~ '^[a-z][a-z0-9_-]{0,63}$'
 )t ORDER BY topic COLLATE "C")
$fn$;
CREATE FUNCTION rtn_private.personal_subscription_valid(s rtn_private.personal_subscriptions,p_topics text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
 SELECT CASE WHEN s.generation>=1 AND s.enabled_since IS NOT NULL
  AND s.topics IS NOT NULL AND s.kinds IS NOT NULL
  AND cardinality(s.topics) BETWEEN 1 AND 32 AND cardinality(s.kinds) BETWEEN 1 AND 3
  AND array_ndims(s.topics)=1 AND array_ndims(s.kinds)=1
 THEN coalesce(array_position(s.topics,NULL) IS NULL AND array_position(s.kinds,NULL) IS NULL
  AND cardinality(s.topics)=(SELECT count(DISTINCT v) FROM unnest(s.topics)v)
  AND cardinality(s.kinds)=(SELECT count(DISTINCT v) FROM unnest(s.kinds)v)
  AND s.topics<@p_topics AND s.kinds<@ARRAY['news','source_change','bank_release']::text[],false) ELSE false END
$fn$;
CREATE FUNCTION rtn_private.personal_subscription_payload(s rtn_private.personal_subscriptions,p_topics text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('enabled',coalesce(s.enabled,false),
  'effective_enabled',coalesce(s.enabled AND rtn_private.personal_subscription_valid(s,p_topics),false),
  'needs_reconfiguration',coalesce(s.enabled AND NOT rtn_private.personal_subscription_valid(s,p_topics),false),
  'topics',coalesce(s.topics,'{}'::text[]),'kinds',coalesce(s.kinds,'{}'::text[]),
  'generation',coalesce(s.generation,0),'enabled_since',s.enabled_since,'updated_at',s.updated_at)
$fn$;
CREATE FUNCTION rtn_private.lock_personal_subject(p_org uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE actor uuid;BEGIN
 actor:=rtn_private.lock_actor();
 IF p_org IS NULL THEN RAISE EXCEPTION 'rtn_personal_organization_required' USING ERRCODE='22023';END IF;
 -- Deny a foreign or unpaid caller before it can wait on or acquire the
 -- organization's shared lock. Keep the same checks after every lock wait.
 PERFORM rtn_private.assert_staff(p_org,'courses.read');
 PERFORM rtn_private.assert_entitled(p_org);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text,42));
 PERFORM 1 FROM public.organizations WHERE id=p_org FOR KEY SHARE;
 -- Subject lock was acquired first; all authority is rechecked after waits.
 PERFORM rtn_private.lock_actor();
 PERFORM rtn_private.assert_staff(p_org,'courses.read');
 PERFORM rtn_private.assert_entitled(p_org);
 RETURN actor;
END;$fn$;

CREATE FUNCTION rtn_private.personal_notification_link_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $fn$
DECLARE subject uuid;BEGIN
 IF TG_TABLE_NAME='personal_subscriptions' THEN
  subject:=OLD.user_id;
  IF TG_OP='UPDATE' THEN
   IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
   THEN RAISE EXCEPTION 'rtn_personal_identity_is_immutable' USING ERRCODE='42501';END IF;
   RETURN NEW;
  END IF;
 ELSE
  subject:=OLD.recipient_user_id;
  IF TG_OP='UPDATE' THEN
   IF to_jsonb(NEW)-'read_at' IS DISTINCT FROM to_jsonb(OLD)-'read_at'
    OR OLD.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at OR NEW.read_at IS NULL
   THEN RAISE EXCEPTION 'rtn_personal_delivery_is_immutable' USING ERRCODE='42501';END IF;
   RETURN NEW;
  END IF;
 END IF;
 IF TG_OP='DELETE' AND rtn_private.erasure_allowed(subject) THEN RETURN OLD;END IF;
 RAISE EXCEPTION 'rtn_personal_delete_requires_confirmed_erasure' USING ERRCODE='42501';
END;$fn$;
CREATE TRIGGER rtn_personal_subscription_links BEFORE UPDATE OR DELETE ON rtn_private.personal_subscriptions
 FOR EACH ROW EXECUTE FUNCTION rtn_private.personal_notification_link_guard();
CREATE TRIGGER rtn_personal_delivery_links BEFORE UPDATE OR DELETE ON rtn_private.personal_deliveries
 FOR EACH ROW EXECUTE FUNCTION rtn_private.personal_notification_link_guard();

-- Recognize ONLY these declared links. Unknown personal UUID occurrences still
-- trigger the existing content-retention review. Preserve every old branch.
DO $privacy_bridge$ DECLARE old record;body text;anchor text;BEGIN
 SELECT * INTO STRICT old FROM pg_temp.rtn_personal_old_functions WHERE oid='rtn_private.personal_counts(uuid)'::regprocedure;
 anchor:='   ELSIF t.tablename=''key_sets'' AND r->>''reviewed_by''=p_user::text THEN v:=r-ARRAY[''reviewed_by'',''review_note''];';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_PERSONAL_COUNT_ANCHOR_CHANGED';END IF;
 body:=replace(old.prosrc,anchor,
  E'   ELSIF t.tablename=''personal_subscriptions'' AND r->>''user_id''=p_user::text THEN v:=r-''user_id'';\n'
  ||E'   ELSIF t.tablename=''personal_deliveries'' AND r->>''recipient_user_id''=p_user::text THEN v:=r-''recipient_user_id'';\n'||anchor);
 EXECUTE replace(old.definition,old.prosrc,body);
 SELECT * INTO STRICT old FROM pg_temp.rtn_personal_old_functions WHERE oid='rtn_private.erase_account_links(uuid,uuid)'::regprocedure;
 anchor:=' INSERT INTO rtn_private.erasure_contexts VALUES(pg_backend_pid(),txid_current(),p_user,p_request);';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_PERSONAL_ERASURE_ANCHOR_CHANGED';END IF;
 body:=replace(old.prosrc,anchor,anchor
  ||E'\n DELETE FROM rtn_private.personal_deliveries WHERE recipient_user_id=p_user;'
  ||E'\n DELETE FROM rtn_private.personal_subscriptions WHERE user_id=p_user;');
 EXECUTE replace(old.definition,old.prosrc,body);
 SELECT * INTO STRICT old FROM pg_temp.rtn_personal_old_functions WHERE oid='rtn_private.organization_retention_count(uuid,uuid)'::regprocedure;
 body:=old.prosrc
  ||E' +(SELECT count(*) FROM rtn_private.personal_subscriptions WHERE organization_id=p_org AND user_id IS DISTINCT FROM p_user)\n'
  ||E' +(SELECT count(*) FROM rtn_private.personal_deliveries WHERE organization_id=p_org AND recipient_user_id IS DISTINCT FROM p_user)\n';
 EXECUTE replace(old.definition,old.prosrc,body);
END;$privacy_bridge$;

CREATE FUNCTION public.get_my_rtn_subscription(p_organization_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE s rtn_private.personal_subscriptions%ROWTYPE;options text[];BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.read');PERFORM rtn_private.assert_entitled(p_organization_id);
 SELECT * INTO s FROM rtn_private.personal_subscriptions WHERE organization_id=p_organization_id AND user_id=auth.uid();
 options:=rtn_private.personal_topic_options(p_organization_id);
 RETURN jsonb_build_object('organization_id',p_organization_id,'actor_id',auth.uid(),
  'subscription',rtn_private.personal_subscription_payload(s,options),
  'options',jsonb_build_object('topics',options,'kinds',ARRAY['news','source_change','bank_release']),
  'delivery_mode','own_pull');
END;$fn$;
CREATE FUNCTION public.save_my_rtn_subscription(p_organization_id uuid,p_enabled boolean,p_topics text[],p_kinds text[],p_expected_generation bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE actor uuid;s rtn_private.personal_subscriptions%ROWTYPE;options text[];topics text[];kinds text[];BEGIN
 actor:=rtn_private.lock_personal_subject(p_organization_id);
 options:=rtn_private.personal_topic_options(p_organization_id);
 IF p_enabled IS NULL OR p_expected_generation IS NULL OR p_expected_generation<0 OR p_topics IS NULL OR p_kinds IS NULL
  OR cardinality(p_topics)>32 OR cardinality(p_kinds)>3
  OR(cardinality(p_topics)>0 AND array_ndims(p_topics)<>1) OR(cardinality(p_kinds)>0 AND array_ndims(p_kinds)<>1)
  OR EXISTS(SELECT 1 FROM unnest(p_topics)v WHERE v IS NULL)
  OR EXISTS(SELECT 1 FROM unnest(p_kinds)v WHERE v IS NULL)
  OR cardinality(p_topics)<>(SELECT count(DISTINCT v) FROM unnest(p_topics)v)
  OR cardinality(p_kinds)<>(SELECT count(DISTINCT v) FROM unnest(p_kinds)v)
  OR NOT(p_topics<@options) OR NOT(p_kinds<@ARRAY['news','source_change','bank_release']::text[])
  OR(p_enabled AND(cardinality(p_topics)=0 OR cardinality(p_kinds)=0))
 THEN RAISE EXCEPTION 'rtn_personal_subscription_invalid' USING ERRCODE='22023';END IF;
 topics:=ARRAY(SELECT v FROM unnest(p_topics)v ORDER BY v COLLATE "C");
 kinds:=ARRAY(SELECT v FROM unnest(p_kinds)v ORDER BY v COLLATE "C");
 SELECT * INTO s FROM rtn_private.personal_subscriptions WHERE organization_id=p_organization_id AND user_id=actor FOR UPDATE;
 IF coalesce(s.generation,0)<>p_expected_generation
 THEN RAISE EXCEPTION 'rtn_personal_subscription_conflict' USING ERRCODE='40001';END IF;
 IF coalesce(s.enabled,false)=p_enabled AND coalesce(s.topics,'{}')=topics AND coalesce(s.kinds,'{}')=kinds
 THEN RETURN jsonb_build_object('organization_id',p_organization_id,'actor_id',actor,
  'subscription',rtn_private.personal_subscription_payload(s,options),
  'options',jsonb_build_object('topics',options,'kinds',ARRAY['news','source_change','bank_release']),'delivery_mode','own_pull');END IF;
 INSERT INTO rtn_private.personal_subscriptions(organization_id,user_id,enabled,topics,kinds,generation,enabled_since,updated_at)
 VALUES(p_organization_id,actor,p_enabled,topics,kinds,coalesce(s.generation,0)+1,
  CASE WHEN p_enabled THEN clock_timestamp() END,clock_timestamp())
 ON CONFLICT(organization_id,user_id) DO UPDATE SET enabled=excluded.enabled,topics=excluded.topics,kinds=excluded.kinds,
  generation=excluded.generation,enabled_since=excluded.enabled_since,updated_at=excluded.updated_at RETURNING * INTO s;
 RETURN jsonb_build_object('organization_id',p_organization_id,'actor_id',actor,
  'subscription',rtn_private.personal_subscription_payload(s,options),
  'options',jsonb_build_object('topics',options,'kinds',ARRAY['news','source_change','bank_release']),'delivery_mode','own_pull');
END;$fn$;

CREATE FUNCTION public.get_my_rtn_notifications(p_organization_id uuid,p_before_sequence bigint DEFAULT NULL,p_limit integer DEFAULT 20) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE actor uuid;s rtn_private.personal_subscriptions%ROWTYPE;options text[];effective boolean;inserted integer:=0;
 items jsonb;more boolean;pending boolean:=false;next_cursor bigint;unread bigint;BEGIN
 actor:=rtn_private.lock_personal_subject(p_organization_id);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR(p_before_sequence IS NOT NULL AND p_before_sequence<=0)
 THEN RAISE EXCEPTION 'rtn_personal_notification_filter_invalid' USING ERRCODE='22023';END IF;
 SELECT * INTO s FROM rtn_private.personal_subscriptions WHERE organization_id=p_organization_id AND user_id=actor FOR UPDATE;
 options:=rtn_private.personal_topic_options(p_organization_id);
 effective:=coalesce(s.enabled AND rtn_private.personal_subscription_valid(s,options),false);
 IF effective THEN
  -- NO max(sequence) high-water mark. A smaller sequence may commit later.
  INSERT INTO rtn_private.personal_deliveries(organization_id,recipient_user_id,event_id,subscription_generation)
  SELECT p_organization_id,actor,e.id,s.generation FROM rtn_private.update_events e
  WHERE e.notifiable AND NOT e.historical AND e.observed_at>s.enabled_since
   AND(e.kind='source_change' OR e.published_at>=s.enabled_since)
   AND e.kind=ANY(s.kinds) AND e.topic=ANY(s.topics)
   AND(e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id))
   AND NOT EXISTS(SELECT 1 FROM rtn_private.personal_deliveries d WHERE d.organization_id=p_organization_id AND d.recipient_user_id=actor AND d.event_id=e.id)
  ORDER BY e.sequence LIMIT 50 ON CONFLICT(organization_id,recipient_user_id,event_id) DO NOTHING;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  SELECT EXISTS(SELECT 1 FROM rtn_private.update_events e
   WHERE e.notifiable AND NOT e.historical AND e.observed_at>s.enabled_since
    AND(e.kind='source_change' OR e.published_at>=s.enabled_since)
    AND e.kind=ANY(s.kinds) AND e.topic=ANY(s.topics)
    AND(e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id))
    AND NOT EXISTS(SELECT 1 FROM rtn_private.personal_deliveries d WHERE d.organization_id=p_organization_id AND d.recipient_user_id=actor AND d.event_id=e.id)
  ) INTO pending;
 END IF;
 SELECT count(*) INTO unread FROM rtn_private.personal_deliveries d JOIN rtn_private.update_events e ON e.id=d.event_id
 WHERE d.organization_id=p_organization_id AND d.recipient_user_id=actor AND d.read_at IS NULL
  AND(e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id));
 WITH page AS MATERIALIZED(
  SELECT d.id,d.delivered_at,d.read_at,d.subscription_generation,e FROM rtn_private.personal_deliveries d JOIN rtn_private.update_events e ON e.id=d.event_id
  WHERE d.organization_id=p_organization_id AND d.recipient_user_id=actor
   AND(p_before_sequence IS NULL OR e.sequence<p_before_sequence)
   AND(e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id))
  ORDER BY e.sequence DESC LIMIT p_limit+1
 ),selected AS(SELECT * FROM page ORDER BY(e).sequence DESC LIMIT p_limit)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'event',rtn_private.update_event_payload(e),'delivered_at',delivered_at,
  'read_at',read_at,'subscription_generation',subscription_generation)ORDER BY(e).sequence DESC),'[]'::jsonb),
  (SELECT count(*)>p_limit FROM page),min((e).sequence) INTO items,more,next_cursor FROM selected;
 RETURN jsonb_build_object('organization_id',p_organization_id,'actor_id',actor,
  'items',items,'unread_count',unread,'has_more',more,
  'next_before_sequence',CASE WHEN more THEN next_cursor END,'materialization_pending',pending,'materialized_count',inserted,
  'subscription_generation',coalesce(s.generation,0),'subscription_enabled',effective,'delivery_mode','own_pull');
END;$fn$;

CREATE FUNCTION public.mark_my_rtn_notifications_read(p_organization_id uuid,p_event_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE actor uuid;ids uuid[];n integer;BEGIN
 actor:=rtn_private.lock_personal_subject(p_organization_id);
 IF p_event_ids IS NULL OR cardinality(p_event_ids)>100 OR(cardinality(p_event_ids)>0 AND array_ndims(p_event_ids)<>1)
  OR EXISTS(SELECT 1 FROM unnest(p_event_ids)v WHERE v IS NULL)
  OR cardinality(p_event_ids)<>(SELECT count(DISTINCT v) FROM unnest(p_event_ids)v)
 THEN RAISE EXCEPTION 'rtn_personal_read_ids_invalid' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_event_ids)v WHERE NOT EXISTS(SELECT 1 FROM rtn_private.update_events e WHERE e.id=v
   AND(e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id))))
 THEN RAISE EXCEPTION 'rtn_personal_event_unavailable' USING ERRCODE='42501';END IF;
 WITH changed AS(UPDATE rtn_private.personal_deliveries SET read_at=coalesce(read_at,clock_timestamp())
  WHERE organization_id=p_organization_id AND recipient_user_id=actor AND event_id=ANY(p_event_ids) RETURNING event_id)
 SELECT coalesce(array_agg(event_id ORDER BY event_id),'{}'::uuid[]),count(*)::integer INTO ids,n FROM changed;
 RETURN jsonb_build_object('organization_id',p_organization_id,'actor_id',actor,'read_event_ids',ids,'matched_count',n);
END;$fn$;

-- Scrub provider-specific default grants only on new OIDs; never old objects.
DO $new_acl$ DECLARE f record;g record;t record;BEGIN
 FOR f IN SELECT p.oid,p.proowner,p.oid::regprocedure::text signature,n.nspname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE NOT EXISTS(SELECT 1 FROM pg_temp.rtn_personal_old_functions old WHERE old.oid=p.oid)
   AND(n.nspname='rtn_private' OR(n.nspname='public' AND p.proname IN('get_my_rtn_subscription','save_my_rtn_subscription','get_my_rtn_notifications','mark_my_rtn_notifications_read'))) LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT proacl FROM pg_proc WHERE oid=f.oid),acldefault('f',f.proowner)))a WHERE a.grantee<>f.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',f.signature,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
  IF f.nspname='public' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);END IF;
 END LOOP;
 FOR t IN SELECT c.oid,c.relowner,c.oid::regclass::text identity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='rtn_private' AND c.relname IN('personal_subscriptions','personal_deliveries') LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT relacl FROM pg_class WHERE oid=t.oid),acldefault('r',t.relowner)))a WHERE a.grantee<>t.relowner LOOP
   EXECUTE format('REVOKE ALL ON TABLE %s FROM %s',t.identity,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
 END LOOP;
END;$new_acl$;
DO $postimage$ DECLARE f record;p pg_proc%ROWTYPE;BEGIN
 FOR f IN SELECT * FROM pg_temp.rtn_personal_old_functions LOOP
  SELECT * INTO p FROM pg_proc WHERE oid=f.oid;
  IF p.oid IS NULL OR to_jsonb(p)-'prosrc' IS DISTINCT FROM f.catalog-'prosrc'
   OR(p.oid NOT IN('rtn_private.personal_counts(uuid)'::regprocedure,'rtn_private.erase_account_links(uuid,uuid)'::regprocedure,
    'rtn_private.organization_retention_count(uuid,uuid)'::regprocedure) AND p.prosrc IS DISTINCT FROM f.prosrc)
  THEN RAISE EXCEPTION 'RTN_PERSONAL_OLD_AUTHORITY_OR_UNRELATED_BODY_CHANGED:%',f.oid;END IF;
 END LOOP;
END;$postimage$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261120150000_rtn_news_ingestion.sql
BEGIN;
-- Central public-news checks and factual version intents. No user/organization
-- attribution is copied into this global cache. Two exact-preimage reader
-- bodies are narrowly patched below; personal tables/privacy bodies, the old
-- source worker, course, attempt, grade, price and quota remain unchanged.
-- Source transport/runtime/schedule deployment is a separate release gate.
CREATE TEMP TABLE rtn_news_existing_functions ON COMMIT DROP AS SELECT oid,to_jsonb(p) AS catalog FROM pg_proc p;
CREATE TEMP TABLE rtn_news_reader_patches(oid oid PRIMARY KEY,expected_body text NOT NULL) ON COMMIT DROP;
DO $preflight$ DECLARE expected record;p pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' OR to_regclass('rtn_private.news_sources') IS NULL
  OR to_regclass('rtn_private.update_events') IS NULL OR to_regprocedure('rtn_private.assert_service()') IS NULL
  OR to_regprocedure('rtn_private.lock_actor()') IS NULL
 THEN RAISE EXCEPTION 'RTN_NEWS_REQUIRES_INSTALLED_GLOBAL_UPDATES';END IF;
 IF to_regclass('rtn_private.news_runtime') IS NOT NULL OR to_regprocedure('public.request_rtn_news_check(uuid)') IS NOT NULL
 THEN RAISE EXCEPTION 'RTN_NEWS_ALREADY_EXISTS_REQUIRES_READBACK';END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='rtn-sources' AND name='rtn-sources' AND public IS FALSE
  AND(file_size_limit IS NULL OR file_size_limit>=1048576))
 THEN RAISE EXCEPTION 'RTN_NEWS_PRIVATE_ORIGINAL_BUCKET_REQUIRED';END IF;
 FOR expected IN SELECT * FROM(VALUES
  ('rtn_private.actor_allowed()','6adb3d9af11b2c5c07826dccb18f871a',true,'s'),
  ('rtn_private.assert_entitled(uuid,uuid)','3830455633b8df1b36aeb684201c65ca',true,'s'),
  ('rtn_private.assert_staff(uuid,text)','7821002b867b0a082c7798a382d3a70d',true,'s'),
  ('rtn_private.lock_actor()','d5723b819f698349820eeac316b0a668',true,'v'),
  ('rtn_private.validate_update_event()','97b9ad234efe69e57b161d37b6af3be8',false,'v'),
  ('rtn_private.reject_update_event_mutation()','f349e2e399ab8aecbc7d690601784bfb',false,'v'),
  ('rtn_private.update_event_payload(rtn_private.update_events)','f877079c2a64dd258a63771bf6a050ba',false,'i'),
  ('rtn_private.update_source_health()','98fab84f29af355d041827e7bb4379db',true,'s')
 )x(signature,body_md5,security_definer,volatility) LOOP
  SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure(expected.signature);
  IF p.oid IS NULL OR md5(p.prosrc) IS DISTINCT FROM expected.body_md5 OR pg_get_userbyid(p.proowner)<>'postgres'
   OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres}' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
   OR p.prosecdef IS DISTINCT FROM expected.security_definer OR p.provolatile::text IS DISTINCT FROM expected.volatility
  THEN RAISE EXCEPTION 'RTN_NEWS_AUTHORITY_PREIMAGE_CHANGED:%',expected.signature;END IF;
 END LOOP;
 -- Root's actual post1400 SELECT capture20Nov11:54:16UTC. OIDs are
 -- recorded before CREATE OR REPLACE and must remain unchanged, not hardcoded
 -- across independently created native test schemas. All other metadata pins
 -- are exact; a changed body/ACL/owner/config fails before any durable DDL.
 FOR expected IN SELECT * FROM(VALUES
  ('public.get_rtn_update_summary(uuid)','d68d91d06db9c2ace8a6175eeada4304','s'),
  ('public.get_my_rtn_notifications(uuid,bigint,integer)','3de5144ef4934330e9838549c1329396','v')
 )x(signature,body_md5,volatility) LOOP
  SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure(expected.signature);
  IF p.oid IS NULL OR md5(p.prosrc) IS DISTINCT FROM expected.body_md5 OR pg_get_userbyid(p.proowner)<>'postgres'
   OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
   OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public'] OR NOT p.prosecdef
   OR p.provolatile::text IS DISTINCT FROM expected.volatility
  THEN RAISE EXCEPTION 'RTN_NEWS_READER_PREIMAGE_CHANGED:%',expected.signature;END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM rtn_private.update_events WHERE kind='news') THEN
  RAISE EXCEPTION 'RTN_NEWS_EXISTING_NEWS_EVIDENCE_RECONCILIATION_REQUIRED';END IF;
 IF(SELECT count(*) FROM rtn_private.source_revisions)+(SELECT count(*) FROM rtn_private.bank_revisions)+(SELECT count(*) FROM rtn_private.releases)>5000
 THEN RAISE EXCEPTION 'RTN_NEWS_HISTORICAL_BOOTSTRAP_REQUIRES_BOUNDED_REVIEW';END IF;
END;$preflight$;

CREATE TABLE rtn_private.news_runtime(
 source_id smallint PRIMARY KEY CHECK(source_id=1) REFERENCES rtn_private.news_sources(id),
 generation bigint NOT NULL DEFAULT 0 CHECK(generation BETWEEN 0 AND 9007199254740991),
 next_due_at timestamptz NOT NULL DEFAULT clock_timestamp(),last_enqueued_at timestamptz,bootstrap_completed_at timestamptz
);
INSERT INTO rtn_private.news_runtime(source_id) VALUES(1);
CREATE TABLE rtn_private.news_check_runs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source_id smallint NOT NULL DEFAULT 1 REFERENCES rtn_private.news_runtime(source_id),
 kind text NOT NULL CHECK(kind IN('manual','scheduled')),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN('queued','running','changed','unchanged','error')),
 queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),started_at timestamptz,completed_at timestamptz,
 lease_token uuid,lease_expires_at timestamptz,generation bigint,attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 3),
 result_digest text CHECK(result_digest ~ '^[0-9a-f]{64}$'),response_sha256 text CHECK(response_sha256 ~ '^[0-9a-f]{64}$'),
 new_event_count integer NOT NULL DEFAULT 0 CHECK(new_event_count BETWEEN 0 AND 200),
 correction_count integer NOT NULL DEFAULT 0 CHECK(correction_count BETWEEN 0 AND 200),
 unchanged_count integer NOT NULL DEFAULT 0 CHECK(unchanged_count BETWEEN 0 AND 200),
 error_code text CHECK(error_code IS NULL OR error_code ~ '^RTN_NEWS_[A-Z0-9_]{1,100}$')
);
CREATE UNIQUE INDEX rtn_news_one_open_check ON rtn_private.news_check_runs(source_id) WHERE status IN('queued','running');
CREATE INDEX rtn_news_checks_recent ON rtn_private.news_check_runs(queued_at DESC,id DESC);
CREATE TABLE rtn_private.news_feed_captures(
 response_sha256 text PRIMARY KEY CHECK(response_sha256 ~ '^[0-9a-f]{64}$'),source_id smallint NOT NULL DEFAULT 1 REFERENCES rtn_private.news_sources(id),
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 1048576),
 original_path text NOT NULL CHECK(original_path='news/rss/'||response_sha256||'.xml'),
 resolved_feed_url text NOT NULL CHECK(resolved_feed_url IN('https://www.gosnadzor.ru/news/rss/','https://gosnadzor.ru/news/rss/')),
 captured_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE rtn_private.news_items(
 canonical_url text PRIMARY KEY CHECK(canonical_url ~ '^https://www[.]gosnadzor[.]ru/news/[1-9][0-9]{0,5}/[1-9][0-9]{0,11}/$'),
 current_raw_item_sha256 text NOT NULL CHECK(current_raw_item_sha256 ~ '^[0-9a-f]{64}$'),
 current_event_id uuid NOT NULL REFERENCES rtn_private.update_events(id),
 first_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE rtn_private.news_item_evidence(
 event_id uuid PRIMARY KEY REFERENCES rtn_private.update_events(id),
 raw_item_sha256 text NOT NULL CHECK(raw_item_sha256 ~ '^[0-9a-f]{64}$'),
 response_sha256 text NOT NULL REFERENCES rtn_private.news_feed_captures(response_sha256),
 observed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE rtn_private.update_projection_intents(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN('source_revision','bank_revision','release')),subject_id uuid NOT NULL,
 historical boolean NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 after_bank_id uuid,completed_at timestamptz,error_code text,
 retry_after timestamptz NOT NULL DEFAULT clock_timestamp(),attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 3),
 UNIQUE(kind,subject_id),CHECK(error_code IS NULL OR error_code='RTN_NEWS_PROJECTION_FAILED')
);
CREATE INDEX rtn_update_projection_pending ON rtn_private.update_projection_intents(id) WHERE completed_at IS NULL;
DO $rls$ DECLARE name text;BEGIN
 FOREACH name IN ARRAY ARRAY['news_runtime','news_check_runs','news_feed_captures','news_items','news_item_evidence','update_projection_intents'] LOOP
  EXECUTE format('ALTER TABLE rtn_private.%I ENABLE ROW LEVEL SECURITY',name);
 END LOOP;
END;$rls$;
CREATE TRIGGER rtn_news_capture_immutable BEFORE UPDATE OR DELETE ON rtn_private.news_feed_captures FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_update_event_mutation();
CREATE TRIGGER rtn_news_capture_no_truncate BEFORE TRUNCATE ON rtn_private.news_feed_captures FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_update_event_mutation();
CREATE TRIGGER rtn_news_item_evidence_immutable BEFORE UPDATE OR DELETE ON rtn_private.news_item_evidence FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_update_event_mutation();
CREATE TRIGGER rtn_news_item_evidence_no_truncate BEFORE TRUNCATE ON rtn_private.news_item_evidence FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_update_event_mutation();

CREATE FUNCTION rtn_private.news_run_receipt(r rtn_private.news_check_runs,p_replayed boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('run_id',r.id,'status',r.status,'queued_at',r.queued_at,'completed_at',r.completed_at,
  'new_event_count',r.new_event_count,'correction_count',r.correction_count,'unchanged_count',r.unchanged_count,
  'error_code',r.error_code,'replayed',p_replayed,'last_success_at',(SELECT last_success_at FROM rtn_private.news_sources WHERE id=1),
  'cooldown_until',(SELECT CASE WHEN s.last_status='blocked' THEN greatest(n.last_enqueued_at+interval '10 minutes',n.next_due_at)
   ELSE n.last_enqueued_at+interval '10 minutes' END FROM rtn_private.news_runtime n JOIN rtn_private.news_sources s ON s.id=n.source_id WHERE n.source_id=1))
$fn$;
CREATE FUNCTION rtn_private.enqueue_news_check(p_kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE runtime rtn_private.news_runtime%ROWTYPE;run rtn_private.news_check_runs%ROWTYPE;BEGIN
 IF p_kind NOT IN('manual','scheduled') OR p_kind IS NULL THEN RAISE EXCEPTION 'RTN_NEWS_INVALID_KIND' USING ERRCODE='22023';END IF;
 SELECT * INTO STRICT runtime FROM rtn_private.news_runtime WHERE source_id=1 FOR UPDATE;
 SELECT * INTO run FROM rtn_private.news_check_runs WHERE source_id=1 AND status IN('queued','running') ORDER BY queued_at,id LIMIT 1;
 IF FOUND THEN RETURN rtn_private.news_run_receipt(run,true);END IF;
 IF(p_kind='scheduled' AND runtime.next_due_at>clock_timestamp())
  OR(runtime.next_due_at>clock_timestamp() AND EXISTS(SELECT 1 FROM rtn_private.news_sources WHERE id=1 AND last_status='blocked'))
  OR runtime.last_enqueued_at>clock_timestamp()-interval '10 minutes' THEN
  SELECT * INTO run FROM rtn_private.news_check_runs ORDER BY queued_at DESC,id DESC LIMIT 1;
  IF FOUND THEN RETURN rtn_private.news_run_receipt(run,true);END IF;
  RETURN jsonb_build_object('run_id',NULL,'status','idle','replayed',true);
 END IF;
 INSERT INTO rtn_private.news_check_runs(kind) VALUES(p_kind) RETURNING * INTO run;
 UPDATE rtn_private.news_runtime SET last_enqueued_at=run.queued_at WHERE source_id=1;
 RETURN rtn_private.news_run_receipt(run,false);
END;$fn$;
CREATE FUNCTION public.request_rtn_news_check(p_organization_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 PERFORM rtn_private.lock_actor();
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.write');
 PERFORM rtn_private.assert_entitled(p_organization_id);
 -- Match the existing subject -> organization fence order. Deny foreign
 -- callers before waiting and recheck every authority after either wait.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_organization_id::text,42));
 PERFORM 1 FROM public.organizations WHERE id=p_organization_id FOR KEY SHARE;
 PERFORM rtn_private.lock_actor();
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.write');
 PERFORM rtn_private.assert_entitled(p_organization_id);
 -- The shared runtime may be held by another organization/service worker.
 -- Acquire it before the final checks and before any enqueue OR cache return.
 PERFORM 1 FROM rtn_private.news_runtime WHERE source_id=1 FOR UPDATE;
 PERFORM rtn_private.lock_actor();
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.write');
 PERFORM rtn_private.assert_entitled(p_organization_id);
 RETURN rtn_private.enqueue_news_check('manual');
END;$fn$;
CREATE FUNCTION public.get_rtn_news_check_state(p_organization_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE run rtn_private.news_check_runs%ROWTYPE;BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.read');PERFORM rtn_private.assert_entitled(p_organization_id);
 SELECT * INTO run FROM rtn_private.news_check_runs ORDER BY queued_at DESC,id DESC LIMIT 1;
 RETURN jsonb_build_object('check',CASE WHEN run.id IS NULL THEN NULL ELSE rtn_private.news_run_receipt(run) END,
  'source_health',rtn_private.update_source_health(),'can_request',coalesce(public.can_access_organization(p_organization_id,'courses.write'),false),
  'next_due_at',(SELECT next_due_at FROM rtn_private.news_runtime WHERE source_id=1));
END;$fn$;
CREATE FUNCTION public.enqueue_due_rtn_news_check() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN PERFORM rtn_private.assert_service();RETURN rtn_private.enqueue_news_check('scheduled');END;$fn$;
CREATE FUNCTION public.claim_rtn_news_check(p_run_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE runtime rtn_private.news_runtime%ROWTYPE;run rtn_private.news_check_runs%ROWTYPE;BEGIN
 PERFORM rtn_private.assert_service();
 SELECT * INTO STRICT runtime FROM rtn_private.news_runtime WHERE source_id=1 FOR UPDATE;
 SELECT * INTO run FROM rtn_private.news_check_runs WHERE source_id=1 AND status IN('queued','running')
  AND(p_run_id IS NULL OR id=p_run_id) ORDER BY queued_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR(run.status='running' AND run.lease_expires_at>clock_timestamp()) THEN RETURN NULL;END IF;
 IF run.attempt_count>=3 THEN
  UPDATE rtn_private.news_check_runs SET status='error',completed_at=clock_timestamp(),lease_expires_at=NULL,error_code='RTN_NEWS_LEASE_EXHAUSTED' WHERE id=run.id;
  UPDATE rtn_private.news_sources SET last_checked_at=clock_timestamp(),last_status='error',last_error_code='RTN_NEWS_LEASE_EXHAUSTED' WHERE id=1;
  UPDATE rtn_private.news_runtime SET next_due_at=clock_timestamp()+interval '1 hour' WHERE source_id=1;RETURN NULL;
 END IF;
 UPDATE rtn_private.news_runtime SET generation=generation+1 WHERE source_id=1 RETURNING * INTO runtime;
 UPDATE rtn_private.news_check_runs SET status='running',started_at=clock_timestamp(),attempt_count=attempt_count+1,
  lease_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '120 seconds',generation=runtime.generation
  WHERE id=run.id RETURNING * INTO run;
 RETURN jsonb_build_object('run_id',run.id,'lease_token',run.lease_token,'lease_expires_at',run.lease_expires_at,
  'generation',run.generation,'kind',run.kind,'source_url','https://www.gosnadzor.ru/news/rss/');
END;$fn$;

CREATE FUNCTION public.complete_rtn_news_check(p_run_id uuid,p_lease_token uuid,p_result jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE runtime rtn_private.news_runtime%ROWTYPE;run rtn_private.news_check_runs%ROWTYPE;item jsonb;
 state rtn_private.news_items%ROWTYPE;previous uuid;event_id uuid;event_hash text;raw_hash text;published timestamptz;
 result_hash text;capture_hash text;size integer;path text;resolved text;observed timestamptz;oldest timestamptz;newest timestamptz;
 n_new integer:=0;n_corrected integer:=0;n_unchanged integer:=0;historic boolean;v_error_code text;BEGIN
 PERFORM rtn_private.assert_service();
 IF p_result IS NULL OR jsonb_typeof(p_result)<>'object' OR octet_length(p_result::text)>524288
 THEN RAISE EXCEPTION 'RTN_NEWS_RESULT_INVALID' USING ERRCODE='22023';END IF;
 result_hash:=encode(pg_catalog.sha256(convert_to(p_result::text,'UTF8')),'hex');
 SELECT * INTO STRICT runtime FROM rtn_private.news_runtime WHERE source_id=1 FOR UPDATE;
 SELECT * INTO run FROM rtn_private.news_check_runs WHERE id=p_run_id FOR UPDATE;
 IF run.id IS NULL OR run.lease_token IS DISTINCT FROM p_lease_token OR p_lease_token IS NULL
 THEN RAISE EXCEPTION 'RTN_NEWS_LEASE_CONFLICT' USING ERRCODE='40001';END IF;
 IF run.status IN('changed','unchanged','error') THEN
  IF run.result_digest=result_hash THEN RETURN rtn_private.news_run_receipt(run,true);END IF;
  RAISE EXCEPTION 'RTN_NEWS_COMPLETION_CONFLICT' USING ERRCODE='40001';
 END IF;
 IF run.status<>'running' OR run.lease_expires_at<=clock_timestamp() OR run.generation IS DISTINCT FROM runtime.generation
 THEN RAISE EXCEPTION 'RTN_NEWS_LEASE_EXPIRED' USING ERRCODE='40001';END IF;
 observed:=clock_timestamp();
 IF p_result->>'status'='error' THEN
  IF p_result-ARRAY['status','error_code']<>'{}'::jsonb OR jsonb_typeof(p_result->'error_code') IS DISTINCT FROM 'string'
   OR p_result->>'error_code' !~ '^RTN_NEWS_[A-Z0-9_]{1,100}$'
  THEN RAISE EXCEPTION 'RTN_NEWS_ERROR_RESULT_INVALID' USING ERRCODE='22023';END IF;
  v_error_code:=p_result->>'error_code';
  UPDATE rtn_private.news_sources SET last_checked_at=observed,last_status=CASE WHEN v_error_code IN('RTN_NEWS_HTTP_401','RTN_NEWS_HTTP_403','RTN_NEWS_HTTP_429') THEN 'blocked' ELSE 'error' END,
   last_error_code=v_error_code WHERE id=1;
  UPDATE rtn_private.news_check_runs SET status='error',completed_at=observed,lease_expires_at=NULL,result_digest=result_hash,error_code=v_error_code
   WHERE id=run.id RETURNING * INTO run;
  UPDATE rtn_private.news_runtime SET next_due_at=observed+CASE WHEN v_error_code IN('RTN_NEWS_HTTP_401','RTN_NEWS_HTTP_403','RTN_NEWS_HTTP_429') THEN interval '24 hours' ELSE interval '1 hour' END WHERE source_id=1;
  RETURN rtn_private.news_run_receipt(run,false);
 END IF;
 IF p_result->>'status' IS DISTINCT FROM 'success' OR p_result-ARRAY['status','response_sha256','byte_size','original_path','resolved_feed_url','items']<>'{}'::jsonb
  OR jsonb_typeof(p_result->'response_sha256') IS DISTINCT FROM 'string' OR p_result->>'response_sha256' !~ '^[0-9a-f]{64}$'
  OR jsonb_typeof(p_result->'byte_size') IS DISTINCT FROM 'number' OR p_result->>'byte_size' !~ '^[1-9][0-9]{0,6}$'
  OR jsonb_typeof(p_result->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p_result->'items')>200
 THEN RAISE EXCEPTION 'RTN_NEWS_SUCCESS_RESULT_INVALID' USING ERRCODE='22023';END IF;
 capture_hash:=p_result->>'response_sha256';size:=(p_result->>'byte_size')::integer;path:=p_result->>'original_path';resolved:=p_result->>'resolved_feed_url';
 IF size>1048576 OR path IS DISTINCT FROM 'news/rss/'||capture_hash||'.xml'
  OR resolved IS NULL OR resolved NOT IN('https://www.gosnadzor.ru/news/rss/','https://gosnadzor.ru/news/rss/')
  OR(SELECT count(DISTINCT x->>'canonical_url') FROM jsonb_array_elements(p_result->'items') x)<>jsonb_array_length(p_result->'items')
 THEN RAISE EXCEPTION 'RTN_NEWS_CAPTURE_INVALID' USING ERRCODE='22023';END IF;
 INSERT INTO rtn_private.news_feed_captures(response_sha256,byte_size,original_path,resolved_feed_url)
  VALUES(capture_hash,size,path,resolved) ON CONFLICT(response_sha256) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM rtn_private.news_feed_captures c WHERE c.response_sha256=capture_hash AND c.byte_size=size AND c.original_path=path)
 THEN RAISE EXCEPTION 'RTN_NEWS_CAPTURE_HASH_CONFLICT' USING ERRCODE='23514';END IF;
 -- The official RSS is newest-first. Stable oldest-first insertion makes the
 -- final shared sequence point to the newest headline, not caller array order.
 FOR item IN SELECT value FROM jsonb_array_elements(p_result->'items')
  ORDER BY value->>'published_at',value->>'canonical_url' LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item-ARRAY['canonical_url','title','published_at','content_sha256']<>'{}'::jsonb
   OR jsonb_typeof(item->'canonical_url') IS DISTINCT FROM 'string' OR item->>'canonical_url' !~ '^https://www[.]gosnadzor[.]ru/news/[1-9][0-9]{0,5}/[1-9][0-9]{0,11}/$'
   OR jsonb_typeof(item->'title') IS DISTINCT FROM 'string' OR length(btrim(item->>'title')) NOT BETWEEN 1 AND 500 OR item->>'title' ~ '[<>[:cntrl:]]'
   OR jsonb_typeof(item->'content_sha256') IS DISTINCT FROM 'string' OR item->>'content_sha256' !~ '^[0-9a-f]{64}$'
   OR jsonb_typeof(item->'published_at') IS DISTINCT FROM 'string' OR item->>'published_at' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
  THEN RAISE EXCEPTION 'RTN_NEWS_ITEM_INVALID' USING ERRCODE='22023';END IF;
  published:=(item->>'published_at')::timestamptz;
  IF published>observed+interval '10 minutes' THEN RAISE EXCEPTION 'RTN_NEWS_ITEM_FUTURE_DATE' USING ERRCODE='22023';END IF;
  oldest:=least(oldest,published);newest:=greatest(newest,published);raw_hash:=item->>'content_sha256';
  SELECT * INTO state FROM rtn_private.news_items WHERE canonical_url=item->>'canonical_url' FOR UPDATE;
  IF FOUND AND state.current_raw_item_sha256=raw_hash THEN
   UPDATE rtn_private.news_items SET last_seen_at=observed WHERE canonical_url=state.canonical_url;n_unchanged:=n_unchanged+1;CONTINUE;
  END IF;
  previous:=state.current_event_id;
  -- This is an EVENT REVISION fingerprint, not the source item's raw digest.
  -- The explicit predecessor makes A->B->A a third immutable correction while
  -- a repeated observation of current A remains a no-op. Raw digest is retained
  -- separately in private evidence, never relabelled as a different raw hash.
  event_hash:=encode(pg_catalog.sha256(convert_to(jsonb_build_object('format','rtn-news-event-v1',
   'raw_item_sha256',raw_hash,'previous_event_id',previous)::text,'UTF8')),'hex');
  historic:=runtime.bootstrap_completed_at IS NULL OR(previous IS NULL AND published<runtime.bootstrap_completed_at);
  INSERT INTO rtn_private.update_events(kind,topic,event_key,content_sha256,previous_event_id,news_source_id,canonical_url,title,
   published_at,observed_at,historical,notifiable)
   VALUES('news','general',item->>'canonical_url',event_hash,previous,1,item->>'canonical_url',item->>'title',published,observed,historic,NOT historic)
   RETURNING id INTO event_id;
  INSERT INTO rtn_private.news_item_evidence(event_id,raw_item_sha256,response_sha256,observed_at) VALUES(event_id,raw_hash,capture_hash,observed);
  INSERT INTO rtn_private.news_items(canonical_url,current_raw_item_sha256,current_event_id,first_seen_at,last_seen_at)
   VALUES(item->>'canonical_url',raw_hash,event_id,observed,observed) ON CONFLICT(canonical_url) DO UPDATE
   SET current_raw_item_sha256=excluded.current_raw_item_sha256,current_event_id=excluded.current_event_id,last_seen_at=excluded.last_seen_at;
  IF previous IS NULL THEN n_new:=n_new+1;ELSE n_corrected:=n_corrected+1;END IF;
 END LOOP;
 UPDATE rtn_private.news_sources SET last_checked_at=observed,last_success_at=observed,last_status='partial',last_error_code=NULL,
  coverage_kind='finite_rss_window',coverage_from=oldest,coverage_until=newest WHERE id=1;
 UPDATE rtn_private.news_runtime SET next_due_at=observed+interval '1 hour',
  bootstrap_completed_at=CASE WHEN bootstrap_completed_at IS NULL AND jsonb_array_length(p_result->'items')>0 THEN observed ELSE bootstrap_completed_at END WHERE source_id=1;
 UPDATE rtn_private.news_check_runs SET status=CASE WHEN n_new+n_corrected>0 THEN 'changed' ELSE 'unchanged' END,
  completed_at=observed,lease_expires_at=NULL,result_digest=result_hash,response_sha256=capture_hash,
  new_event_count=n_new,correction_count=n_corrected,unchanged_count=n_unchanged WHERE id=run.id RETURNING * INTO run;
 RETURN rtn_private.news_run_receipt(run,false);
END;$fn$;

-- Constant-size AFTER INSERT intents, not HTTP work or publication decisions.
-- A bank normalization can introduce a bank after the original was captured;
-- its own intent prevents this direction from being lost behind a cursor.
CREATE FUNCTION rtn_private.capture_update_projection_intent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_kind text;BEGIN
 IF TG_OP<>'INSERT' OR TG_TABLE_SCHEMA<>'rtn_private' THEN RAISE EXCEPTION 'RTN_NEWS_INTENT_TRIGGER_SCOPE_INVALID';END IF;
 v_kind:=CASE TG_TABLE_NAME WHEN 'source_revisions' THEN 'source_revision' WHEN 'bank_revisions' THEN 'bank_revision' WHEN 'releases' THEN 'release' END;
 IF v_kind IS NULL THEN RAISE EXCEPTION 'RTN_NEWS_INTENT_TRIGGER_SCOPE_INVALID';END IF;
 INSERT INTO rtn_private.update_projection_intents(kind,subject_id,historical) VALUES(v_kind,NEW.id,false) ON CONFLICT(kind,subject_id) DO NOTHING;
 RETURN NEW;
END;$fn$;
CREATE TRIGGER rtn_source_update_intent AFTER INSERT ON rtn_private.source_revisions FOR EACH ROW EXECUTE FUNCTION rtn_private.capture_update_projection_intent();
CREATE TRIGGER rtn_bank_update_intent AFTER INSERT ON rtn_private.bank_revisions FOR EACH ROW EXECUTE FUNCTION rtn_private.capture_update_projection_intent();
CREATE TRIGGER rtn_release_update_intent AFTER INSERT ON rtn_private.releases FOR EACH ROW EXECUTE FUNCTION rtn_private.capture_update_projection_intent();
-- Existing facts become explicitly historical metadata; no old result, source,
-- key, signature or admission record is rewritten and none is notifiable.
INSERT INTO rtn_private.update_projection_intents(kind,subject_id,historical)
 SELECT 'source_revision',id,true FROM rtn_private.source_revisions ON CONFLICT(kind,subject_id) DO NOTHING;
INSERT INTO rtn_private.update_projection_intents(kind,subject_id,historical)
 SELECT 'bank_revision',id,true FROM rtn_private.bank_revisions ON CONFLICT(kind,subject_id) DO NOTHING;
INSERT INTO rtn_private.update_projection_intents(kind,subject_id,historical)
 SELECT 'release',id,true FROM rtn_private.releases ON CONFLICT(kind,subject_id) DO NOTHING;

CREATE FUNCTION public.project_rtn_update_intents(p_limit integer DEFAULT 25) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE task rtn_private.update_projection_intents%ROWTYPE;sr rtn_private.source_revisions%ROWTYPE;
 bank rtn_private.banks%ROWTYPE;br rtn_private.bank_revisions%ROWTYPE;release rtn_private.releases%ROWTYPE;
 n integer:=0;inserted integer:=0;task_n integer;task_inserted integer;step_inserted integer;intents_processed integer:=0;
 last_bank uuid;more boolean;failed boolean:=false;BEGIN
 PERFORM rtn_private.assert_service();
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'RTN_NEWS_PROJECTION_LIMIT_INVALID' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn-global-version-projection',42022));
 -- Both task count and examined bank subjects are bounded by p_limit. Fresh
 -- committed facts precede bootstrap backlog; duplicate normalization intents
 -- cannot delay a new release for many hourly ticks.
 FOR iteration IN 1..p_limit LOOP
 EXIT WHEN n>=p_limit;
 SELECT * INTO task FROM rtn_private.update_projection_intents WHERE completed_at IS NULL AND attempt_count<3 AND retry_after<=clock_timestamp()
  ORDER BY historical,id LIMIT 1 FOR UPDATE;
 EXIT WHEN NOT FOUND;
 task_n:=0;task_inserted:=0;last_bank:=NULL;more:=false;
 BEGIN
  IF task.kind='source_revision' THEN
   SELECT * INTO STRICT sr FROM rtn_private.source_revisions WHERE id=task.subject_id;
   FOR bank IN SELECT b.* FROM rtn_private.banks b WHERE b.source_id=sr.source_id AND(task.after_bank_id IS NULL OR b.id>task.after_bank_id) ORDER BY b.id LIMIT p_limit-n LOOP
    INSERT INTO rtn_private.update_events(kind,topic,event_key,content_sha256,bank_id,source_revision_id,canonical_url,title,observed_at,historical,notifiable)
     VALUES('source_change',bank.domain,bank.id::text||':'||sr.id::text,sr.sha256,bank.id,sr.id,sr.document_url,
      'Перечень вопросов Ростехнадзора: '||bank.code,sr.captured_at,task.historical,NOT task.historical)
     ON CONFLICT(kind,event_key,content_sha256) DO NOTHING;
    GET DIAGNOSTICS step_inserted=ROW_COUNT;task_inserted:=task_inserted+step_inserted;task_n:=task_n+1;last_bank:=bank.id;
   END LOOP;
   SELECT EXISTS(SELECT 1 FROM rtn_private.banks b WHERE b.source_id=sr.source_id AND b.id>coalesce(last_bank,task.after_bank_id)) INTO more;
   -- With no matching banks there is no subject event to fabricate.
   IF last_bank IS NULL THEN more:=false;END IF;
  ELSIF task.kind='bank_revision' THEN
   SELECT * INTO STRICT br FROM rtn_private.bank_revisions WHERE id=task.subject_id;
   SELECT * INTO STRICT bank FROM rtn_private.banks WHERE id=br.bank_id;
   SELECT * INTO STRICT sr FROM rtn_private.source_revisions WHERE id=br.source_revision_id;
   INSERT INTO rtn_private.update_events(kind,topic,event_key,content_sha256,bank_id,source_revision_id,canonical_url,title,observed_at,historical,notifiable)
    VALUES('source_change',bank.domain,bank.id::text||':'||sr.id::text,sr.sha256,bank.id,sr.id,sr.document_url,
     'Перечень вопросов Ростехнадзора: '||bank.code,sr.captured_at,task.historical,NOT task.historical)
    ON CONFLICT(kind,event_key,content_sha256) DO NOTHING;
   GET DIAGNOSTICS task_inserted=ROW_COUNT;task_n:=1;
  ELSE
   SELECT * INTO STRICT release FROM rtn_private.releases WHERE id=task.subject_id;
   SELECT * INTO STRICT bank FROM rtn_private.banks WHERE id=release.bank_id;
   SELECT b.* INTO STRICT br FROM rtn_private.key_sets k JOIN rtn_private.bank_revisions b ON b.id=k.bank_revision_id WHERE k.id=release.key_set_id;
   SELECT * INTO STRICT sr FROM rtn_private.source_revisions WHERE id=br.source_revision_id;
   INSERT INTO rtn_private.update_events(kind,topic,event_key,content_sha256,bank_id,source_revision_id,release_id,canonical_url,title,
    published_at,effective_from,observed_at,historical,notifiable)
    VALUES('bank_release',bank.domain,release.id::text,sr.sha256,bank.id,sr.id,release.id,sr.document_url,
     'Учебная редакция для подготовки: '||bank.code,release.published_at,release.effective_from,release.published_at,task.historical,NOT task.historical)
    ON CONFLICT(kind,event_key,content_sha256) DO NOTHING;
   GET DIAGNOSTICS task_inserted=ROW_COUNT;task_n:=1;
  END IF;
  UPDATE rtn_private.update_projection_intents SET after_bank_id=coalesce(last_bank,after_bank_id),
   completed_at=CASE WHEN more THEN NULL ELSE clock_timestamp() END,error_code=NULL WHERE id=task.id;
 EXCEPTION WHEN OTHERS THEN
  -- The failed subtransaction removes its partial events/cursor. Leave a
  -- bounded retryable intent; never fabricate successful projection metadata.
  failed:=true;task_n:=0;task_inserted:=0;
  UPDATE rtn_private.update_projection_intents SET attempt_count=attempt_count+1,
   retry_after=clock_timestamp()+interval '1 hour',error_code='RTN_NEWS_PROJECTION_FAILED' WHERE id=task.id;
 END;
 n:=n+task_n;inserted:=inserted+task_inserted;intents_processed:=intents_processed+1;
 END LOOP;
 RETURN jsonb_build_object('processed',n,'inserted',inserted,'intents_processed',intents_processed,'failed',failed,
  'has_more',EXISTS(SELECT 1 FROM rtn_private.update_projection_intents WHERE completed_at IS NULL AND attempt_count<3));
END;$fn$;

-- Existing13/14 source files remain immutable. Home prefers actual newly
-- observed facts; late historical projection cannot displace a fresh event.
-- With no nonhistorical fact, real publication/source-capture time wins over
-- later insertion sequence. The latest search is independent of count's1001
-- page. One matching index supports this presentation order across all rows.
CREATE INDEX rtn_updates_home_latest ON rtn_private.update_events(historical,
 (CASE WHEN historical THEN coalesce(published_at,observed_at) ELSE observed_at END) DESC,sequence DESC);
DO $reader_patches$ DECLARE p pg_proc%ROWTYPE;body text;anchor text;replacement text;definition text;BEGIN
 SELECT * INTO STRICT p FROM pg_proc WHERE oid='public.get_rtn_update_summary(uuid)'::regprocedure;
 anchor:=E' WITH recent AS MATERIALIZED(SELECT e FROM rtn_private.update_events e\n  WHERE e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id) ORDER BY e.sequence DESC LIMIT 1001)\n SELECT count(*)::integer,(SELECT rtn_private.update_event_payload(e) FROM recent ORDER BY(e).sequence DESC LIMIT 1) INTO n,latest FROM recent;';
 replacement:=E' WITH recent AS MATERIALIZED(SELECT 1 FROM rtn_private.update_events e\n  WHERE e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id) ORDER BY e.sequence DESC LIMIT 1001)\n SELECT count(*)::integer INTO n FROM recent;\n SELECT rtn_private.update_event_payload(e) INTO latest FROM rtn_private.update_events e\n WHERE e.bank_id IS NULL OR rtn_private.entitled(p_organization_id,e.bank_id)\n ORDER BY e.historical,(CASE WHEN e.historical THEN coalesce(e.published_at,e.observed_at) ELSE e.observed_at END) DESC,e.sequence DESC LIMIT 1;';
 IF (length(p.prosrc)-length(replace(p.prosrc,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_NEWS_SUMMARY_PATCH_ANCHOR_CHANGED';END IF;
 body:=replace(p.prosrc,anchor,replacement);definition:=pg_get_functiondef(p.oid);
 INSERT INTO pg_temp.rtn_news_reader_patches VALUES(p.oid,body);
 EXECUTE replace(definition,p.prosrc,body);
 SELECT * INTO STRICT p FROM pg_proc WHERE oid='public.get_my_rtn_notifications(uuid,bigint,integer)'::regprocedure;
 anchor:='(e.kind=''source_change'' OR e.published_at>=s.enabled_since)';
 -- A post-consent correction is a newly observed shared occurrence. Keep its
 -- real original publication date, notifiable/nonhistorical and strict consent
 -- observed_at cutoff, current topic/kind/bank guards and recipient uniqueness.
 replacement:='(e.kind=''source_change'' OR e.published_at>=s.enabled_since OR(e.kind=''news'' AND e.previous_event_id IS NOT NULL))';
 IF (length(p.prosrc)-length(replace(p.prosrc,anchor,'')))/length(anchor)<>2
 THEN RAISE EXCEPTION 'RTN_NEWS_NOTIFICATION_PATCH_ANCHOR_CHANGED';END IF;
 body:=replace(p.prosrc,anchor,replacement);definition:=pg_get_functiondef(p.oid);
 INSERT INTO pg_temp.rtn_news_reader_patches VALUES(p.oid,body);
 EXECUTE replace(definition,p.prosrc,body);
END;$reader_patches$;

-- Restrict NEW OIDs only. Existing provider defaults, guards and table/schema
-- grants are not changed; ordinary/service clients receive no direct cache.
DO $acl$ DECLARE f record;g record;t record;BEGIN
 FOR f IN SELECT p.oid,p.proowner,p.oid::regprocedure signature,p.proname,n.nspname
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE NOT EXISTS(SELECT 1 FROM pg_temp.rtn_news_existing_functions old WHERE old.oid=p.oid)
   AND(n.nspname='rtn_private' OR(n.nspname='public' AND p.proname IN('request_rtn_news_check','get_rtn_news_check_state',
    'enqueue_due_rtn_news_check','claim_rtn_news_check','complete_rtn_news_check','project_rtn_update_intents'))) LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT proacl FROM pg_proc WHERE oid=f.oid),acldefault('f',f.proowner))) a WHERE a.grantee<>f.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',f.signature,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
  IF f.nspname='public' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I',f.signature,
   CASE WHEN f.proname IN('request_rtn_news_check','get_rtn_news_check_state') THEN 'authenticated' ELSE 'service_role' END);END IF;
 END LOOP;
 FOR t IN SELECT c.oid,c.relowner,c.relkind,c.oid::regclass qualified_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='rtn_private' AND c.relname IN('news_runtime','news_check_runs','news_feed_captures','news_items','news_item_evidence',
   'update_projection_intents','update_projection_intents_id_seq') LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT relacl FROM pg_class WHERE oid=t.oid),acldefault(CASE WHEN t.relkind='S' THEN 's'::"char" ELSE 'r'::"char" END,t.relowner))) a
   WHERE a.grantee<>t.relowner LOOP
   EXECUTE format('REVOKE ALL ON %s %s FROM %s',CASE WHEN t.relkind='S' THEN 'SEQUENCE' ELSE 'TABLE' END,t.qualified_name,
    CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
 END LOOP;
 -- Only these two reviewed bodies may differ. Their OIDs, ACLs, owner,
 -- config, security, volatility and every other pg_proc field stay exact.
 IF(SELECT count(*) FROM pg_temp.rtn_news_reader_patches)<>2 OR EXISTS(
  SELECT 1 FROM pg_temp.rtn_news_existing_functions old LEFT JOIN pg_proc p ON p.oid=old.oid
  LEFT JOIN pg_temp.rtn_news_reader_patches patch ON patch.oid=old.oid
  WHERE p.oid IS NULL OR CASE WHEN patch.oid IS NULL THEN old.catalog IS DISTINCT FROM to_jsonb(p)
   ELSE old.catalog-'prosrc' IS DISTINCT FROM to_jsonb(p)-'prosrc' OR p.prosrc IS DISTINCT FROM patch.expected_body END)
 THEN RAISE EXCEPTION 'RTN_NEWS_EXISTING_FUNCTION_CHANGED';END IF;
END;$acl$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261120160000_rtn_source_failure_backoff.sql
BEGIN;
-- Failed bank-source checks must not bypass backoff through the weekly due
-- condition. Only this exact installed scheduler body changes; no worker,
-- manual authority, existing queue row, source original or schedule is changed
-- by this migration. Applying it is a separate owner-reviewed release gate.
CREATE TEMP TABLE rtn_source_retry_old_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p) AS catalog FROM pg_proc p;
DO $source_retry$ DECLARE p pg_proc%ROWTYPE;body text;definition text;anchor text;replacement text;BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'RTN_SOURCE_RETRY_REQUIRES_OWNER';END IF;
 SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure('public.enqueue_due_rtn_checks()');
 -- Root's actual SELECT capture20Nov; numericOID651198 belongs to that
 -- database only. CREATE OR REPLACE must preserve the captured OID everywhere.
 IF p.oid IS NULL OR md5(p.prosrc) IS DISTINCT FROM '9cdc279471df0cfce5023b20d00faf97'
  OR pg_get_userbyid(p.proowner)<>'postgres' OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}'
  OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public'] OR NOT p.prosecdef OR p.provolatile<>'v'
 THEN RAISE EXCEPTION 'RTN_SOURCE_RETRY_PREIMAGE_OR_AUTHORITY_CHANGED';END IF;
 definition:=pg_get_functiondef(p.oid);body:=p.prosrc;
 anchor:='DECLARE s rtn_private.sources;rid uuid;ids jsonb:=''[]'';BEGIN';
 replacement:='DECLARE s rtn_private.sources;rid uuid;ids jsonb:=''[]'';latest record;retry_due boolean;checked_at timestamptz:=clock_timestamp();BEGIN';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_SOURCE_RETRY_DECLARATION_ANCHOR_CHANGED';END IF;
 body:=replace(body,anchor,replacement);
 anchor:=E'  IF s.last_checked_at IS NULL OR s.last_checked_at<=now()-interval ''1 day''';
 replacement:=E'  -- Completion order, not enqueue/start order: a late finishing older run\n'
  ||E'  -- is the actual latest result. Existing private source_id index narrows\n'
  ||E'  -- this lookup; no new global index or HTTP/claim operation is introduced.\n'
  ||E'  retry_due:=false;\n'
  ||E'  SELECT r.status,r.completed_at,r.error,r.http_status INTO latest FROM rtn_private.check_runs r\n'
  ||E'   WHERE r.source_id=s.id AND r.status IN(''changed'',''unchanged'',''error'') AND r.completed_at IS NOT NULL\n'
  ||E'   ORDER BY r.completed_at DESC,r.id DESC LIMIT 1;\n'
  ||E'  IF FOUND AND latest.status=''error'' THEN\n'
  ||E'   -- The old worker preserves OFFICIAL_HTTP_* in error even when its\n'
  ||E'   -- http_status is NULL. Unknown/redacted errors are not guessed as403.\n'
  ||E'   IF latest.completed_at+(CASE WHEN latest.http_status IN(401,403,429)\n'
  ||E'     OR latest.error IN(''OFFICIAL_HTTP_401'',''OFFICIAL_HTTP_403'',''OFFICIAL_HTTP_429'')\n'
  ||E'     THEN interval ''24 hours'' ELSE interval ''1 hour'' END)>checked_at THEN CONTINUE;END IF;\n'
  ||E'   retry_due:=true;\n'
  ||E'  END IF;\n'
  ||E'  IF retry_due OR s.last_checked_at IS NULL OR s.last_checked_at<=now()-interval ''1 day''';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_SOURCE_RETRY_DUE_ANCHOR_CHANGED';END IF;
 body:=replace(body,anchor,replacement);
 EXECUTE replace(definition,p.prosrc,body);
 -- No new functions/grants/config or other old body is allowed. The two
 -- existing due/kind expressions, lock order, expiry cleanup, open-run guard,
 -- response shape and service assertion remain byte-for-byte in this body.
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_source_retry_old_functions old LEFT JOIN pg_proc actual ON actual.oid=old.oid
   WHERE actual.oid IS NULL OR CASE WHEN old.oid=p.oid THEN
    old.catalog-'prosrc' IS DISTINCT FROM to_jsonb(actual)-'prosrc' OR actual.prosrc IS DISTINCT FROM body
    ELSE old.catalog IS DISTINCT FROM to_jsonb(actual) END)
  OR(SELECT count(*) FROM pg_proc)<>(SELECT count(*) FROM pg_temp.rtn_source_retry_old_functions)
 THEN RAISE EXCEPTION 'RTN_SOURCE_RETRY_UNEXPECTED_FUNCTION_DELTA';END IF;
END;$source_retry$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261122100000_rtn_question_review_policy_v2.sql
BEGIN;
-- Future, explicitly reviewed question editions only. No old row/date backfill.
-- Questions do not depend on RSS/news/archive availability.
CREATE TEMP TABLE rtn_policy_old_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p)-'prosrc' metadata,p.prosrc,pg_get_functiondef(p.oid) definition
 FROM pg_proc p WHERE p.oid IN(
  to_regprocedure('rtn_private.normative_current(uuid,timestamptz)'),
  to_regprocedure('rtn_private.assert_normative_current(uuid,timestamptz)'),
  to_regprocedure('public.get_rtn_workspace(uuid)'),
  to_regprocedure('public.get_rtn_editorial_workspace()'),
  to_regprocedure('public.get_rtn_student_workspace()'),
  to_regprocedure('public.get_rtn_assignment(uuid)'));
DO $preimage$ DECLARE wanted record;p pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' OR to_regclass('rtn_private.key_review_policies') IS NOT NULL
  OR to_regprocedure('public.review_rtn_keys_v2(uuid,uuid,jsonb,text,jsonb,jsonb)') IS NOT NULL
  OR(SELECT count(*) FROM pg_temp.rtn_policy_old_functions)<>6
 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_PREIMAGE_CHANGED';END IF;
 FOR wanted IN SELECT * FROM(VALUES
  ('rtn_private.normative_current(uuid,timestamptz)','f9388b26694431b354059ab4ba5eb10c'),
  ('rtn_private.assert_normative_current(uuid,timestamptz)','b7510187acf75cf63aab4aa0d669deb3'),
  ('public.get_rtn_workspace(uuid)','f2ea884f5aa049fd0c94e4c4a986ff63'),
  ('public.get_rtn_editorial_workspace()','ebed8648316baa47b455a4184cdd7d9a'),
  ('public.get_rtn_student_workspace()','c6b8feb5eac30a4fbc4d225e2ca036f4'),
  ('public.get_rtn_assignment(uuid)','310195e49ac2dc174de9f58431e43cd5')
 )x(signature,body_md5) LOOP
  SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure(wanted.signature);
  IF p.oid IS NULL OR md5(p.prosrc) IS DISTINCT FROM wanted.body_md5
   OR pg_get_userbyid(p.proowner)<>'postgres' OR NOT p.prosecdef OR p.provolatile<>'s'
   OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
   OR p.proacl::text IS DISTINCT FROM (CASE WHEN wanted.signature LIKE 'public.%'
    THEN '{postgres=X/postgres,authenticated=X/postgres}' ELSE '{postgres=X/postgres}' END)
  THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_PREIMAGE_CHANGED:%',wanted.signature;END IF;
 END LOOP;
 IF md5((SELECT prosrc FROM pg_proc WHERE oid='public.review_rtn_keys(uuid,uuid,jsonb,text,jsonb)'::regprocedure))
  IS DISTINCT FROM 'f4afd2f9d53f21d813d47a215b32a796'
 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_REVIEW_PREIMAGE_CHANGED';END IF;
END;$preimage$;

CREATE TABLE rtn_private.key_review_policies(
 key_set_id uuid PRIMARY KEY REFERENCES rtn_private.key_sets(id),
 policy_version text NOT NULL CHECK(policy_version='source-tracked-v2'),
 legal_validity text NOT NULL CHECK(legal_validity IN('bounded','no_declared_cutoff_reviewed')),
 legal_cutoff_at timestamptz,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((legal_validity='bounded' AND legal_cutoff_at IS NOT NULL)
  OR(legal_validity='no_declared_cutoff_reviewed' AND legal_cutoff_at IS NULL))
);
ALTER TABLE rtn_private.key_review_policies ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER rtn_key_review_policy_frozen BEFORE UPDATE OR DELETE ON rtn_private.key_review_policies
 FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER rtn_key_review_policy_no_truncate BEFORE TRUNCATE ON rtn_private.key_review_policies
 FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();
-- No duplicate reviewer identity/free-text note: the established erasure path
-- scrubs key_sets.review_note/reviewed_by, and never deletes global key sets.

CREATE FUNCTION rtn_private.review_policy_status(p_key_set uuid,p_at timestamptz) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE k rtn_private.key_sets;policy rtn_private.key_review_policies;
 b rtn_private.banks;br rtn_private.bank_revisions;sr rtn_private.source_revisions;s rtn_private.sources;
 latest_parent uuid;latest_child uuid;permitted boolean:=false;reason text:='not_reviewed';
 policy_name text:='not_reviewed';validity text:='unassessed';hard_cutoff timestamptz;BEGIN
 SELECT * INTO k FROM rtn_private.key_sets WHERE id=p_key_set;
 IF FOUND AND p_at IS NOT NULL THEN
  SELECT * INTO policy FROM rtn_private.key_review_policies WHERE key_set_id=k.id;
  IF NOT FOUND THEN
   policy_name:='legacy-weekly-v1';
   permitted:=coalesce(k.editorial_review_before IS NOT NULL
    AND k.editorial_review_before<=(k.reviewed_at AT TIME ZONE 'Europe/Moscow')::date+7
    AND k.normative_cutoff_at IS NOT NULL AND p_at<k.normative_cutoff_at
    AND p_at<k.editorial_review_before::timestamp AT TIME ZONE 'Europe/Moscow',false);
   reason:=CASE WHEN permitted THEN 'ready' ELSE 'legacy_review_required' END;
  ELSE
   policy_name:=policy.policy_version;validity:=policy.legal_validity;hard_cutoff:=policy.legal_cutoff_at;
   IF hard_cutoff IS NOT NULL AND p_at>=hard_cutoff THEN reason:='legal_limit_reached';
   ELSE
    SELECT * INTO b FROM rtn_private.banks WHERE id=k.bank_id;
    SELECT * INTO br FROM rtn_private.bank_revisions WHERE id=k.bank_revision_id AND bank_id=k.bank_id;
    SELECT * INTO sr FROM rtn_private.source_revisions WHERE id=br.source_revision_id AND source_id=b.source_id;
    SELECT * INTO s FROM rtn_private.sources WHERE id=b.source_id;
    IF s.id IS NULL OR sr.id IS NULL OR s.last_sha256 IS DISTINCT FROM sr.sha256
     OR s.source_generation IS DISTINCT FROM k.source_generation
    THEN reason:='source_revision_changed';
    ELSE
     SELECT id INTO latest_parent FROM rtn_private.bank_revisions
      WHERE bank_id=coalesce(b.parent_bank_id,b.id) AND source_revision_id=sr.id
      ORDER BY normalization_version DESC,created_at DESC,id DESC LIMIT 1;
     SELECT id INTO latest_child FROM rtn_private.bank_revisions
      WHERE bank_id=b.id AND source_revision_id=sr.id
      ORDER BY normalization_version DESC,created_at DESC,id DESC LIMIT 1;
     IF latest_parent IS NULL OR latest_child IS DISTINCT FROM br.id
      OR(b.parent_bank_id IS NULL AND latest_parent IS DISTINCT FROM br.id)
      OR(b.parent_bank_id IS NOT NULL AND latest_parent IS DISTINCT FROM br.parent_bank_revision_id)
     THEN reason:='normalization_changed';
     ELSE permitted:=true;reason:='ready';END IF;
    END IF;
   END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('allowed',permitted,'admission_reason',reason,'approval_policy',policy_name,
  'legal_validity',validity,'legal_cutoff_at',hard_cutoff,'editorial_review_before',k.editorial_review_before,
  'editorial_status',CASE WHEN k.editorial_review_before IS NULL OR p_at IS NULL THEN 'unassessed'
   WHEN p_at>=k.editorial_review_before::timestamp AT TIME ZONE 'Europe/Moscow' THEN 'due' ELSE 'scheduled' END,
  'key_reviewed_at',k.reviewed_at);
END;$fn$;

CREATE FUNCTION rtn_private.review_policy_summary(p_key_set uuid,p_at timestamptz) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT(value-'allowed')||CASE WHEN value->>'approval_policy'='source-tracked-v2'
  THEN jsonb_build_object('normative_cutoff_at',value->'legal_cutoff_at') ELSE '{}'::jsonb END
 FROM(SELECT rtn_private.review_policy_status(p_key_set,p_at)value)x
$fn$;

CREATE FUNCTION public.review_rtn_keys_v2(p_bank_id uuid,p_bank_revision_id uuid,p_questions jsonb,
 p_review_note text,p_module jsonb,p_policy jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE actor uuid;bounds jsonb;hard_cutoff timestamptz;validity text;legal_note text;combined_note text;
 result jsonb;kid uuid;k rtn_private.key_sets;prior rtn_private.key_review_policies;
 separator constant text:=E'\n\nНормативная проверка: ';BEGIN
 actor:=rtn_private.assert_admin();
 IF p_policy IS NULL OR jsonb_typeof(p_policy) IS DISTINCT FROM 'object'
  OR octet_length(p_policy::text)>16384
  OR(SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(p_policy)key)
    IS DISTINCT FROM ARRAY['legal_assessment','legal_review_note','version']::text[]
  OR p_policy->>'version' IS DISTINCT FROM 'source-tracked-v2'
  OR p_policy->>'legal_assessment' IS DISTINCT FROM 'applicable_norms_and_end_dates_reviewed'
  OR jsonb_typeof(p_policy->'legal_review_note') IS DISTINCT FROM 'string'
 THEN RAISE EXCEPTION 'rtn_explicit_legal_assessment_required' USING ERRCODE='22023';END IF;
 legal_note:=btrim(p_policy->>'legal_review_note');
 IF length(legal_note) NOT BETWEEN 20 AND 2500 OR length(btrim(coalesce(p_review_note,''))) NOT BETWEEN 10 AND 4000
  OR position(separator IN legal_note)>0 OR position(separator IN p_review_note)>0
 THEN RAISE EXCEPTION 'rtn_substantive_legal_assessment_required' USING ERRCODE='22023';END IF;
 combined_note:=p_review_note||separator||legal_note;
 IF length(combined_note)>4000 THEN RAISE EXCEPTION 'rtn_review_note_too_large' USING ERRCODE='22023';END IF;
 bounds:=rtn_private.normative_bounds(p_module,p_questions);
 SELECT min((limit_row->>'date')::date::timestamp AT TIME ZONE 'Europe/Moscow') INTO hard_cutoff
  FROM jsonb_array_elements(bounds->'limits')limit_row WHERE limit_row->>'kind'='declared_validity';
 validity:=CASE WHEN hard_cutoff IS NULL THEN 'no_declared_cutoff_reviewed' ELSE 'bounded' END;
 -- The old RPC supplies all genuine source/question/material/actor checks and
 -- source/review locks. A sidecar is installed only for a NEW reviewed row.
 result:=public.review_rtn_keys(p_bank_id,p_bank_revision_id,p_questions,combined_note,p_module);
 kid:=(result->>'key_set_id')::uuid;
 SELECT * INTO STRICT k FROM rtn_private.key_sets WHERE id=kid;
 SELECT * INTO prior FROM rtn_private.key_review_policies WHERE key_set_id=kid;
 IF FOUND THEN
  IF prior.policy_version<>'source-tracked-v2' OR prior.legal_validity IS DISTINCT FROM validity
   OR prior.legal_cutoff_at IS DISTINCT FROM hard_cutoff
  THEN RAISE EXCEPTION 'rtn_review_policy_replay_conflict' USING ERRCODE='40001';END IF;
 ELSIF coalesce((result->>'replayed')::boolean,true) THEN
  RAISE EXCEPTION 'rtn_new_review_required_for_policy_v2' USING ERRCODE='22023';
 ELSE
  IF k.reviewed_by IS DISTINCT FROM actor OR k.editorial_review_before IS NULL
   OR NOT rtn_private.valid_questions(k.questions,true)
  THEN RAISE EXCEPTION 'rtn_explicit_legal_assessment_required' USING ERRCODE='22023';END IF;
  INSERT INTO rtn_private.key_review_policies(key_set_id,policy_version,legal_validity,legal_cutoff_at)
   VALUES(kid,'source-tracked-v2',validity,hard_cutoff);
 END IF;
 RETURN result||rtn_private.review_policy_summary(kid,clock_timestamp());
END;$fn$;

DO $hooks$ DECLARE old record;body text;anchor text;replacement text;BEGIN
 SELECT * INTO STRICT old FROM pg_temp.rtn_policy_old_functions
  WHERE oid='rtn_private.normative_current(uuid,timestamptz)'::regprocedure;
 body:=E' SELECT coalesce((rtn_private.review_policy_status(p_key_set,p_at)->>''allowed'')::boolean,false)\n';
 EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_policy_old_functions
  WHERE oid='rtn_private.assert_normative_current(uuid,timestamptz)'::regprocedure;
 anchor:='DETAIL=CASE WHEN editorial IS NULL THEN ''weekly_editorial_review_deadline_required'' ELSE ''review_deadline_reached'' END';
 replacement:='DETAIL=coalesce(rtn_private.review_policy_status(p_key_set,p_at)->>''admission_reason'',''not_reviewed'')';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_ASSERT_ANCHOR_CHANGED';END IF;
 EXECUTE replace(old.definition,old.prosrc,replace(old.prosrc,anchor,replacement));

 SELECT * INTO STRICT old FROM pg_temp.rtn_policy_old_functions WHERE oid='public.get_rtn_workspace(uuid)'::regprocedure;
 body:=old.prosrc;
 anchor:='jsonb_agg(jsonb_build_object(''id'',b.id';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_WORKSPACE_START_CHANGED';END IF;
 body:=replace(body,anchor,'jsonb_agg((jsonb_build_object(''id'',b.id');
 anchor:='''check_status'',coalesce(open_check.status,s.last_status,''not_checked'')) ORDER BY b.code)';
 replacement:='''check_status'',coalesce(open_check.status,s.last_status,''not_checked'')) || rtn_private.review_policy_summary(active_k.id,clock_timestamp())) ORDER BY b.code)';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_WORKSPACE_END_CHANGED';END IF;
 body:=replace(body,anchor,replacement);
 anchor:='''question_count'',coalesce(active_br.question_count,br.question_count,0),''release_id'',r.id,''source_revision_id''';
 replacement:='''question_count'',coalesce(active_br.question_count,br.question_count,0),''release_id'',r.id,''published_at'',r.published_at,''source_revision_id''';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_RELEASE_DATE_CHANGED';END IF;
 body:=replace(body,anchor,replacement);
 anchor:='''active_release'',CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object(''release_id'',r.id,';
 replacement:=anchor||'''published_at'',r.published_at,';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_ACTIVE_RELEASE_CHANGED';END IF;
 body:=replace(body,anchor,replacement);
 EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_policy_old_functions WHERE oid='public.get_rtn_editorial_workspace()'::regprocedure;
 body:=old.prosrc;
 anchor:=E' RETURN jsonb_build_object(\n';
 replacement:=anchor||E'  ''review_policy_capabilities'',jsonb_build_object(''source_tracked_v2'',true,''version'',''source-tracked-v2'',''legal_assessment'',''applicable_norms_and_end_dates_reviewed''),\n';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_CAPABILITY_CHANGED';END IF;
 body:=replace(body,anchor,replacement);
 anchor:='jsonb_agg(jsonb_build_object(''id'',k.id';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_EDITORIAL_START_CHANGED';END IF;
 body:=replace(body,anchor,'jsonb_agg((jsonb_build_object(''id'',k.id');
 anchor:='''reviewed_at'',k.reviewed_at) ORDER BY k.reviewed_at DESC,k.id)';
 replacement:='''reviewed_at'',k.reviewed_at) || rtn_private.review_policy_summary(k.id,clock_timestamp())) ORDER BY k.reviewed_at DESC,k.id)';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_EDITORIAL_END_CHANGED';END IF;
 body:=replace(body,anchor,replacement);
 EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_policy_old_functions WHERE oid='public.get_rtn_student_workspace()'::regprocedure;
 body:=old.prosrc;anchor:='jsonb_agg(jsonb_build_object(''id'',a.id';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_STUDENT_START_CHANGED';END IF;
 body:=replace(body,anchor,'jsonb_agg((jsonb_build_object(''id'',a.id');
 anchor:='AND jsonb_array_length(k2.materials)>0)) ORDER BY a.assigned_at DESC)';
 replacement:='AND jsonb_array_length(k2.materials)>0)) || rtn_private.review_policy_summary(current_k.id,clock_timestamp())) ORDER BY a.assigned_at DESC)';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_STUDENT_END_CHANGED';END IF;
 body:=replace(body,anchor,replacement);EXECUTE replace(old.definition,old.prosrc,body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_policy_old_functions WHERE oid='public.get_rtn_assignment(uuid)'::regprocedure;
 anchor:='''normative_cutoff_at'',CASE WHEN k.editorial_review_before IS NOT NULL THEN k.normative_cutoff_at END),';
 replacement:='''normative_cutoff_at'',CASE WHEN k.editorial_review_before IS NOT NULL THEN k.normative_cutoff_at END) || rtn_private.review_policy_summary(k.id,clock_timestamp()),';
 IF(length(old.prosrc)-length(replace(old.prosrc,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_ASSIGNMENT_END_CHANGED';END IF;
 EXECUTE replace(old.definition,old.prosrc,replace(old.prosrc,anchor,replacement));
END;$hooks$;

DO $new_acl$ DECLARE r record;g record;BEGIN
 FOR g IN SELECT DISTINCT a.grantee FROM pg_class c CROSS JOIN LATERAL
  aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))a
  WHERE c.oid='rtn_private.key_review_policies'::regclass AND a.grantee<>c.relowner LOOP
  EXECUTE format('REVOKE ALL ON TABLE rtn_private.key_review_policies FROM %s',CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
 END LOOP;
 FOR r IN SELECT p.oid,p.proowner,p.oid::regprocedure::text signature,p.proname FROM pg_proc p
  WHERE p.oid IN('rtn_private.review_policy_status(uuid,timestamptz)'::regprocedure,
   'rtn_private.review_policy_summary(uuid,timestamptz)'::regprocedure,
   'public.review_rtn_keys_v2(uuid,uuid,jsonb,text,jsonb,jsonb)'::regprocedure) LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT proacl FROM pg_proc WHERE oid=r.oid),acldefault('f',r.proowner)))a WHERE a.grantee<>r.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',r.signature,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
  IF r.proname='review_rtn_keys_v2' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',r.signature);END IF;
 END LOOP;
END;$new_acl$;
DO $postimage$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_policy_old_functions old LEFT JOIN pg_proc p ON p.oid=old.oid
  WHERE p.oid IS NULL OR to_jsonb(p)-'prosrc' IS DISTINCT FROM old.metadata)
 THEN RAISE EXCEPTION 'RTN_REVIEW_POLICY_EXISTING_AUTHORITY_CHANGED';END IF;
END;$postimage$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261122133000_rtn_manual_source_backoff.sql
BEGIN;
-- The manual bank-source entrypoint must respect the same publisher denial
-- deadline as the installed scheduler. No run/source/lease/schedule is changed.
-- A denied request returns the existing terminal receipt, which the unchanged
-- HTTP handler returns before claim_rtn_check or any official GET.
CREATE TEMP TABLE rtn_manual_retry_old_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p) AS catalog,CASE WHEN p.oid IN(
  to_regprocedure('public.request_rtn_source_check(uuid,uuid)'),
  to_regprocedure('public.get_rtn_workspace(uuid)')) THEN pg_get_functiondef(p.oid) END AS definition
 FROM pg_proc p;
DO $manual_retry_preimage$ DECLARE p pg_proc%ROWTYPE;BEGIN
 IF current_user<>'postgres' OR to_regprocedure('rtn_private.source_retry_after(uuid)') IS NOT NULL
 THEN RAISE EXCEPTION 'RTN_MANUAL_RETRY_REQUIRES_FRESH_OWNER_INSTALL';END IF;
 SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure('public.request_rtn_source_check(uuid,uuid)');
 IF p.oid IS NULL OR md5(p.prosrc) IS DISTINCT FROM '037dfd60274a288af498e9501a5f0e91'
  OR pg_get_userbyid(p.proowner)<>'postgres' OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
  OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public'] OR NOT p.prosecdef OR p.provolatile<>'v'
 THEN RAISE EXCEPTION 'RTN_MANUAL_RETRY_REQUEST_PREIMAGE_OR_AUTHORITY_CHANGED';END IF;
 SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure('public.get_rtn_workspace(uuid)');
 IF p.oid IS NULL OR md5(p.prosrc) IS DISTINCT FROM '606b6511c2cfd918dfe77fe6026cb4ee'
  OR pg_get_userbyid(p.proowner)<>'postgres' OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
  OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public'] OR NOT p.prosecdef OR p.provolatile<>'s'
 THEN RAISE EXCEPTION 'RTN_MANUAL_RETRY_WORKSPACE_PREIMAGE_OR_AUTHORITY_CHANGED';END IF;
END;$manual_retry_preimage$;

CREATE FUNCTION rtn_private.source_retry_after(p_source uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT CASE WHEN r.status='error' THEN r.completed_at+
  CASE WHEN r.http_status IN(401,403,429)
   OR r.error IN('OFFICIAL_HTTP_401','OFFICIAL_HTTP_403','OFFICIAL_HTTP_429')
   THEN interval '24 hours' ELSE interval '1 hour' END ELSE NULL END
 FROM rtn_private.check_runs r WHERE r.source_id=p_source
  AND r.status IN('changed','unchanged','error') AND r.completed_at IS NOT NULL
 ORDER BY r.completed_at DESC,r.id DESC LIMIT 1
$fn$;
-- Provider default grants must not expose this private source-history helper.
DO $manual_retry_acl$ DECLARE g record;BEGIN
 FOR g IN SELECT DISTINCT a.grantee FROM pg_proc p
  CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
  WHERE p.oid='rtn_private.source_retry_after(uuid)'::regprocedure AND a.grantee<>p.proowner LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION rtn_private.source_retry_after(uuid) FROM %s',
   CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
 END LOOP;
END;$manual_retry_acl$;

DO $manual_retry_hooks$ DECLARE old record;body text;anchor text;replacement text;BEGIN
 SELECT * INTO STRICT old FROM pg_temp.rtn_manual_retry_old_functions
  WHERE oid='public.request_rtn_source_check(uuid,uuid)'::regprocedure;
 body:=old.catalog->>'prosrc';
 anchor:='DECLARE r rtn_private.check_runs;BEGIN';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_MANUAL_RETRY_DECLARATION_ANCHOR_CHANGED';END IF;
 body:=replace(body,anchor,'DECLARE r rtn_private.check_runs;retry_after timestamptz;checked_at timestamptz;BEGIN');
 anchor:=' PERFORM pg_advisory_xact_lock(hashtextextended(''rtn:source:''||p_source_id::text,20261114));';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_MANUAL_RETRY_LOCK_ANCHOR_CHANGED';END IF;
 replacement:=anchor||E'\n -- Completion updates hold the source row. Read the latest terminal result\n'
  ||E' -- and the wall clock only AFTER waiting for that row/old source lock.\n'
  ||E' PERFORM 1 FROM rtn_private.sources WHERE id=p_source_id FOR UPDATE;\n'
  ||E' retry_after:=rtn_private.source_retry_after(p_source_id);\n'
  ||E' checked_at:=clock_timestamp();\n'
  ||E' IF retry_after>checked_at THEN\n'
  ||E'  SELECT * INTO STRICT r FROM rtn_private.check_runs WHERE source_id=p_source_id\n'
  ||E'   AND status IN(''changed'',''unchanged'',''error'') AND completed_at IS NOT NULL\n'
  ||E'   ORDER BY completed_at DESC,id DESC LIMIT 1;\n'
  ||E'  RETURN jsonb_build_object(''run_id'',r.id,''status'',r.status,''queued_at'',r.queued_at,\n'
  ||E'   ''replayed'',true,''retry_after'',retry_after,''can_manual_check'',false);\n'
  ||E' END IF;';
 body:=replace(body,anchor,replacement);
 EXECUTE replace(old.definition,old.catalog->>'prosrc',body);

 SELECT * INTO STRICT old FROM pg_temp.rtn_manual_retry_old_functions
  WHERE oid='public.get_rtn_workspace(uuid)'::regprocedure;
 body:=old.catalog->>'prosrc';
 anchor:='''can_manual_check'',can_manage AND rtn_private.entitled(p_organization_id,b.id),';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_MANUAL_RETRY_WORKSPACE_FIELD_ANCHOR_CHANGED';END IF;
 body:=replace(body,anchor,'''next_check_after'',retry.next_check_after,''can_manual_check'',can_manage AND rtn_private.entitled(p_organization_id,b.id) AND coalesce(clock_timestamp()>=retry.next_check_after,true),');
 anchor:=' FROM rtn_private.banks b JOIN rtn_private.sources s ON s.id=b.source_id';
 IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_MANUAL_RETRY_WORKSPACE_JOIN_ANCHOR_CHANGED';END IF;
 body:=replace(body,anchor,anchor||E'\n LEFT JOIN LATERAL(SELECT rtn_private.source_retry_after(s.id)next_check_after)retry ON true');
 EXECUTE replace(old.definition,old.catalog->>'prosrc',body);
END;$manual_retry_hooks$;

DO $manual_retry_postimage$ DECLARE request_oid oid:='public.request_rtn_source_check(uuid,uuid)'::regprocedure;
 workspace_oid oid:='public.get_rtn_workspace(uuid)'::regprocedure;BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_manual_retry_old_functions old LEFT JOIN pg_proc p ON p.oid=old.oid
  WHERE p.oid IS NULL OR CASE WHEN p.oid IN(request_oid,workspace_oid) THEN
   to_jsonb(p)-'prosrc' IS DISTINCT FROM old.catalog-'prosrc'
   ELSE to_jsonb(p) IS DISTINCT FROM old.catalog END)
  OR(SELECT count(*) FROM pg_proc)<>(SELECT count(*)+1 FROM pg_temp.rtn_manual_retry_old_functions)
 THEN RAISE EXCEPTION 'RTN_MANUAL_RETRY_UNEXPECTED_FUNCTION_DELTA';END IF;
END;$manual_retry_postimage$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261123100000_rtn_manual_source_import.sql
BEGIN;
-- Legal browser-acquired original intake, separate from automatic HTTP health.
-- No old source check, course, result, key, permission or schedule is rewritten.
CREATE TEMP TABLE rtn_intake_old_functions ON COMMIT DROP AS
 SELECT p.oid,to_jsonb(p)data,CASE WHEN p.oid IN(to_regprocedure('public.get_rtn_workspace(uuid)'),
  to_regprocedure('public.get_rtn_editorial_workspace()'))THEN pg_get_functiondef(p.oid)END definition FROM pg_proc p;
DO $preimage$ DECLARE p pg_proc%ROWTYPE;wanted record;BEGIN
 IF current_user<>'postgres' OR to_regclass('rtn_private.manual_source_intakes')IS NOT NULL
 THEN RAISE EXCEPTION 'RTN_MANUAL_IMPORT_REQUIRES_FRESH_OWNER_INSTALL';END IF;
 FOR wanted IN SELECT * FROM(VALUES
  ('public.get_rtn_workspace(uuid)','8a20a5905c5a6c422c91583ecb26c69f'),
  ('public.get_rtn_editorial_workspace()','3d3308de35e87d456848d3ec8671ad37'))x(signature,body_md5)LOOP
  SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure(wanted.signature);
  IF p.oid IS NULL OR md5(p.prosrc)IS DISTINCT FROM wanted.body_md5 OR pg_get_userbyid(p.proowner)<>'postgres'
   OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
   OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public'] OR NOT p.prosecdef OR p.provolatile<>'s'
  THEN RAISE EXCEPTION 'RTN_MANUAL_IMPORT_PREIMAGE_CHANGED:%',wanted.signature;END IF;
 END LOOP;
END;$preimage$;

CREATE TABLE rtn_private.manual_source_intakes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,
 source_id uuid NOT NULL REFERENCES rtn_private.sources(id),
 source_revision_id uuid NOT NULL REFERENCES rtn_private.source_revisions(id),
 expected_generation integer NOT NULL CHECK(expected_generation>=0),
 accepted_generation integer NOT NULL CHECK(accepted_generation>0),
 sha256 text NOT NULL CHECK(sha256~'^[0-9a-f]{64}$'),
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 16777216),
 media_type text NOT NULL CHECK(media_type IN('application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
 original_path text NOT NULL,publication_page_url text NOT NULL,document_url text NOT NULL,
 attestation_version text NOT NULL CHECK(attestation_version='official-current-location-v1'),
 request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
 received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE rtn_private.manual_source_intakes ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER rtn_manual_source_intake_frozen BEFORE UPDATE OR DELETE ON rtn_private.manual_source_intakes
 FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER rtn_manual_source_intake_no_truncate BEFORE TRUNCATE ON rtn_private.manual_source_intakes
 FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();

CREATE FUNCTION rtn_private.assert_manual_import_actor(p_actor uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 PERFORM rtn_private.assert_service();
 IF p_actor IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_actor)
  OR NOT public.has_role(p_actor,'admin'::public.app_role)
  OR EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=p_actor)
  OR EXISTS(SELECT 1 FROM public.profiles WHERE user_id=p_actor AND blocked_at IS NOT NULL)
  OR NOT coalesce(billing_access_private.actor_allowed(p_actor),false)
 THEN RAISE EXCEPTION 'rtn_manual_import_active_admin_required' USING ERRCODE='42501';END IF;
END;$fn$;

CREATE FUNCTION rtn_private.manual_source_intake_receipt(p_intake uuid,p_replayed boolean) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object('intake_id',i.id,'request_id',i.request_id,'source_id',i.source_id,
  'revision_id',i.source_revision_id,'sha256',i.sha256,'byte_size',i.byte_size,'received_at',i.received_at,
  'acquisition_method','admin_upload','replayed',p_replayed,
  'normalization_required',NOT EXISTS(SELECT 1 FROM rtn_private.bank_revisions WHERE source_revision_id=i.source_revision_id),
  'accepted_generation',i.accepted_generation,
  'still_current',s.last_sha256=i.sha256 AND s.source_generation=i.accepted_generation,
  'automatic_verification_advanced',false)
 FROM rtn_private.manual_source_intakes i JOIN rtn_private.sources s ON s.id=i.source_id WHERE i.id=p_intake
$fn$;

CREATE FUNCTION public.finalize_rtn_manual_source_import(p_actor_uid uuid,p_request_id uuid,p_source_id uuid,
 p_expected_generation integer,p_file jsonb,p_provenance jsonb,p_normalized_banks jsonb DEFAULT '[]') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE s rtn_private.sources;prior rtn_private.manual_source_intakes;rev rtn_private.source_revisions;
 intake_id uuid:=gen_random_uuid();fingerprint text;file_sha text;file_bytes integer;file_type text;file_path text;
 parser_name text;extension text;page_url text;document_location text;object_meta jsonb;revision_id uuid;
 accepted_generation integer;inserted_id uuid;BEGIN
 PERFORM rtn_private.assert_service();
 IF p_actor_uid IS NULL OR p_request_id IS NULL OR p_source_id IS NULL
  OR p_expected_generation IS NULL OR p_expected_generation<0
 THEN RAISE EXCEPTION 'rtn_manual_import_invalid_request' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor_uid::text,42007));
 PERFORM rtn_private.assert_manual_import_actor(p_actor_uid);
 IF jsonb_typeof(p_file)IS DISTINCT FROM 'object' OR octet_length(coalesce(p_file,'null')::text)>8192
  OR(SELECT array_agg(key ORDER BY key)FROM jsonb_object_keys(p_file)key)
    IS DISTINCT FROM ARRAY['byte_size','media_type','original_path','original_verified','parser','sha256']::text[]
  OR jsonb_typeof(p_provenance)IS DISTINCT FROM 'object' OR octet_length(coalesce(p_provenance,'null')::text)>16384
  OR(SELECT array_agg(key ORDER BY key)FROM jsonb_object_keys(p_provenance)key)
    IS DISTINCT FROM ARRAY['attestation_version','document_url','publication_page_url']::text[]
  OR p_provenance->>'attestation_version'IS DISTINCT FROM 'official-current-location-v1'
  OR jsonb_typeof(p_normalized_banks)IS DISTINCT FROM 'array' OR octet_length(p_normalized_banks::text)>2000000
  OR p_file->'original_verified'IS DISTINCT FROM 'true'::jsonb
  OR jsonb_typeof(p_file->'sha256')IS DISTINCT FROM 'string' OR p_file->>'sha256'!~'^[0-9a-f]{64}$'
  OR jsonb_typeof(p_file->'byte_size')IS DISTINCT FROM 'number' OR p_file->>'byte_size'!~'^[1-9][0-9]{0,7}$'
 THEN RAISE EXCEPTION 'rtn_manual_import_verified_file_required' USING ERRCODE='22023';END IF;
 file_sha:=p_file->>'sha256';file_bytes:=(p_file->>'byte_size')::integer;
 file_type:=p_file->>'media_type';file_path:=p_file->>'original_path';parser_name:=p_file->>'parser';
 page_url:=p_provenance->>'publication_page_url';document_location:=p_provenance->>'document_url';
 IF file_bytes>16777216 OR NOT rtn_private.official_url(page_url) OR NOT rtn_private.official_url(document_location)
  OR page_url~'[?#[:space:]]' OR document_location~'[?#[:space:]]'
  OR length(page_url)>4000 OR length(document_location)>4000
 THEN RAISE EXCEPTION 'rtn_manual_import_official_provenance_required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn:source:'||p_source_id::text,20261114));
 SELECT * INTO s FROM rtn_private.sources WHERE id=p_source_id FOR UPDATE;
 IF NOT FOUND OR NOT s.active THEN RAISE EXCEPTION 'rtn_manual_import_source_unavailable' USING ERRCODE='22023';END IF;
 -- Revalidate the real actor after waiting, without ever changing auth claims.
 PERFORM rtn_private.assert_manual_import_actor(p_actor_uid);
 extension:=CASE WHEN s.parser='industrial-pdf' THEN 'pdf' ELSE 'xlsx' END;
 IF parser_name IS DISTINCT FROM s.parser
  OR file_type IS DISTINCT FROM(CASE WHEN s.parser='industrial-pdf' THEN 'application/pdf' ELSE 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' END)
  OR file_path IS DISTINCT FROM p_source_id::text||'/'||file_sha||'.'||extension
 THEN RAISE EXCEPTION 'rtn_manual_import_source_file_mismatch' USING ERRCODE='22023';END IF;
 SELECT o.metadata INTO object_meta FROM storage.objects o JOIN storage.buckets b ON b.id=o.bucket_id
  WHERE o.bucket_id='rtn-sources' AND o.name=file_path AND b.public IS FALSE;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_manual_import_private_original_required' USING ERRCODE='22023';END IF;
 IF object_meta?'size' THEN
  IF coalesce(object_meta->>'size','')!~'^[0-9]{1,10}$'
  THEN RAISE EXCEPTION 'rtn_manual_import_private_original_mismatch' USING ERRCODE='22023';END IF;
  IF(object_meta->>'size')::bigint<>file_bytes
  THEN RAISE EXCEPTION 'rtn_manual_import_private_original_mismatch' USING ERRCODE='22023';END IF;
 END IF;
 IF object_meta?'mimetype' AND object_meta->>'mimetype'IS DISTINCT FROM file_type
 THEN RAISE EXCEPTION 'rtn_manual_import_private_original_mismatch' USING ERRCODE='22023';END IF;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('source_id',p_source_id,
  'expected_generation',p_expected_generation,'file',p_file,'provenance',p_provenance,'normalized_banks',p_normalized_banks)::text,'UTF8')),'hex');
 SELECT * INTO prior FROM rtn_private.manual_source_intakes WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.request_sha256 IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'rtn_manual_import_request_conflict' USING ERRCODE='40001';END IF;
  RETURN rtn_private.manual_source_intake_receipt(prior.id,true);
 END IF;
 -- No legacy queued/running fetch may later rewind the accepted content pointer.
 -- Both normal enqueue paths serialize on the source row or old advisory lock.
 IF EXISTS(SELECT 1 FROM rtn_private.check_runs WHERE source_id=s.id AND status IN('queued','running'))
 THEN RAISE EXCEPTION 'rtn_manual_import_source_busy' USING ERRCODE='40001';END IF;
 IF s.source_generation<>p_expected_generation THEN RAISE EXCEPTION 'rtn_manual_import_generation_conflict' USING ERRCODE='40001';END IF;
 SELECT * INTO rev FROM rtn_private.source_revisions WHERE source_id=s.id AND sha256=file_sha;
 IF FOUND THEN
  IF s.last_sha256 IS NOT NULL AND s.last_sha256 IS DISTINCT FROM file_sha
  THEN RAISE EXCEPTION 'rtn_manual_import_historical_revision_requires_review' USING ERRCODE='40001';END IF;
  IF rev.original_path IS DISTINCT FROM file_path OR rev.byte_size<>file_bytes OR rev.media_type IS DISTINCT FROM file_type
  THEN RAISE EXCEPTION 'rtn_manual_import_original_conflict' USING ERRCODE='40001';END IF;
  revision_id:=rev.id;
 ELSE
  INSERT INTO rtn_private.source_revisions(source_id,sha256,original_path,media_type,byte_size,document_url,metadata)
   VALUES(s.id,file_sha,file_path,file_type,file_bytes,document_location,jsonb_build_object(
    'acquisition_method','admin_upload','manual_intake_id',intake_id,'attestation_version','official-current-location-v1',
    'source_page_url',page_url,'parser_revision','rtn-manual-intake-v1','dates_require_review',true,
    'official_answer_keys_supplied',false))RETURNING id INTO revision_id;
 END IF;
 accepted_generation:=s.source_generation;
 IF s.last_sha256 IS DISTINCT FROM file_sha THEN
  UPDATE rtn_private.sources SET last_sha256=file_sha,source_generation=source_generation+1 WHERE id=s.id
   RETURNING source_generation INTO accepted_generation;
 END IF;
 -- A repeated original must never replay its old pinned extraction over a
 -- subsequently reviewed normalization correction. Corrections have their own
 -- explicit CAS/note workflow; a new intake reuses that immutable history.
 IF jsonb_array_length(p_normalized_banks)>0
  AND NOT EXISTS(SELECT 1 FROM rtn_private.bank_revisions WHERE source_revision_id=revision_id)
 THEN PERFORM rtn_private.normalize_revision(revision_id,p_normalized_banks);END IF;
 INSERT INTO rtn_private.manual_source_intakes(id,request_id,source_id,source_revision_id,expected_generation,accepted_generation,
  sha256,byte_size,media_type,original_path,publication_page_url,document_url,attestation_version,request_sha256)
 VALUES(intake_id,p_request_id,s.id,revision_id,p_expected_generation,accepted_generation,file_sha,file_bytes,file_type,file_path,
  page_url,document_location,'official-current-location-v1',fingerprint)
 ON CONFLICT(request_id)DO NOTHING RETURNING id INTO inserted_id;
 IF inserted_id IS NULL THEN RAISE EXCEPTION 'rtn_manual_import_request_conflict' USING ERRCODE='40001';END IF;
 RETURN rtn_private.manual_source_intake_receipt(intake_id,false);
END;$fn$;

DO $read_metadata$ DECLARE old record;body text;anchor text;replacement text;BEGIN
 SELECT * INTO STRICT old FROM pg_temp.rtn_intake_old_functions WHERE oid='public.get_rtn_editorial_workspace()'::regprocedure;
 anchor:=E' RETURN jsonb_build_object(\n';
 replacement:=anchor||E'  ''manual_source_import_capability'',jsonb_build_object(''version'',''rtn-manual-intake-v1'',''attestation_version'',''official-current-location-v1'',''max_file_bytes'',16777216),\n';
 IF(length(old.data->>'prosrc')-length(replace(old.data->>'prosrc',anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_MANUAL_IMPORT_CAPABILITY_ANCHOR_CHANGED';END IF;
 body:=replace(old.data->>'prosrc',anchor,replacement);EXECUTE replace(old.definition,old.data->>'prosrc',body);
 SELECT * INTO STRICT old FROM pg_temp.rtn_intake_old_functions WHERE oid='public.get_rtn_workspace(uuid)'::regprocedure;
 anchor:='''last_checked_at'',s.last_checked_at,';
 replacement:='''source_acquisition_method'',CASE WHEN active_sr.id IS NOT NULL THEN CASE WHEN active_sr.metadata->>''acquisition_method''=''admin_upload'' THEN ''admin_upload'' WHEN EXISTS(SELECT 1 FROM rtn_private.check_runs checked WHERE checked.revision_id=active_sr.id AND checked.status IN(''changed'',''unchanged'') AND checked.http_status=200)THEN ''official_http'' ELSE ''unknown'' END ELSE CASE WHEN sr.metadata->>''acquisition_method''=''admin_upload'' THEN ''admin_upload'' WHEN EXISTS(SELECT 1 FROM rtn_private.check_runs checked WHERE checked.revision_id=sr.id AND checked.status IN(''changed'',''unchanged'') AND checked.http_status=200)THEN ''official_http'' ELSE ''unknown'' END END,''source_received_at'',CASE WHEN active_sr.id IS NOT NULL THEN active_sr.captured_at ELSE sr.captured_at END,'||anchor;
 IF(length(old.data->>'prosrc')-length(replace(old.data->>'prosrc',anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'RTN_MANUAL_IMPORT_ORIGIN_ANCHOR_CHANGED';END IF;
 body:=replace(old.data->>'prosrc',anchor,replacement);EXECUTE replace(old.definition,old.data->>'prosrc',body);
END;$read_metadata$;

DO $new_acl$ DECLARE r record;g record;BEGIN
 FOR g IN SELECT DISTINCT a.grantee FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))a
  WHERE c.oid='rtn_private.manual_source_intakes'::regclass AND a.grantee<>c.relowner LOOP
  EXECUTE format('REVOKE ALL ON TABLE rtn_private.manual_source_intakes FROM %s',CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
 END LOOP;
 FOR r IN SELECT p.oid,p.proowner,p.oid::regprocedure::text signature,p.proname FROM pg_proc p WHERE p.oid IN(
  'rtn_private.assert_manual_import_actor(uuid)'::regprocedure,
  'rtn_private.manual_source_intake_receipt(uuid,boolean)'::regprocedure,
  'public.finalize_rtn_manual_source_import(uuid,uuid,uuid,integer,jsonb,jsonb,jsonb)'::regprocedure)LOOP
  FOR g IN SELECT DISTINCT a.grantee FROM aclexplode(coalesce((SELECT proacl FROM pg_proc WHERE oid=r.oid),acldefault('f',r.proowner)))a WHERE a.grantee<>r.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',r.signature,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
  IF r.proname='finalize_rtn_manual_source_import' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',r.signature);END IF;
 END LOOP;
END;$new_acl$;
DO $postimage$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_temp.rtn_intake_old_functions old LEFT JOIN pg_proc p ON p.oid=old.oid WHERE p.oid IS NULL OR
  CASE WHEN p.oid IN('public.get_rtn_workspace(uuid)'::regprocedure,'public.get_rtn_editorial_workspace()'::regprocedure)
   THEN to_jsonb(p)-'prosrc'IS DISTINCT FROM old.data-'prosrc' ELSE to_jsonb(p)IS DISTINCT FROM old.data END)
  OR(SELECT count(*)FROM pg_proc)<>(SELECT count(*)+3 FROM pg_temp.rtn_intake_old_functions)
 THEN RAISE EXCEPTION 'RTN_MANUAL_IMPORT_UNEXPECTED_FUNCTION_DELTA';END IF;
END;$postimage$;

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261128103000_rtn_reviewed_question_annotations.sql
BEGIN;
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

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261129150000_rtn_private_energy_normalization_and_pilot.sql
BEGIN;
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

COMMIT;

-- EXACT QUALIFIED MAIN SOURCE: 20261130100000_rtn_b11_source_rule.sql
BEGIN;
-- OFFLINE CHECK-ONLY candidate. Root/native/production qualification and separate install ACK remain required.
-- No source, bank, original, grant, queue, review, release or result row is written here.
DO $b11_closed_rule$
DECLARE v_check pg_constraint%ROWTYPE;v_sources_before jsonb;v_banks_before jsonb;v_metadata_before jsonb;v_metadata_after jsonb;
BEGIN
 IF current_user<>'postgres'OR to_regclass('rtn_private.sources')IS NULL OR to_regclass('rtn_private.banks')IS NULL
 THEN RAISE EXCEPTION 'RTN_B11_CHECK_CONTEXT_CHANGED';END IF;
 LOCK TABLE rtn_private.sources IN ACCESS EXCLUSIVE MODE;
 LOCK TABLE rtn_private.banks IN SHARE MODE;
 SELECT * INTO STRICT v_check FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check';
 IF v_check.contype<>'c'OR NOT v_check.convalidated OR v_check.condeferrable OR v_check.condeferred
  OR pg_get_constraintdef(v_check.oid,true)IS DISTINCT FROM 'CHECK (trusted_anchor_rule = ANY (ARRAY[''a1''::text, ''energy-xlsx''::text]))'
  OR EXISTS(SELECT 1 FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)
   AND(pg_get_userbyid(c.relowner)<>'postgres'OR NOT c.relrowsecurity OR c.relforcerowsecurity))
  OR EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))a
   WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND a.grantee<>c.relowner)
  OR EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass))
 THEN RAISE EXCEPTION 'RTN_B11_CHECK_PREIMAGE_CHANGED';END IF;
 IF EXISTS(SELECT 1 FROM rtn_private.sources WHERE code='rtn-industrial-b1-1-public'OR trusted_anchor_rule='b1-1')
  OR EXISTS(SELECT 1 FROM rtn_private.banks WHERE code IN('B.1.1','Б.1.1'))
 THEN RAISE EXCEPTION 'RTN_B11_SOURCE_ALREADY_PRESENT';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(s)ORDER BY s.id),'[]'::jsonb)INTO v_sources_before FROM rtn_private.sources s;
 SELECT coalesce(jsonb_agg(to_jsonb(b)ORDER BY b.id),'[]'::jsonb)INTO v_banks_before FROM rtn_private.banks b;
 SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'columns',(SELECT jsonb_agg(to_jsonb(a)ORDER BY a.attrelid,a.attnum)FROM pg_attribute a WHERE a.attrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND a.attnum>0 AND NOT a.attisdropped),
 'defaults',(SELECT coalesce(jsonb_agg(to_jsonb(d)ORDER BY d.adrelid,d.adnum),'[]'::jsonb)FROM pg_attrdef d WHERE d.adrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'other_constraints',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND NOT(c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check')),
 'indexes',(SELECT jsonb_agg(to_jsonb(i)ORDER BY i.indexrelid)FROM pg_index i WHERE i.indrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'triggers',(SELECT jsonb_agg(to_jsonb(t)ORDER BY t.oid)FROM pg_trigger t WHERE t.tgrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.oid),'[]'::jsonb)FROM pg_policy p WHERE p.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass))) INTO v_metadata_before;
 ALTER TABLE rtn_private.sources DROP CONSTRAINT sources_trusted_anchor_rule_check;
 ALTER TABLE rtn_private.sources ADD CONSTRAINT sources_trusted_anchor_rule_check
  CHECK(trusted_anchor_rule IN('a1','energy-xlsx','b1-1'));
 SELECT * INTO STRICT v_check FROM pg_constraint c WHERE c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check';
 IF v_check.contype<>'c'OR NOT v_check.convalidated OR v_check.condeferrable OR v_check.condeferred
  OR pg_get_constraintdef(v_check.oid,true)IS DISTINCT FROM 'CHECK (trusted_anchor_rule = ANY (ARRAY[''a1''::text, ''energy-xlsx''::text, ''b1-1''::text]))'
  OR v_sources_before IS DISTINCT FROM(SELECT coalesce(jsonb_agg(to_jsonb(s)ORDER BY s.id),'[]'::jsonb)FROM rtn_private.sources s)
  OR v_banks_before IS DISTINCT FROM(SELECT coalesce(jsonb_agg(to_jsonb(b)ORDER BY b.id),'[]'::jsonb)FROM rtn_private.banks b)
 THEN RAISE EXCEPTION 'RTN_B11_CHECK_POSTIMAGE_OR_OLD_ROWS_CHANGED';END IF;
 SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_class c WHERE c.oid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'columns',(SELECT jsonb_agg(to_jsonb(a)ORDER BY a.attrelid,a.attnum)FROM pg_attribute a WHERE a.attrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND a.attnum>0 AND NOT a.attisdropped),
 'defaults',(SELECT coalesce(jsonb_agg(to_jsonb(d)ORDER BY d.adrelid,d.adnum),'[]'::jsonb)FROM pg_attrdef d WHERE d.adrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'other_constraints',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.oid)FROM pg_constraint c WHERE c.conrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)AND NOT(c.conrelid='rtn_private.sources'::regclass AND c.conname='sources_trusted_anchor_rule_check')),
 'indexes',(SELECT jsonb_agg(to_jsonb(i)ORDER BY i.indexrelid)FROM pg_index i WHERE i.indrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'triggers',(SELECT jsonb_agg(to_jsonb(t)ORDER BY t.oid)FROM pg_trigger t WHERE t.tgrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass)),
 'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p)ORDER BY p.oid),'[]'::jsonb)FROM pg_policy p WHERE p.polrelid IN('rtn_private.sources'::regclass,'rtn_private.banks'::regclass))) INTO v_metadata_after;
 IF v_metadata_before IS DISTINCT FROM v_metadata_after THEN RAISE EXCEPTION 'RTN_B11_OTHER_CATALOG_CHANGED';END IF;
END;$b11_closed_rule$;

COMMIT;

-- BEGIN NEW ISOLATED BASELINE B11 CAPTURED PREREQUISITE FIXTURE
-- Public original source/bank/revision rows only, copied exactly from the qualified old native fixture.
-- Required by the unchanged historical on-demand migration guard; not a new registration on the live service.
-- Intentionally AFTER the B1.1 CHECK-only migration (which requires absence) and BEFORE answers' row snapshots.
BEGIN;
DO $fixture_only$BEGIN
 IF current_database()<>'managed_bridge_ci' OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'B11_CAPTURED_FIXTURE_ONLY_DISPOSABLE_PG17';END IF;
END;$fixture_only$;
-- MANAGED_BRIDGE_CAPTURED_B11_PREREQUISITES_PLACEHOLDER
COMMIT;
-- END NEW ISOLATED BASELINE B11 CAPTURED PREREQUISITE FIXTURE

-- EXACT QUALIFIED MAIN SOURCE: 20261130120000_rtn_on_demand_answers.sql
BEGIN;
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

COMMIT;
