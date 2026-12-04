-- LOCAL CANDIDATE ONLY. Reusable Tech ordinary-course bridge; no service/config/source evidence/binding/assignment is activated.
-- Latest verified official edition is accepted regardless year. Minimum official edition date defaults to NULL.
-- Existing six function hash/owner/ACL and active-index preconditions below are deliberately retained.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $precondition$
DECLARE f record;proc oid;BEGIN
 IF to_regnamespace('managed_rtn_course_private')IS NOT NULL THEN RAISE EXCEPTION 'managed_bridge_schema_already_exists' USING ERRCODE='55000';END IF;
 FOR f IN SELECT*FROM jsonb_to_recordset('[{"signature":"public.get_rtn_assignment(uuid)","md5":"e232a464f9829347574a4dcf72008e44","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.start_rtn_attempt(uuid)","md5":"37fe4b7fc4231c532367c5dab793abd4","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.get_rtn_attempt(uuid)","md5":"31ad768d48c58456b734f6f3bedc6f1a","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.get_rtn_student_workspace()","md5":"6af57ee9815f25c379b330c91d558d90","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.record_rtn_material_open(uuid,uuid)","md5":"e8ecc0ce7c54309dbfe5776d1c65542c","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.lpr_submit_test_attempt(uuid,jsonb,text,boolean)","md5":"df49d50498f25ba477eae7fc8ee4e908","acl_md5":"3e7f00ababa6f861d4dd1898e482d078","owner":"postgres"}]')AS x(signature text,md5 text,acl text,acl_md5 text,owner text)LOOP
 proc:=to_regprocedure(f.signature);
 IF proc IS NULL OR md5(pg_get_functiondef(proc))IS DISTINCT FROM f.md5 OR(SELECT pg_get_userbyid(proowner)FROM pg_proc WHERE oid=proc)IS DISTINCT FROM f.owner OR (CASE WHEN f.acl_md5 IS NOT NULL THEN(SELECT md5(proacl::text)FROM pg_proc WHERE oid=proc)IS DISTINCT FROM f.acl_md5 ELSE(SELECT proacl::text FROM pg_proc WHERE oid=proc)IS DISTINCT FROM f.acl END) THEN RAISE EXCEPTION 'managed_bridge_preimage_changed: %',f.signature USING ERRCODE='40001';END IF;
 END LOOP;
 IF md5(pg_get_indexdef(to_regclass('rtn_private.rtn_one_active_attempt')))IS DISTINCT FROM 'f90a5e0bcb9497496984eb3321934dbd'THEN RAISE EXCEPTION 'managed_bridge_active_index_changed' USING ERRCODE='40001';END IF;
END;$precondition$;
CREATE SCHEMA managed_rtn_course_private;
REVOKE ALL ON SCHEMA managed_rtn_course_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE managed_rtn_course_private.organization_services(
 organization_id uuid PRIMARY KEY CHECK(organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'),
 enabled boolean NOT NULL DEFAULT false,minimum_official_edition_on date DEFAULT NULL,updated_at timestamptz NOT NULL DEFAULT clock_timestamp());

-- Registry rows are private configuration, not course metadata, student consent or payment.
CREATE TABLE managed_rtn_course_private.course_configs(
 course_id uuid PRIMARY KEY,
 organization_id uuid NOT NULL CHECK(organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'),
 test_lesson_id uuid NOT NULL UNIQUE,
 parent_bank_id uuid NOT NULL REFERENCES rtn_private.banks(id),
 area_code text NOT NULL CHECK(length(btrim(area_code)) BETWEEN 1 AND 80),
 replacement_required boolean NOT NULL DEFAULT true CHECK(replacement_required),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp());
-- Append-only primary-source decisions. A later withdrawal supersedes an earlier acceptance for NEW attempts.
-- Old bindings keep their original evidence UUID and original source/date projection for history.
CREATE TABLE managed_rtn_course_private.source_evidence(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entry_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 parent_bank_id uuid NOT NULL REFERENCES rtn_private.banks(id),
 source_revision_id uuid NOT NULL REFERENCES rtn_private.source_revisions(id),
 source_sha256 text NOT NULL CHECK(source_sha256~'^[0-9a-f]{64}$'),
 official_edition_on date NOT NULL,
 official_date_kind text NOT NULL CHECK(official_date_kind IN('approved_on','effective_from','edition_on')),
 primary_evidence_url text NOT NULL CHECK(primary_evidence_url~'^https://[^[:space:]]+$'),
 verdict text NOT NULL CHECK(verdict IN('accepted','withdrawn')),
 currentness_review_note text NOT NULL CHECK(length(btrim(currentness_review_note)) BETWEEN 20 AND 4000),
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX managed_source_latest ON managed_rtn_course_private.source_evidence(parent_bank_id,source_revision_id,entry_no DESC);
ALTER TABLE managed_rtn_course_private.course_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE managed_rtn_course_private.source_evidence ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER managed_config_immutable BEFORE UPDATE OR DELETE ON managed_rtn_course_private.course_configs FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER managed_config_no_truncate BEFORE TRUNCATE ON managed_rtn_course_private.course_configs FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER managed_evidence_immutable BEFORE UPDATE OR DELETE ON managed_rtn_course_private.source_evidence FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER managed_evidence_no_truncate BEFORE TRUNCATE ON managed_rtn_course_private.source_evidence FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();

CREATE TABLE managed_rtn_course_private.binding_revisions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL CHECK(organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'),
 course_id uuid NOT NULL,
 test_lesson_id uuid NOT NULL,
 mode text NOT NULL DEFAULT 'replace_new_test' CHECK(mode='replace_new_test'),
 bank_id uuid NOT NULL REFERENCES rtn_private.banks(id),
 release_id uuid NOT NULL REFERENCES rtn_private.releases(id),
 key_set_id uuid NOT NULL REFERENCES rtn_private.key_sets(id),
 bank_revision_id uuid NOT NULL REFERENCES rtn_private.bank_revisions(id),
 source_revision_id uuid NOT NULL REFERENCES rtn_private.source_revisions(id),
 source_sha256 text NOT NULL CHECK(source_sha256~'^[0-9a-f]{64}$'),
 question_count integer NOT NULL CHECK(question_count>0),
 source_question_count integer NOT NULL CHECK(source_question_count>=question_count),
 parent_bank_id uuid NOT NULL REFERENCES rtn_private.banks(id),
 area_code text NOT NULL,coverage_kind text NOT NULL CHECK(coverage_kind IN('module','full_bank')),
 source_evidence_id uuid NOT NULL REFERENCES managed_rtn_course_private.source_evidence(id),
 CHECK((coverage_kind='module' AND question_count<source_question_count)OR(coverage_kind='full_bank' AND question_count=source_question_count)),
 scope_label text NOT NULL CHECK(length(btrim(scope_label)) BETWEEN 10 AND 2000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(course_id,release_id,scope_label));
CREATE TABLE managed_rtn_course_private.course_heads(
 course_id uuid PRIMARY KEY,
 binding_revision_id uuid NOT NULL REFERENCES managed_rtn_course_private.binding_revisions(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE managed_rtn_course_private.assignment_links(
 assignment_id uuid PRIMARY KEY REFERENCES rtn_private.assignments(id) ON DELETE CASCADE,
 organization_id uuid NOT NULL CHECK(organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'),
 course_id uuid NOT NULL,
 student_user_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp());
-- Enrollment/course UUIDs deliberately have no public-row FK: reset/removal/erasure must not cascade away immutable RTN history.
ALTER TABLE rtn_private.attempts ADD COLUMN managed_binding_revision_id uuid REFERENCES managed_rtn_course_private.binding_revisions(id),
 ADD COLUMN managed_enrollment_id uuid,ADD COLUMN managed_learning_epoch bigint;
ALTER TABLE rtn_private.attempts ADD CONSTRAINT rtn_managed_context_complete CHECK(
 (managed_binding_revision_id IS NULL AND managed_enrollment_id IS NULL AND managed_learning_epoch IS NULL)
 OR(managed_binding_revision_id IS NOT NULL AND managed_enrollment_id IS NOT NULL AND managed_learning_epoch IS NOT NULL AND managed_learning_epoch>=0));
DROP INDEX rtn_private.rtn_one_active_attempt;
CREATE UNIQUE INDEX rtn_one_active_attempt ON rtn_private.attempts(assignment_id) WHERE status='active' AND managed_binding_revision_id IS NULL;
CREATE UNIQUE INDEX rtn_one_active_managed_context ON rtn_private.attempts(assignment_id,managed_enrollment_id,managed_learning_epoch)
 WHERE status='active' AND managed_binding_revision_id IS NOT NULL;
ALTER TABLE managed_rtn_course_private.organization_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE managed_rtn_course_private.binding_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE managed_rtn_course_private.course_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE managed_rtn_course_private.assignment_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA managed_rtn_course_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA managed_rtn_course_private FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION managed_rtn_course_private.assert_scope(p_course uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg managed_rtn_course_private.course_configs;org uuid;BEGIN
 IF current_setting('transaction_isolation')IS DISTINCT FROM'read committed'THEN RAISE EXCEPTION 'managed_read_committed_required' USING ERRCODE='25000';END IF;
 SELECT * INTO cfg FROM managed_rtn_course_private.course_configs WHERE course_id=p_course;
 SELECT organization_id INTO org FROM public.courses WHERE id=p_course;
 IF cfg.course_id IS NULL THEN RAISE EXCEPTION 'managed_course_not_configured' USING ERRCODE='55000';END IF;
 IF org IS DISTINCT FROM cfg.organization_id OR org IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid
 OR NOT EXISTS(SELECT 1 FROM public.lessons WHERE id=cfg.test_lesson_id AND course_id=p_course AND type='test')
 THEN RAISE EXCEPTION 'managed_course_context_changed' USING ERRCODE='40001';END IF;RETURN org;END;$f$;
CREATE FUNCTION managed_rtn_course_private.lock_own_enrollment(p_course uuid) RETURNS public.enrollments LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE e public.enrollments;org uuid;BEGIN
 org:=managed_rtn_course_private.assert_scope(p_course);
 IF rtn_private.actor_allowed() IS NOT TRUE OR public.is_student_profile(auth.uid(),org) IS NOT TRUE THEN RAISE EXCEPTION 'managed_learner_required' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,42007));
 PERFORM pg_advisory_xact_lock(hashtextextended(org::text,42));
 SELECT * INTO e FROM public.enrollments WHERE user_id=auth.uid() AND course_id=p_course FOR SHARE;
 IF e.id IS NULL OR public.can_access_course_as_learner(p_course) IS NOT TRUE
 OR NOT EXISTS(SELECT 1 FROM public.courses WHERE id=p_course AND is_published)
 OR EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=e.user_id)
 OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=e.user_id AND organization_id=org AND archived_at IS NULL AND blocked_at IS NULL)
 THEN RAISE EXCEPTION 'managed_current_enrollment_required' USING ERRCODE='42501';END IF;RETURN e;END;$f$;
CREATE FUNCTION managed_rtn_course_private.own_context(p_course uuid,p_enrollment uuid,p_epoch bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT rtn_private.actor_allowed() IS TRUE AND public.can_access_course_as_learner(p_course) IS TRUE
 AND public.is_student_profile(auth.uid(),'cdd87239-1b04-47c9-8cd6-7ad57af4c54b') IS TRUE
 AND EXISTS(SELECT 1 FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id JOIN public.profiles p ON p.user_id=e.user_id AND p.organization_id=c.organization_id
 WHERE e.id=p_enrollment AND e.user_id=auth.uid() AND e.course_id=p_course AND e.learning_progress_epoch=p_epoch
 AND c.organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b' AND c.is_published AND p.archived_at IS NULL AND p.blocked_at IS NULL);
$f$;
CREATE FUNCTION managed_rtn_course_private.release_passport(p_release uuid,p_label text,p_course uuid,p_binding uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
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
   OR EXISTS(SELECT 1 FROM managed_rtn_course_private.organization_services x WHERE x.organization_id=cfg.organization_id AND x.minimum_official_edition_on IS NOT NULL AND proof.official_edition_on<x.minimum_official_edition_on)
  THEN RAISE EXCEPTION 'managed_primary_source_evidence_required' USING ERRCODE='22023';END IF;
 ELSE SELECT * INTO STRICT proof FROM managed_rtn_course_private.source_evidence WHERE id=old.source_evidence_id;END IF;
 RETURN jsonb_build_object('binding',jsonb_build_object('id',NULL,'bank_id',b.id,'release_id',r.id,'key_set_id',k.id,'bank_revision_id',br.id,'source_revision_id',sr.id,'source_sha256',sr.sha256,'is_current',false,'test_lesson_id',target_id,'mode','replace_new_test','source_evidence_id',proof.id),
 'bank',jsonb_build_object('id',b.id,'code',b.code,'title',k.display_title,'parent_bank_id',parent_id),
 'scope',jsonb_build_object('area_code',area,'kind',kind,'question_count',br.question_count,'source_question_count',parent_br.question_count,'label',p_label),
 'dates',jsonb_build_object('official_approved_on',sr.metadata->>'approved_on','official_edition_on',proof.official_edition_on,'official_date_kind',proof.official_date_kind,'source_received_at',sr.captured_at,'learning_effective_from',r.effective_from,'published_at',r.published_at),
 'source',jsonb_build_object('page_url',coalesce(sr.metadata->>'source_page_url',s.page_url),'document_url',sr.document_url,'primary_evidence_url',proof.primary_evidence_url,'verified_at',proof.reviewed_at,'last_checked_at',s.last_checked_at,'last_success_at',s.last_success_at,
 'check_status',coalesce((SELECT status FROM rtn_private.check_runs WHERE source_id=s.id AND status IN('queued','running')LIMIT 1),s.last_status,'not_checked'),'next_check_after',rtn_private.source_retry_after(s.id)));
END;$f$;
CREATE FUNCTION managed_rtn_course_private.passport(p_binding uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE b managed_rtn_course_private.binding_revisions;j jsonb;BEGIN
 SELECT * INTO STRICT b FROM managed_rtn_course_private.binding_revisions WHERE id=p_binding;j:=managed_rtn_course_private.release_passport(b.release_id,b.scope_label,b.course_id,b.id);
 IF (j#>>'{binding,key_set_id}')::uuid IS DISTINCT FROM b.key_set_id OR(j#>>'{binding,bank_revision_id}')::uuid IS DISTINCT FROM b.bank_revision_id
 OR(j#>>'{binding,source_revision_id}')::uuid IS DISTINCT FROM b.source_revision_id OR j#>>'{binding,source_sha256}' IS DISTINCT FROM b.source_sha256
 OR(j#>>'{scope,question_count}')::integer IS DISTINCT FROM b.question_count OR(j#>>'{scope,source_question_count}')::integer IS DISTINCT FROM b.source_question_count
 THEN RAISE EXCEPTION 'managed_binding_pin_mismatch' USING ERRCODE='40001';END IF;
 RETURN j||jsonb_build_object('binding',(j->'binding')||jsonb_build_object('id',b.id,'is_current',EXISTS(SELECT 1 FROM managed_rtn_course_private.course_heads WHERE course_id=b.course_id AND binding_revision_id=b.id)));
END;$f$;

CREATE FUNCTION managed_rtn_course_private.source_current(p_binding uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE b managed_rtn_course_private.binding_revisions;p managed_rtn_course_private.source_evidence;minimum date;BEGIN
 SELECT * INTO b FROM managed_rtn_course_private.binding_revisions WHERE id=p_binding;
 IF b.id IS NULL THEN RETURN false;END IF;
 SELECT * INTO p FROM managed_rtn_course_private.source_evidence WHERE parent_bank_id=b.parent_bank_id AND source_revision_id=b.source_revision_id ORDER BY entry_no DESC LIMIT 1;
 SELECT minimum_official_edition_on INTO minimum FROM managed_rtn_course_private.organization_services WHERE organization_id=b.organization_id;
 RETURN p.id IS NOT NULL AND p.verdict='accepted'AND p.source_sha256=b.source_sha256 AND(minimum IS NULL OR p.official_edition_on>=minimum)
  AND(p.official_date_kind<>'effective_from'OR p.official_edition_on<=(now()AT TIME ZONE'Europe/Moscow')::date);
END;$f$;
CREATE FUNCTION managed_rtn_course_private.is_replacement_test(p_lesson uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(SELECT 1 FROM managed_rtn_course_private.course_configs WHERE test_lesson_id=p_lesson AND replacement_required);$f$;

CREATE FUNCTION managed_rtn_course_private.assert_new_binding(p_course uuid) RETURNS managed_rtn_course_private.binding_revisions LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE b managed_rtn_course_private.binding_revisions;BEGIN
 PERFORM managed_rtn_course_private.assert_scope(p_course);
 SELECT r.* INTO b FROM managed_rtn_course_private.course_heads h JOIN managed_rtn_course_private.binding_revisions r ON r.id=h.binding_revision_id WHERE h.course_id=p_course;
 IF b.id IS NULL THEN RAISE EXCEPTION 'managed_binding_required' USING ERRCODE='22023';END IF;
 IF NOT coalesce((SELECT enabled FROM managed_rtn_course_private.organization_services WHERE organization_id=b.organization_id),false) THEN RAISE EXCEPTION 'managed_service_disabled' USING ERRCODE='55000';END IF;
 PERFORM managed_rtn_course_private.passport(b.id);
 IF NOT EXISTS(SELECT 1 FROM public.courses WHERE id=p_course AND is_published)THEN RAISE EXCEPTION 'managed_course_not_published' USING ERRCODE='55000';END IF;
 IF managed_rtn_course_private.source_current(b.id)IS NOT TRUE THEN RAISE EXCEPTION 'managed_primary_source_review_required' USING ERRCODE='55000';END IF;
 IF NOT EXISTS(SELECT 1 FROM rtn_private.releases WHERE id=b.release_id AND effective_from<=(clock_timestamp()AT TIME ZONE'Europe/Moscow')::date) THEN RAISE EXCEPTION 'managed_release_not_effective' USING ERRCODE='22023';END IF;
 PERFORM rtn_private.assert_entitled(b.organization_id,b.bank_id);PERFORM rtn_private.assert_normative_current(b.key_set_id,clock_timestamp());RETURN b;END;$f$;

CREATE FUNCTION managed_rtn_course_private.guard_link() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE a rtn_private.assignments;BEGIN
 IF TG_OP='DELETE' THEN IF rtn_private.erasure_allowed(OLD.student_user_id)IS TRUE THEN RETURN OLD;END IF;RAISE EXCEPTION 'managed_link_history_immutable' USING ERRCODE='42501';END IF;
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'managed_link_identity_immutable' USING ERRCODE='42501';END IF;
 SELECT * INTO a FROM rtn_private.assignments WHERE id=NEW.assignment_id;
 IF a.id IS NULL OR a.organization_id IS DISTINCT FROM NEW.organization_id OR a.student_user_id IS DISTINCT FROM NEW.student_user_id THEN RAISE EXCEPTION 'managed_link_context' USING ERRCODE='42501';END IF;
 PERFORM managed_rtn_course_private.assert_scope(NEW.course_id);RETURN NEW;END;$f$;
CREATE TRIGGER managed_link_identity BEFORE INSERT OR UPDATE OR DELETE ON managed_rtn_course_private.assignment_links FOR EACH ROW EXECUTE FUNCTION managed_rtn_course_private.guard_link();
CREATE TRIGGER managed_binding_immutable BEFORE UPDATE OR DELETE ON managed_rtn_course_private.binding_revisions FOR EACH ROW EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER managed_binding_no_truncate BEFORE TRUNCATE ON managed_rtn_course_private.binding_revisions FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE TRIGGER managed_links_no_truncate BEFORE TRUNCATE ON managed_rtn_course_private.assignment_links FOR EACH STATEMENT EXECUTE FUNCTION rtn_private.reject_mutation();
CREATE FUNCTION managed_rtn_course_private.guard_attempt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE l managed_rtn_course_private.assignment_links;b managed_rtn_course_private.binding_revisions;e public.enrollments;a rtn_private.assignments;k rtn_private.key_sets;BEGIN
 IF current_setting('transaction_isolation')IS DISTINCT FROM'read committed'AND EXISTS(SELECT 1 FROM rtn_private.assignments ax JOIN rtn_private.banks bx ON bx.id=ax.bank_id WHERE ax.id=NEW.assignment_id AND ax.organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'AND bx.domain='industrial-safety')THEN RAISE EXCEPTION 'managed_read_committed_required' USING ERRCODE='25000';END IF;
 SELECT * INTO l FROM managed_rtn_course_private.assignment_links WHERE assignment_id=NEW.assignment_id;
 IF TG_OP='UPDATE' AND ROW(NEW.managed_binding_revision_id,NEW.managed_enrollment_id,NEW.managed_learning_epoch) IS DISTINCT FROM ROW(OLD.managed_binding_revision_id,OLD.managed_enrollment_id,OLD.managed_learning_epoch)
 THEN RAISE EXCEPTION 'managed_attempt_context_immutable' USING ERRCODE='42501';END IF;
 IF l.assignment_id IS NULL THEN IF NEW.managed_binding_revision_id IS NOT NULL THEN RAISE EXCEPTION 'managed_assignment_link_required' USING ERRCODE='42501';END IF;RETURN NEW;END IF;
 -- A pre-existing unlinked attempt remains immutable legacy history after an explicit link; linking such assignment is refused by the staff RPC.
 IF TG_OP='UPDATE' AND OLD.managed_binding_revision_id IS NULL THEN RETURN NEW;END IF;
 a:=rtn_private.assert_learner_assignment(NEW.assignment_id);e:=managed_rtn_course_private.lock_own_enrollment(l.course_id);
 IF NEW.managed_enrollment_id IS DISTINCT FROM e.id OR NEW.managed_learning_epoch IS DISTINCT FROM e.learning_progress_epoch OR NEW.student_user_id IS DISTINCT FROM e.user_id
 THEN RAISE EXCEPTION 'managed_learning_context_changed' USING ERRCODE='40001';END IF;
 SELECT * INTO b FROM managed_rtn_course_private.binding_revisions WHERE id=NEW.managed_binding_revision_id AND course_id=l.course_id;
 IF b.id IS NULL OR b.bank_id IS DISTINCT FROM a.bank_id OR b.release_id IS DISTINCT FROM NEW.release_id OR b.organization_id IS DISTINCT FROM NEW.organization_id THEN RAISE EXCEPTION 'managed_attempt_binding_mismatch' USING ERRCODE='42501';END IF;
 IF TG_OP='INSERT' THEN
  IF (managed_rtn_course_private.assert_new_binding(l.course_id)).id IS DISTINCT FROM b.id THEN RAISE EXCEPTION 'managed_binding_changed' USING ERRCODE='40001';END IF;
  SELECT * INTO STRICT k FROM rtn_private.key_sets WHERE id=b.key_set_id;
  IF NEW.status IS DISTINCT FROM 'active' OR NEW.started_at<coalesce(e.learning_progress_reset_at,e.started_at) OR NEW.started_at>clock_timestamp()
   OR NEW.key_snapshot IS DISTINCT FROM k.questions OR NEW.question_snapshot IS DISTINCT FROM rtn_private.public_questions(k.questions)
   OR NEW.total IS DISTINCT FROM jsonb_array_length(k.questions) OR NEW.title_snapshot IS DISTINCT FROM k.display_title
   OR NEW.code_snapshot IS DISTINCT FROM(SELECT code FROM rtn_private.banks WHERE id=b.bank_id)
   OR NEW.answers IS NOT NULL OR NEW.correct IS NOT NULL OR NEW.score IS NOT NULL OR NEW.passed IS NOT NULL OR NEW.submitted_at IS NOT NULL
  THEN RAISE EXCEPTION 'managed_initial_snapshot_required' USING ERRCODE='23514';END IF;
 END IF;RETURN NEW;END;$f$;
CREATE TRIGGER a_managed_course_attempt_context BEFORE INSERT OR UPDATE ON rtn_private.attempts FOR EACH ROW EXECUTE FUNCTION managed_rtn_course_private.guard_attempt();
CREATE FUNCTION managed_rtn_course_private.guard_draft() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE t rtn_private.attempts;l managed_rtn_course_private.assignment_links;e public.enrollments;BEGIN
 IF TG_OP='UPDATE'AND NEW.attempt_id IS DISTINCT FROM OLD.attempt_id THEN RAISE EXCEPTION 'rtn_draft_identity_immutable' USING ERRCODE='42501';END IF;
 SELECT * INTO t FROM rtn_private.attempts WHERE id=NEW.attempt_id;
 IF current_setting('transaction_isolation')IS DISTINCT FROM'read committed'AND EXISTS(SELECT 1 FROM rtn_private.assignments a JOIN rtn_private.banks b ON b.id=a.bank_id WHERE a.id=t.assignment_id AND a.organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'AND b.domain='industrial-safety')THEN RAISE EXCEPTION 'managed_read_committed_required' USING ERRCODE='25000';END IF;
 IF t.managed_binding_revision_id IS NULL THEN RETURN NEW;END IF;
 PERFORM rtn_private.assert_learner_assignment(t.assignment_id);SELECT * INTO STRICT l FROM managed_rtn_course_private.assignment_links WHERE assignment_id=t.assignment_id;
 e:=managed_rtn_course_private.lock_own_enrollment(l.course_id);
 IF t.status IS DISTINCT FROM 'active' OR t.managed_enrollment_id IS DISTINCT FROM e.id OR t.managed_learning_epoch IS DISTINCT FROM e.learning_progress_epoch THEN RAISE EXCEPTION 'managed_learning_context_changed' USING ERRCODE='40001';END IF;RETURN NEW;END;$f$;
CREATE TRIGGER managed_course_draft_context BEFORE INSERT OR UPDATE ON rtn_private.attempt_drafts FOR EACH ROW EXECUTE FUNCTION managed_rtn_course_private.guard_draft();
CREATE FUNCTION managed_rtn_course_private.attempt_context(p_attempt uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE t rtn_private.attempts;b managed_rtn_course_private.binding_revisions;e public.enrollments;current_context boolean;BEGIN
 SELECT * INTO STRICT t FROM rtn_private.attempts WHERE id=p_attempt;
 IF t.managed_binding_revision_id IS NULL THEN RETURN '{}'::jsonb;END IF;
 SELECT * INTO STRICT b FROM managed_rtn_course_private.binding_revisions WHERE id=t.managed_binding_revision_id;
 SELECT * INTO e FROM public.enrollments WHERE user_id=t.student_user_id AND course_id=b.course_id;
 current_context:=e.id IS NOT DISTINCT FROM t.managed_enrollment_id AND e.learning_progress_epoch IS NOT DISTINCT FROM t.managed_learning_epoch;
 RETURN jsonb_build_object('managed_context',jsonb_build_object('course_id',b.course_id,'binding_revision_id',b.id,'enrollment_id',t.managed_enrollment_id,'learning_epoch',t.managed_learning_epoch::text,
 'current_enrollment_id',e.id,'current_learning_epoch',e.learning_progress_epoch::text,'is_current_learning_context',current_context,
 'current_writable',t.status='active' AND managed_rtn_course_private.own_context(b.course_id,t.managed_enrollment_id,t.managed_learning_epoch),
 'scope',managed_rtn_course_private.passport(b.id)->'scope'));
END;$f$;
CREATE FUNCTION managed_rtn_course_private.attempt_summary(p_attempt uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE t rtn_private.attempts;c jsonb;BEGIN SELECT * INTO STRICT t FROM rtn_private.attempts WHERE id=p_attempt;c:=managed_rtn_course_private.attempt_context(t.id)->'managed_context';
 RETURN jsonb_build_object('attempt_id',t.id,'assignment_id',t.assignment_id,'release_id',t.release_id,'binding_revision_id',t.managed_binding_revision_id,'enrollment_id',t.managed_enrollment_id,'learning_epoch',t.managed_learning_epoch::text,
 'status',t.status,'correct',t.correct,'total',t.total,'score',t.score,'passed',t.passed,'started_at',t.started_at,'submitted_at',t.submitted_at,
 'current_writable',c->'current_writable','is_current_learning_context',c->'is_current_learning_context');END;$f$;

CREATE FUNCTION managed_rtn_course_private.assignment_detail(p_assignment uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE a rtn_private.assignments;l managed_rtn_course_private.assignment_links;b managed_rtn_course_private.binding_revisions;e public.enrollments;r rtn_private.releases;k rtn_private.key_sets;j jsonb;admitted boolean;latest rtn_private.attempts;BEGIN
 a:=rtn_private.assert_learner_assignment(p_assignment);SELECT * INTO STRICT l FROM managed_rtn_course_private.assignment_links WHERE assignment_id=a.id;
 IF public.can_access_course_as_learner(l.course_id)IS NOT TRUE THEN RAISE EXCEPTION 'managed_current_enrollment_required' USING ERRCODE='42501';END IF;
 SELECT * INTO e FROM public.enrollments WHERE user_id=auth.uid()AND course_id=l.course_id;
 SELECT x.* INTO b FROM rtn_private.attempts t JOIN managed_rtn_course_private.binding_revisions x ON x.id=t.managed_binding_revision_id
  WHERE t.assignment_id=a.id AND t.status='active'AND t.managed_enrollment_id=e.id AND t.managed_learning_epoch=e.learning_progress_epoch ORDER BY t.started_at DESC,t.id DESC LIMIT 1;
 IF b.id IS NULL THEN SELECT x.* INTO b FROM managed_rtn_course_private.course_heads h JOIN managed_rtn_course_private.binding_revisions x ON x.id=h.binding_revision_id WHERE h.course_id=l.course_id AND x.bank_id=a.bank_id;END IF;
 IF b.id IS NULL THEN SELECT x.* INTO b FROM rtn_private.attempts t JOIN managed_rtn_course_private.binding_revisions x ON x.id=t.managed_binding_revision_id WHERE t.assignment_id=a.id ORDER BY t.started_at DESC,t.id DESC LIMIT 1;END IF;
 IF b.id IS NULL THEN RAISE EXCEPTION 'managed_binding_required' USING ERRCODE='22023';END IF;
 j:=managed_rtn_course_private.passport(b.id);SELECT * INTO STRICT r FROM rtn_private.releases WHERE id=b.release_id;SELECT * INTO STRICT k FROM rtn_private.key_sets WHERE id=b.key_set_id;
 admitted:=managed_rtn_course_private.own_context(l.course_id,e.id,e.learning_progress_epoch)AND(
 EXISTS(SELECT 1 FROM rtn_private.attempts t WHERE t.assignment_id=a.id AND t.status='active'AND t.managed_enrollment_id=e.id AND t.managed_learning_epoch=e.learning_progress_epoch)
 OR(coalesce((SELECT enabled FROM managed_rtn_course_private.organization_services WHERE organization_id=a.organization_id),false)
 AND EXISTS(SELECT 1 FROM managed_rtn_course_private.course_heads WHERE course_id=l.course_id AND binding_revision_id=b.id)
 AND managed_rtn_course_private.source_current(b.id)IS TRUE AND r.effective_from<=(now()AT TIME ZONE'Europe/Moscow')::date AND rtn_private.normative_current(k.id,clock_timestamp())IS TRUE));
 SELECT * INTO latest FROM rtn_private.attempts WHERE assignment_id=a.id AND managed_enrollment_id=e.id AND managed_learning_epoch=e.learning_progress_epoch ORDER BY started_at DESC,id DESC LIMIT 1;
 RETURN jsonb_build_object('assignment',jsonb_build_object('id',a.id,'assignment_id',a.id,'organization_id',a.organization_id,'bank_id',a.bank_id,'code',j#>>'{bank,code}','title',k.display_title,'status',a.status,'assigned_at',a.assigned_at,'access_allowed',true,'last_attempt_id',latest.id,'last_score',latest.score,'last_passed',latest.passed,'can_start',coalesce(admitted,false),
 'normative_status',CASE WHEN rtn_private.normative_current(k.id,clock_timestamp())IS TRUE AND managed_rtn_course_private.source_current(b.id)IS TRUE THEN'current'ELSE'review_required'END,'normative_cutoff_at',CASE WHEN k.editorial_review_before IS NOT NULL THEN k.normative_cutoff_at END)||rtn_private.review_policy_summary(k.id,clock_timestamp()),
 'release',jsonb_build_object('id',r.id,'effective_from',r.effective_from,'question_count',b.question_count),'source',jsonb_build_object('page_url',j#>>'{source,page_url}','document_url',j#>>'{source,document_url}','approved_on',j#>>'{dates,official_approved_on}'),
 'materials',k.materials,'managed_course',j||jsonb_build_object('course_id',l.course_id,'unit_id',l.course_id,'test_lesson_id',b.test_lesson_id,'mode',b.mode,'integration_ready',true));END;$f$;
CREATE FUNCTION managed_rtn_course_private.start_attempt(p_assignment uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE a rtn_private.assignments;l managed_rtn_course_private.assignment_links;e public.enrollments;b managed_rtn_course_private.binding_revisions;k rtn_private.key_sets;t rtn_private.attempts;BEGIN
 a:=rtn_private.assert_learner_assignment(p_assignment);
 PERFORM pg_advisory_xact_lock(hashtextextended(a.student_user_id::text,42007));PERFORM pg_advisory_xact_lock(hashtextextended(a.organization_id::text,42));a:=rtn_private.assert_learner_assignment(p_assignment);
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn:assignment:'||a.id::text,20261114));
 SELECT * INTO STRICT l FROM managed_rtn_course_private.assignment_links WHERE assignment_id=a.id;e:=managed_rtn_course_private.lock_own_enrollment(l.course_id);
 SELECT * INTO t FROM rtn_private.attempts WHERE assignment_id=a.id AND status='active'AND managed_enrollment_id=e.id AND managed_learning_epoch=e.learning_progress_epoch;
 IF t.id IS NULL THEN
  b:=managed_rtn_course_private.assert_new_binding(l.course_id);
  IF b.bank_id IS DISTINCT FROM a.bank_id THEN RAISE EXCEPTION 'managed_binding_assignment_changed' USING ERRCODE='40001';END IF;
  SELECT * INTO STRICT k FROM rtn_private.key_sets WHERE id=b.key_set_id;
  INSERT INTO rtn_private.attempts(organization_id,assignment_id,student_user_id,release_id,title_snapshot,code_snapshot,question_snapshot,key_snapshot,total,started_at,managed_binding_revision_id,managed_enrollment_id,managed_learning_epoch)
  VALUES(a.organization_id,a.id,a.student_user_id,b.release_id,k.display_title,(SELECT code FROM rtn_private.banks WHERE id=a.bank_id),rtn_private.public_questions(k.questions),k.questions,jsonb_array_length(k.questions),clock_timestamp(),b.id,e.id,e.learning_progress_epoch)RETURNING*INTO t;
  UPDATE rtn_private.assignments SET status='in_progress'WHERE id=a.id;
 END IF;
 PERFORM rtn_private.record_activity(a.id,t.id,t.release_id,'attempt_start');
 RETURN jsonb_build_object('attempt_id',t.id,'assignment_id',t.assignment_id,'release_id',t.release_id,'title',t.title_snapshot,'code',t.code_snapshot,'status',t.status,'questions',t.question_snapshot,'started_at',t.started_at,
 'materials',(SELECT k2.materials FROM rtn_private.releases r2 JOIN rtn_private.key_sets k2 ON k2.id=r2.key_set_id WHERE r2.id=t.release_id))||managed_rtn_course_private.attempt_context(t.id);
END;$f$;
CREATE FUNCTION managed_rtn_course_private.assert_material(p_assignment uuid,p_release uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE a rtn_private.assignments;l managed_rtn_course_private.assignment_links;e public.enrollments;b managed_rtn_course_private.binding_revisions;BEGIN
 a:=rtn_private.assert_learner_assignment(p_assignment);SELECT*INTO STRICT l FROM managed_rtn_course_private.assignment_links WHERE assignment_id=a.id;e:=managed_rtn_course_private.lock_own_enrollment(l.course_id);
 IF EXISTS(SELECT 1 FROM rtn_private.attempts t WHERE t.assignment_id=a.id AND t.release_id=p_release AND t.status='active'AND t.managed_enrollment_id=e.id AND t.managed_learning_epoch=e.learning_progress_epoch)THEN RETURN;END IF;
 b:=managed_rtn_course_private.assert_new_binding(l.course_id);
 IF b.bank_id IS DISTINCT FROM a.bank_id OR b.release_id IS DISTINCT FROM p_release THEN RAISE EXCEPTION 'managed_material_context_changed' USING ERRCODE='40001';END IF;
END;$f$;

CREATE FUNCTION public.get_managed_rtn_course_unit(p_course_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE org uuid;e public.enrollments;b managed_rtn_course_private.binding_revisions;cfg managed_rtn_course_private.course_configs;j jsonb;assignment jsonb;aid uuid;active_id uuid;history jsonb;enabled boolean;access_ok boolean;can_start boolean;published boolean;state text;BEGIN
 IF current_setting('transaction_isolation')IS DISTINCT FROM'read committed'THEN RAISE EXCEPTION 'managed_read_committed_required' USING ERRCODE='25000';END IF;
 SELECT organization_id,is_published INTO org,published FROM public.courses WHERE id=p_course_id;
 IF org IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid OR rtn_private.actor_allowed()IS NOT TRUE OR public.is_student_profile(auth.uid(),org)IS NOT TRUE OR public.can_access_course_as_learner(p_course_id)IS NOT TRUE THEN RAISE EXCEPTION 'managed_current_enrollment_required' USING ERRCODE='42501';END IF;
 SELECT * INTO e FROM public.enrollments WHERE course_id=p_course_id AND user_id=auth.uid();
 IF e.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=e.user_id AND organization_id=org AND archived_at IS NULL AND blocked_at IS NULL)THEN RAISE EXCEPTION 'managed_current_enrollment_required' USING ERRCODE='42501';END IF;
 SELECT * INTO cfg FROM managed_rtn_course_private.course_configs WHERE course_id=p_course_id;
 enabled:=coalesce((SELECT s.enabled FROM managed_rtn_course_private.organization_services s WHERE s.organization_id=org),false);
 j:=jsonb_build_object('organization_id',org,'course_id',p_course_id,'enrollment',jsonb_build_object('id',e.id,'learning_epoch',e.learning_progress_epoch::text,'access_allowed',true),'service_enabled',enabled,'configured',cfg.course_id IS NOT NULL,'replacement_required',coalesce(cfg.replacement_required,false),'test_lesson_id',cfg.test_lesson_id,'course_published',published,'unit',NULL);
 IF cfg.course_id IS NULL THEN RETURN j;END IF;
 PERFORM managed_rtn_course_private.assert_scope(p_course_id);
 SELECT t.id,t.assignment_id INTO active_id,aid FROM rtn_private.attempts t JOIN managed_rtn_course_private.binding_revisions x ON x.id=t.managed_binding_revision_id JOIN managed_rtn_course_private.assignment_links l ON l.assignment_id=t.assignment_id
 WHERE l.course_id=p_course_id AND l.student_user_id=auth.uid()AND t.status='active'AND t.managed_enrollment_id=e.id AND t.managed_learning_epoch=e.learning_progress_epoch ORDER BY t.started_at DESC,t.id DESC LIMIT 1;
 IF active_id IS NOT NULL THEN SELECT r.* INTO b FROM managed_rtn_course_private.binding_revisions r JOIN rtn_private.attempts t ON t.managed_binding_revision_id=r.id WHERE t.id=active_id;END IF;
 IF b.id IS NULL THEN SELECT r.* INTO b FROM managed_rtn_course_private.course_heads h JOIN managed_rtn_course_private.binding_revisions r ON r.id=h.binding_revision_id WHERE h.course_id=p_course_id;END IF;
 IF b.id IS NULL THEN SELECT r.* INTO b FROM managed_rtn_course_private.assignment_links l JOIN rtn_private.attempts t ON t.assignment_id=l.assignment_id JOIN managed_rtn_course_private.binding_revisions r ON r.id=t.managed_binding_revision_id WHERE l.course_id=p_course_id AND l.student_user_id=auth.uid()ORDER BY t.started_at DESC,t.id DESC LIMIT 1;END IF;
 IF b.id IS NULL THEN RETURN j;END IF;
 access_ok:=rtn_private.entitled(org,b.bank_id)IS TRUE;
 IF access_ok THEN
  IF aid IS NULL THEN SELECT a.id INTO aid FROM managed_rtn_course_private.assignment_links l JOIN rtn_private.assignments a ON a.id=l.assignment_id WHERE l.course_id=p_course_id AND l.student_user_id=auth.uid()AND a.bank_id=b.bank_id;END IF;
  IF aid IS NOT NULL THEN assignment:=managed_rtn_course_private.assignment_detail(aid)->'assignment';END IF;
  SELECT coalesce(jsonb_agg(managed_rtn_course_private.attempt_summary(t.id)ORDER BY t.started_at DESC,t.id DESC),'[]')INTO history FROM managed_rtn_course_private.assignment_links l JOIN rtn_private.attempts t ON t.assignment_id=l.assignment_id WHERE l.course_id=p_course_id AND l.student_user_id=auth.uid()AND t.managed_binding_revision_id IS NOT NULL;
 ELSE history:='[]';END IF;
 can_start:=access_ok AND published AND aid IS NOT NULL AND coalesce((assignment->>'can_start')::boolean,false);
 state:=CASE WHEN NOT published THEN'course_unpublished'WHEN NOT access_ok THEN'entitlement_denied'WHEN active_id IS NOT NULL THEN'ready'WHEN NOT EXISTS(SELECT 1 FROM managed_rtn_course_private.course_heads WHERE course_id=p_course_id AND binding_revision_id=b.id)THEN'history_only'WHEN NOT enabled THEN'service_disabled'WHEN managed_rtn_course_private.source_current(b.id)IS NOT TRUE OR rtn_private.normative_current(b.key_set_id,clock_timestamp())IS NOT TRUE THEN'review_required'WHEN aid IS NULL THEN'awaiting_assignment'ELSE'ready'END;
 RETURN j||jsonb_build_object('unit',managed_rtn_course_private.passport(b.id)||jsonb_build_object('id',p_course_id,'state',state,'can_start',coalesce(can_start,false),'has_replacement',true,'test_lesson_id',cfg.test_lesson_id,'mode','replace_new_test','assignment',assignment,'active_attempt',CASE WHEN active_id IS NOT NULL THEN managed_rtn_course_private.attempt_summary(active_id)END,'history',history));END;$f$;
CREATE FUNCTION managed_rtn_course_private.enrollment_eligible(p_enrollment uuid,p_course uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(SELECT 1 FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id JOIN public.profiles p ON p.user_id=e.user_id AND p.organization_id=c.organization_id
 WHERE e.id=p_enrollment AND e.course_id=p_course AND c.organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'AND c.is_published AND e.status IN('active','completed')
 AND(e.expires_at IS NULL OR e.expires_at>now()OR e.status='completed')AND NOT public.uc_enrollment_is_withdrawn(e.id)
 AND p.archived_at IS NULL AND p.blocked_at IS NULL AND public.is_student_profile(e.user_id,c.organization_id)IS TRUE
 AND NOT EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=e.user_id));$f$;
CREATE FUNCTION public.get_managed_rtn_course_management(p_course_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE org uuid;cfg managed_rtn_course_private.course_configs;b managed_rtn_course_private.binding_revisions;enabled boolean;can_assign boolean;items jsonb;history jsonb;published boolean;BEGIN
 IF current_setting('transaction_isolation')IS DISTINCT FROM'read committed'THEN RAISE EXCEPTION 'managed_read_committed_required' USING ERRCODE='25000';END IF;
 SELECT organization_id,is_published INTO org,published FROM public.courses WHERE id=p_course_id;
 IF org IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid THEN RAISE EXCEPTION 'managed_course_not_supported' USING ERRCODE='42501';END IF;
 PERFORM rtn_private.assert_staff(org,'courses.read');PERFORM rtn_private.assert_staff(org,'students.read');
 SELECT * INTO cfg FROM managed_rtn_course_private.course_configs WHERE course_id=p_course_id;
 enabled:=coalesce((SELECT s.enabled FROM managed_rtn_course_private.organization_services s WHERE s.organization_id=org),false);
 SELECT r.* INTO b FROM managed_rtn_course_private.course_heads h JOIN managed_rtn_course_private.binding_revisions r ON r.id=h.binding_revision_id WHERE h.course_id=p_course_id;
 can_assign:=cfg.course_id IS NOT NULL AND published AND public.can_access_course(p_course_id,'courses.write')IS TRUE AND public.can_access_course(p_course_id,'students.write')IS TRUE AND enabled AND b.id IS NOT NULL AND managed_rtn_course_private.source_current(b.id)IS TRUE AND rtn_private.entitled(org,b.bank_id)IS TRUE AND rtn_private.normative_current(b.key_set_id,clock_timestamp())IS TRUE;
 SELECT coalesce(jsonb_agg(jsonb_build_object('enrollment_id',e.id,'assignment_id',a.id,'learning_epoch',e.learning_progress_epoch::text,'can_prepare',coalesce(can_assign,false)AND managed_rtn_course_private.enrollment_eligible(e.id,p_course_id),'reason',CASE WHEN NOT coalesce(can_assign,false)THEN'managed_assignment_not_available'WHEN NOT managed_rtn_course_private.enrollment_eligible(e.id,p_course_id)THEN'enrollment_not_available'END)ORDER BY e.id),'[]')INTO items
 FROM public.enrollments e LEFT JOIN rtn_private.assignments a ON a.student_user_id=e.user_id AND a.bank_id=b.bank_id AND a.organization_id=org AND EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links l WHERE l.assignment_id=a.id AND l.course_id=p_course_id)WHERE e.course_id=p_course_id;
 SELECT coalesce(jsonb_agg(managed_rtn_course_private.attempt_summary(t.id)ORDER BY t.started_at DESC,t.id DESC),'[]')INTO history FROM managed_rtn_course_private.assignment_links l JOIN rtn_private.attempts t ON t.assignment_id=l.assignment_id WHERE l.course_id=p_course_id AND t.managed_binding_revision_id IS NOT NULL;
 RETURN jsonb_build_object('organization_id',org,'course_id',p_course_id,'configured',cfg.course_id IS NOT NULL,'replacement_required',coalesce(cfg.replacement_required,false),'course_published',published,'can_assign',coalesce(can_assign,false),'can_configure',rtn_private.actor_allowed()IS TRUE AND public.has_role(auth.uid(),'admin'::public.app_role)IS TRUE,'service_enabled',enabled,'has_replacement',cfg.course_id IS NOT NULL,'test_lesson_id',cfg.test_lesson_id,'binding',CASE WHEN b.id IS NOT NULL THEN managed_rtn_course_private.passport(b.id)END,'enrollments',items,'attempts',history);END;$f$;
CREATE FUNCTION public.assign_managed_rtn_course(p_course_id uuid,p_enrollment_ids uuid[],p_expected_binding_revision_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE org uuid;b managed_rtn_course_private.binding_revisions;eid uuid;who uuid;e public.enrollments;sid uuid;aid uuid;old_aid uuid;items jsonb:='[]';was_replay boolean;all_replayed boolean:=true;BEGIN
 org:=managed_rtn_course_private.assert_scope(p_course_id);PERFORM rtn_private.assert_staff(org,'courses.write');PERFORM rtn_private.assert_staff(org,'students.write');
 IF p_enrollment_ids IS NULL OR cardinality(p_enrollment_ids)NOT BETWEEN 1 AND 500 OR array_position(p_enrollment_ids,NULL)IS NOT NULL THEN RAISE EXCEPTION 'managed_enrollment_ids_required' USING ERRCODE='22023';END IF;
 FOR who IN SELECT DISTINCT u FROM(SELECT auth.uid()u UNION ALL SELECT user_id FROM public.enrollments WHERE id=ANY(p_enrollment_ids))q ORDER BY u LOOP PERFORM pg_advisory_xact_lock(hashtextextended(who::text,42007));END LOOP;
 PERFORM rtn_private.lock_actor();PERFORM pg_advisory_xact_lock(hashtextextended(org::text,42));PERFORM rtn_private.assert_staff(org,'courses.write');PERFORM rtn_private.assert_staff(org,'students.write');
 b:=managed_rtn_course_private.assert_new_binding(p_course_id);
 IF p_expected_binding_revision_id IS DISTINCT FROM b.id THEN RAISE EXCEPTION 'managed_binding_changed' USING ERRCODE='40001';END IF;
 FOR eid IN SELECT DISTINCT x FROM unnest(p_enrollment_ids)x ORDER BY x LOOP
  SELECT*INTO e FROM public.enrollments WHERE id=eid AND course_id=p_course_id FOR SHARE;
  IF e.id IS NULL OR managed_rtn_course_private.enrollment_eligible(e.id,p_course_id)IS NOT TRUE THEN RAISE EXCEPTION 'managed_enrollment_not_available' USING ERRCODE='42501';END IF;
  SELECT id INTO STRICT sid FROM public.profiles WHERE user_id=e.user_id AND organization_id=org AND archived_at IS NULL AND blocked_at IS NULL;
  SELECT id INTO old_aid FROM rtn_private.assignments WHERE organization_id=org AND bank_id=b.bank_id AND student_id=sid;
  IF old_aid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links WHERE assignment_id=old_aid AND course_id=p_course_id AND student_user_id=e.user_id)THEN RAISE EXCEPTION 'managed_existing_unlinked_assignment_collision' USING ERRCODE='40001';END IF;
  PERFORM public.assign_rtn_training(org,b.bank_id,ARRAY[sid],NULL::uuid);
  SELECT id INTO STRICT aid FROM rtn_private.assignments WHERE organization_id=org AND bank_id=b.bank_id AND student_id=sid;
  INSERT INTO managed_rtn_course_private.assignment_links(assignment_id,organization_id,course_id,student_user_id)VALUES(aid,org,p_course_id,e.user_id)ON CONFLICT(assignment_id)DO NOTHING;
  IF NOT EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links WHERE assignment_id=aid AND course_id=p_course_id AND student_user_id=e.user_id)THEN RAISE EXCEPTION 'managed_assignment_link_collision' USING ERRCODE='40001';END IF;
  was_replay:=old_aid IS NOT NULL;all_replayed:=all_replayed AND was_replay;items:=items||jsonb_build_array(jsonb_build_object('enrollment_id',e.id,'assignment_id',aid,'replayed',was_replay));
 END LOOP;RETURN jsonb_build_object('binding_revision_id',b.id,'assignments',items,'replayed',all_replayed);END;$f$;

CREATE FUNCTION public.admin_set_managed_rtn_service(p_organization_id uuid,p_enabled boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN PERFORM rtn_private.assert_admin();PERFORM rtn_private.lock_actor();PERFORM pg_advisory_xact_lock(hashtextextended(p_organization_id::text,42));PERFORM rtn_private.assert_admin();
 IF p_organization_id IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid OR p_enabled IS NULL OR NOT EXISTS(SELECT 1 FROM public.organizations WHERE id=p_organization_id)THEN RAISE EXCEPTION 'managed_organization_not_supported' USING ERRCODE='42501';END IF;
 INSERT INTO managed_rtn_course_private.organization_services(organization_id,enabled)VALUES(p_organization_id,p_enabled)ON CONFLICT(organization_id)DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=clock_timestamp();
 RETURN jsonb_build_object('organization_id',p_organization_id,'enabled',p_enabled);END;$f$;
CREATE FUNCTION public.admin_set_managed_rtn_course_binding(p_course_id uuid,p_release_id uuid,p_scope_label text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE org uuid;cfg managed_rtn_course_private.course_configs;j jsonb;bid uuid;BEGIN
 PERFORM rtn_private.assert_admin();org:=managed_rtn_course_private.assert_scope(p_course_id);PERFORM rtn_private.lock_actor();PERFORM pg_advisory_xact_lock(hashtextextended(org::text,42));PERFORM rtn_private.assert_admin();SELECT * INTO STRICT cfg FROM managed_rtn_course_private.course_configs WHERE course_id=p_course_id;
 IF p_release_id IS NULL THEN DELETE FROM managed_rtn_course_private.course_heads WHERE course_id=p_course_id;RETURN jsonb_build_object('organization_id',org,'course_id',p_course_id,'binding',NULL);END IF;
 IF p_scope_label IS NULL OR length(btrim(p_scope_label))NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'managed_explicit_scope_required' USING ERRCODE='22023';END IF;
 j:=managed_rtn_course_private.release_passport(p_release_id,btrim(p_scope_label),p_course_id);
 IF(j#>>'{dates,learning_effective_from}')::date>(clock_timestamp()AT TIME ZONE'Europe/Moscow')::date THEN RAISE EXCEPTION 'managed_release_not_effective' USING ERRCODE='22023';END IF;
 PERFORM rtn_private.assert_normative_current((j#>>'{binding,key_set_id}')::uuid,clock_timestamp());
 INSERT INTO managed_rtn_course_private.binding_revisions(organization_id,course_id,test_lesson_id,bank_id,release_id,key_set_id,bank_revision_id,source_revision_id,source_sha256,question_count,source_question_count,scope_label,parent_bank_id,area_code,coverage_kind,source_evidence_id)
 VALUES(org,p_course_id,cfg.test_lesson_id,(j#>>'{binding,bank_id}')::uuid,p_release_id,(j#>>'{binding,key_set_id}')::uuid,(j#>>'{binding,bank_revision_id}')::uuid,(j#>>'{binding,source_revision_id}')::uuid,j#>>'{binding,source_sha256}',(j#>>'{scope,question_count}')::integer,(j#>>'{scope,source_question_count}')::integer,btrim(p_scope_label),cfg.parent_bank_id,cfg.area_code,j#>>'{scope,kind}',(j#>>'{binding,source_evidence_id}')::uuid)
 ON CONFLICT(course_id,release_id,scope_label)DO NOTHING RETURNING id INTO bid;
 IF bid IS NULL THEN SELECT id INTO STRICT bid FROM managed_rtn_course_private.binding_revisions WHERE course_id=p_course_id AND release_id=p_release_id AND scope_label=btrim(p_scope_label);END IF;
 INSERT INTO managed_rtn_course_private.course_heads(course_id,binding_revision_id)VALUES(p_course_id,bid)ON CONFLICT(course_id)DO UPDATE SET binding_revision_id=EXCLUDED.binding_revision_id,updated_at=clock_timestamp();
 RETURN jsonb_build_object('organization_id',org,'course_id',p_course_id,'binding',managed_rtn_course_private.passport(bid));END;$f$;
CREATE FUNCTION public.admin_get_managed_rtn_course_setup(p_course_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE org uuid;cfg managed_rtn_course_private.course_configs;bid uuid;rid uuid;items jsonb:='[]';j jsonb;tests jsonb;parents jsonb;originals jsonb;BEGIN
 PERFORM rtn_private.assert_admin();SELECT organization_id INTO org FROM public.courses WHERE id=p_course_id;
 IF org IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid THEN RAISE EXCEPTION 'managed_course_not_supported' USING ERRCODE='42501';END IF;
 SELECT * INTO cfg FROM managed_rtn_course_private.course_configs WHERE course_id=p_course_id;SELECT binding_revision_id INTO bid FROM managed_rtn_course_private.course_heads WHERE course_id=p_course_id;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title)ORDER BY order_index,id),'[]')INTO tests FROM public.lessons WHERE course_id=p_course_id AND type='test';
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'code',code,'title',title)ORDER BY code,id),'[]')INTO parents FROM rtn_private.banks WHERE domain='industrial-safety'AND parent_bank_id IS NULL;
 IF cfg.course_id IS NOT NULL THEN
  FOR rid IN SELECT r.id FROM rtn_private.releases r JOIN rtn_private.banks b ON b.id=r.bank_id WHERE coalesce(b.parent_bank_id,b.id)=cfg.parent_bank_id AND r.effective_from<=(now()AT TIME ZONE'Europe/Moscow')::date AND rtn_private.normative_current(r.key_set_id,clock_timestamp())IS TRUE ORDER BY r.effective_from DESC,r.published_at DESC,r.id LOOP
   BEGIN j:=managed_rtn_course_private.release_passport(rid,'Область и фактический охват утверждаются перед привязкой',p_course_id);items:=items||jsonb_build_array(j);EXCEPTION WHEN invalid_parameter_value THEN CONTINUE;END;
  END LOOP;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',sr.id,'sha256',sr.sha256,'document_url',sr.document_url,'captured_at',sr.captured_at,'approved_on',sr.metadata->>'approved_on')ORDER BY sr.captured_at DESC,sr.id),'[]')INTO originals FROM rtn_private.source_revisions sr JOIN rtn_private.banks b ON b.source_id=sr.source_id WHERE b.id=cfg.parent_bank_id;
 ELSE originals:='[]';END IF;
 RETURN jsonb_build_object('organization_id',org,'course_id',p_course_id,'can_configure',true,'configured',cfg.course_id IS NOT NULL,'replacement_required',coalesce(cfg.replacement_required,false),'service_enabled',coalesce((SELECT enabled FROM managed_rtn_course_private.organization_services WHERE organization_id=org),false),'minimum_official_edition_on',(SELECT minimum_official_edition_on FROM managed_rtn_course_private.organization_services WHERE organization_id=org),'test_lesson_id',cfg.test_lesson_id,'parent_bank_id',cfg.parent_bank_id,'area_code',cfg.area_code,'has_replacement',cfg.course_id IS NOT NULL,'binding',CASE WHEN bid IS NOT NULL THEN managed_rtn_course_private.passport(bid)END,'eligible_releases',items,'available_tests',tests,'available_parent_banks',parents,'source_originals',originals);END;$f$;


CREATE FUNCTION public.admin_configure_managed_rtn_course(p_course_id uuid,p_test_lesson_id uuid,p_parent_bank_id uuid,p_area_code text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE org uuid;cfg managed_rtn_course_private.course_configs;BEGIN
 PERFORM rtn_private.assert_admin();PERFORM rtn_private.lock_actor();SELECT organization_id INTO org FROM public.courses WHERE id=p_course_id;
 IF org IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid THEN RAISE EXCEPTION 'managed_course_not_supported' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(org::text,42));PERFORM rtn_private.assert_admin();PERFORM id FROM public.courses WHERE id=p_course_id AND organization_id=org FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.lessons WHERE id=p_test_lesson_id AND course_id=p_course_id AND type='test')
 OR NOT EXISTS(SELECT 1 FROM rtn_private.banks WHERE id=p_parent_bank_id AND parent_bank_id IS NULL AND domain='industrial-safety'AND code=p_area_code)
 THEN RAISE EXCEPTION 'managed_exact_course_test_area_required' USING ERRCODE='22023';END IF;
 SELECT * INTO cfg FROM managed_rtn_course_private.course_configs WHERE course_id=p_course_id;
 IF cfg.course_id IS NOT NULL AND ROW(cfg.organization_id,cfg.test_lesson_id,cfg.parent_bank_id,cfg.area_code)IS DISTINCT FROM ROW(org,p_test_lesson_id,p_parent_bank_id,p_area_code)THEN RAISE EXCEPTION 'managed_course_configuration_immutable' USING ERRCODE='55000';END IF;
 INSERT INTO managed_rtn_course_private.course_configs(course_id,organization_id,test_lesson_id,parent_bank_id,area_code)VALUES(p_course_id,org,p_test_lesson_id,p_parent_bank_id,p_area_code)ON CONFLICT(course_id)DO NOTHING;
 RETURN jsonb_build_object('organization_id',org,'course_id',p_course_id,'configured',true,'replacement_required',true,'test_lesson_id',p_test_lesson_id,'parent_bank_id',p_parent_bank_id,'area_code',p_area_code);END;$f$;
CREATE FUNCTION public.admin_record_managed_rtn_source_evidence(p_parent_bank_id uuid,p_source_revision_id uuid,p_source_sha256 text,p_official_edition_on date,p_official_date_kind text,p_primary_evidence_url text,p_review_note text,p_accepted boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE sr rtn_private.source_revisions;b rtn_private.banks;e managed_rtn_course_private.source_evidence;BEGIN
 PERFORM rtn_private.assert_admin();PERFORM rtn_private.lock_actor();PERFORM pg_advisory_xact_lock(hashtextextended('cdd87239-1b04-47c9-8cd6-7ad57af4c54b',42));PERFORM pg_advisory_xact_lock(hashtextextended('managed:source:'||p_parent_bank_id::text,20261203));PERFORM rtn_private.assert_admin();
 SELECT * INTO b FROM rtn_private.banks WHERE id=p_parent_bank_id AND parent_bank_id IS NULL AND domain='industrial-safety';SELECT * INTO sr FROM rtn_private.source_revisions WHERE id=p_source_revision_id;
 IF b.id IS NULL OR sr.id IS NULL OR sr.source_id IS DISTINCT FROM b.source_id OR sr.sha256 IS DISTINCT FROM p_source_sha256 OR p_official_edition_on IS NULL OR p_official_date_kind NOT IN('approved_on','effective_from','edition_on')OR p_accepted IS NULL
 OR p_primary_evidence_url!~'^https://[^[:space:]]+$' OR length(btrim(coalesce(p_review_note,'')))NOT BETWEEN 20 AND 4000 THEN RAISE EXCEPTION 'managed_primary_evidence_invalid' USING ERRCODE='22023';END IF;
 INSERT INTO managed_rtn_course_private.source_evidence(parent_bank_id,source_revision_id,source_sha256,official_edition_on,official_date_kind,primary_evidence_url,verdict,currentness_review_note)
 VALUES(b.id,sr.id,sr.sha256,p_official_edition_on,p_official_date_kind,p_primary_evidence_url,CASE WHEN p_accepted THEN'accepted'ELSE'withdrawn'END,btrim(p_review_note))RETURNING * INTO e;
 RETURN jsonb_build_object('id',e.id,'parent_bank_id',e.parent_bank_id,'source_revision_id',e.source_revision_id,'source_sha256',e.source_sha256,'verdict',e.verdict,'official_edition_on',e.official_edition_on,'official_date_kind',e.official_date_kind,'reviewed_at',e.reviewed_at);END;$f$;
CREATE FUNCTION public.admin_set_managed_rtn_source_policy(p_organization_id uuid,p_minimum_official_edition_on date DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN PERFORM rtn_private.assert_admin();PERFORM rtn_private.lock_actor();PERFORM pg_advisory_xact_lock(hashtextextended(p_organization_id::text,42));PERFORM rtn_private.assert_admin();
 IF p_organization_id IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid OR NOT EXISTS(SELECT 1 FROM public.organizations WHERE id=p_organization_id)THEN RAISE EXCEPTION 'managed_organization_not_supported' USING ERRCODE='42501';END IF;
 INSERT INTO managed_rtn_course_private.organization_services(organization_id,minimum_official_edition_on)VALUES(p_organization_id,p_minimum_official_edition_on)ON CONFLICT(organization_id)DO UPDATE SET minimum_official_edition_on=EXCLUDED.minimum_official_edition_on,updated_at=clock_timestamp();
 RETURN jsonb_build_object('organization_id',p_organization_id,'minimum_official_edition_on',p_minimum_official_edition_on);END;$f$;

CREATE FUNCTION managed_rtn_course_private.attempt_passed(p_attempt uuid,p_user uuid,p_enrollment uuid,p_epoch bigint) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE t rtn_private.attempts;b managed_rtn_course_private.binding_revisions;e public.enrollments;q jsonb;chosen jsonb;expected jsonb;n integer:=0;BEGIN
 SELECT*INTO t FROM rtn_private.attempts WHERE id=p_attempt;
 IF t.id IS NULL OR t.status IS DISTINCT FROM'submitted' OR t.student_user_id IS DISTINCT FROM p_user OR t.managed_enrollment_id IS DISTINCT FROM p_enrollment OR t.managed_learning_epoch IS DISTINCT FROM p_epoch
 OR t.managed_binding_revision_id IS NULL OR t.passed IS NOT TRUE OR t.score IS DISTINCT FROM 100::numeric OR t.correct IS DISTINCT FROM t.total OR t.total<=0 OR jsonb_typeof(t.answers)IS DISTINCT FROM'object' THEN RETURN false;END IF;
 SELECT*INTO b FROM managed_rtn_course_private.binding_revisions WHERE id=t.managed_binding_revision_id;
 SELECT*INTO e FROM public.enrollments WHERE id=p_enrollment AND user_id=p_user AND course_id=b.course_id AND learning_progress_epoch=p_epoch;
 IF e.id IS NULL OR NOT EXISTS(SELECT 1 FROM managed_rtn_course_private.course_configs cfg WHERE cfg.course_id=b.course_id AND cfg.test_lesson_id=b.test_lesson_id AND cfg.replacement_required) OR b.release_id IS DISTINCT FROM t.release_id
 OR t.started_at<coalesce(e.learning_progress_reset_at,e.started_at)OR t.submitted_at<t.started_at OR t.submitted_at>clock_timestamp()
 OR NOT EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links l JOIN rtn_private.assignments a ON a.id=l.assignment_id WHERE l.assignment_id=t.assignment_id AND l.course_id=b.course_id AND l.student_user_id=p_user AND a.bank_id=b.bank_id AND a.organization_id=b.organization_id)
 OR t.total IS DISTINCT FROM jsonb_array_length(t.key_snapshot) OR t.question_snapshot IS DISTINCT FROM rtn_private.public_questions(t.key_snapshot)
 OR t.key_snapshot IS DISTINCT FROM(SELECT questions FROM rtn_private.key_sets WHERE id=b.key_set_id) THEN RETURN false;END IF;
 IF(SELECT count(*)FROM jsonb_object_keys(t.answers))<>t.total THEN RETURN false;END IF;
 FOR q IN SELECT value FROM jsonb_array_elements(t.key_snapshot) LOOP
  IF jsonb_typeof(t.answers->(q->>'id'))IS DISTINCT FROM'array'THEN RETURN false;END IF;
  SELECT coalesce(jsonb_agg(x ORDER BY x),'[]')INTO chosen FROM jsonb_array_elements_text(t.answers->(q->>'id'))x;
  SELECT coalesce(jsonb_agg(x ORDER BY x),'[]')INTO expected FROM jsonb_array_elements_text(q->'correct_option_ids')x;
  IF chosen IS DISTINCT FROM expected OR jsonb_array_length(chosen)=0 THEN RETURN false;END IF;n:=n+1;
 END LOOP;RETURN n=t.total;END;$f$;
CREATE FUNCTION managed_rtn_course_private.current_passed(p_user uuid,p_enrollment uuid,p_epoch bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(SELECT 1 FROM rtn_private.attempts t WHERE t.student_user_id=p_user AND t.managed_enrollment_id=p_enrollment AND t.managed_learning_epoch=p_epoch AND rtn_private.entitled(t.organization_id,(SELECT bank_id FROM rtn_private.releases WHERE id=t.release_id))IS TRUE AND managed_rtn_course_private.attempt_passed(t.id,p_user,p_enrollment,p_epoch));$f$;
CREATE FUNCTION public.credit_managed_rtn_course_test(p_attempt_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE t rtn_private.attempts;a rtn_private.assignments;b managed_rtn_course_private.binding_revisions;e public.enrollments;old_completed boolean;BEGIN
 SELECT*INTO t FROM rtn_private.attempts WHERE id=p_attempt_id;
 IF t.id IS NULL OR t.managed_binding_revision_id IS NULL OR t.student_user_id IS DISTINCT FROM auth.uid()THEN RAISE EXCEPTION 'managed_own_attempt_required' USING ERRCODE='42501';END IF;
 a:=rtn_private.assert_learner_assignment(t.assignment_id);
 PERFORM pg_advisory_xact_lock(hashtextextended(a.student_user_id::text,42007));PERFORM pg_advisory_xact_lock(hashtextextended(a.organization_id::text,42));
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn:assignment:'||a.id::text,20261114));a:=rtn_private.assert_learner_assignment(t.assignment_id);
 SELECT*INTO STRICT b FROM managed_rtn_course_private.binding_revisions WHERE id=t.managed_binding_revision_id;e:=managed_rtn_course_private.lock_own_enrollment(b.course_id);
 SELECT*INTO STRICT e FROM public.enrollments WHERE id=e.id FOR UPDATE;
 IF e.id IS DISTINCT FROM t.managed_enrollment_id OR e.learning_progress_epoch IS DISTINCT FROM t.managed_learning_epoch THEN RAISE EXCEPTION 'managed_learning_context_changed' USING ERRCODE='40001';END IF;
 IF managed_rtn_course_private.attempt_passed(t.id,e.user_id,e.id,e.learning_progress_epoch)IS NOT TRUE THEN RAISE EXCEPTION 'managed_current_server_pass_required' USING ERRCODE='23514';END IF;
 SELECT completed INTO old_completed FROM public.lesson_progress WHERE user_id=e.user_id AND lesson_id=b.test_lesson_id;
 IF old_completed IS NOT TRUE THEN
  INSERT INTO public.lesson_progress(user_id,lesson_id,completed,completed_at)VALUES(e.user_id,b.test_lesson_id,true,t.submitted_at)
  ON CONFLICT(user_id,lesson_id)DO UPDATE SET completed=true,completed_at=coalesce(lesson_progress.completed_at,EXCLUDED.completed_at);
 END IF;
 RETURN jsonb_build_object('course_id',b.course_id,'lesson_id',b.test_lesson_id,'enrollment_id',e.id,'learning_epoch',e.learning_progress_epoch::text,'credited',true,'replayed',coalesce(old_completed,false));END;$f$;
CREATE FUNCTION managed_rtn_course_private.guard_progress() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE e public.enrollments;cfg managed_rtn_course_private.course_configs;org uuid;old_org uuid;BEGIN
 SELECT c.organization_id INTO org FROM public.lessons l JOIN public.courses c ON c.id=l.course_id WHERE l.id=NEW.lesson_id;
 IF TG_OP='UPDATE' THEN SELECT c.organization_id INTO old_org FROM public.lessons l JOIN public.courses c ON c.id=l.course_id WHERE l.id=OLD.lesson_id;END IF;
 IF org IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid AND old_org IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid THEN RETURN NEW;END IF;
 org:='cdd87239-1b04-47c9-8cd6-7ad57af4c54b';
 -- Check before the mutable registry lookup, including apparently unconfigured rows in an old snapshot.
 IF current_setting('transaction_isolation')IS DISTINCT FROM'read committed'THEN RAISE EXCEPTION 'managed_read_committed_required' USING ERRCODE='25000';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,42007));PERFORM pg_advisory_xact_lock(hashtextextended(org::text,42));
 SELECT * INTO cfg FROM managed_rtn_course_private.course_configs WHERE test_lesson_id=NEW.lesson_id OR(TG_OP='UPDATE'AND test_lesson_id=OLD.lesson_id)ORDER BY course_id LIMIT 1;
 IF cfg.course_id IS NULL THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE'AND ROW(NEW.id,NEW.user_id,NEW.lesson_id)IS DISTINCT FROM ROW(OLD.id,OLD.user_id,OLD.lesson_id)THEN RAISE EXCEPTION 'managed_progress_identity_immutable' USING ERRCODE='42501';END IF;
 IF NEW.completed IS NOT TRUE OR(TG_OP='UPDATE'AND OLD.completed)THEN RETURN NEW;END IF;
 IF rtn_private.actor_allowed()IS NOT TRUE THEN RAISE EXCEPTION 'managed_active_actor_required' USING ERRCODE='42501';END IF;
 IF auth.uid()=NEW.user_id THEN IF public.can_access_course_as_learner(cfg.course_id)IS NOT TRUE THEN RAISE EXCEPTION 'managed_current_enrollment_required' USING ERRCODE='42501';END IF;
 ELSE PERFORM rtn_private.assert_staff(org,'students.write');END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,42007));PERFORM pg_advisory_xact_lock(hashtextextended(org::text,42));
 SELECT * INTO e FROM public.enrollments WHERE user_id=NEW.user_id AND course_id=cfg.course_id FOR UPDATE;
 IF e.id IS NULL OR managed_rtn_course_private.enrollment_eligible(e.id,cfg.course_id)IS NOT TRUE OR managed_rtn_course_private.current_passed(e.user_id,e.id,e.learning_progress_epoch)IS NOT TRUE THEN RAISE EXCEPTION 'managed_current_server_pass_required' USING ERRCODE='23514';END IF;RETURN NEW;END;$f$;
CREATE TRIGGER zzzzzzzzzz_managed_rtn_final_test_guard BEFORE INSERT OR UPDATE ON public.lesson_progress FOR EACH ROW EXECUTE FUNCTION managed_rtn_course_private.guard_progress();
CREATE FUNCTION managed_rtn_course_private.guard_scalar_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg managed_rtn_course_private.course_configs;org uuid;BEGIN
 SELECT c.organization_id INTO org FROM public.lessons l JOIN public.courses c ON c.id=l.course_id WHERE l.id=NEW.lesson_id;
 IF org IS DISTINCT FROM'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid THEN RETURN NEW;END IF;
 IF current_setting('transaction_isolation')IS DISTINCT FROM'read committed'THEN RAISE EXCEPTION 'managed_read_committed_required' USING ERRCODE='25000';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,42007));PERFORM pg_advisory_xact_lock(hashtextextended(org::text,42));
 SELECT * INTO cfg FROM managed_rtn_course_private.course_configs WHERE test_lesson_id=NEW.lesson_id AND replacement_required;
 IF cfg.course_id IS NULL THEN RETURN NEW;END IF;
 IF TG_TABLE_NAME='test_attempts'THEN
  IF EXISTS(SELECT 1 FROM public.test_attempt_sessions s WHERE s.id=NEW.session_id AND s.user_id=NEW.user_id AND s.lesson_id=NEW.lesson_id AND s.started_at<cfg.created_at)THEN RETURN NEW;END IF;
 END IF;
 RAISE EXCEPTION 'managed_rtn_replaces_new_scalar_test' USING ERRCODE='55000';END;$f$;
CREATE TRIGGER a_managed_rtn_replaces_scalar_start BEFORE INSERT ON public.test_attempt_sessions FOR EACH ROW EXECUTE FUNCTION managed_rtn_course_private.guard_scalar_start();
CREATE TRIGGER a_managed_rtn_replaces_scalar_result BEFORE INSERT ON public.test_attempts FOR EACH ROW EXECUTE FUNCTION managed_rtn_course_private.guard_scalar_start();

CREATE FUNCTION managed_rtn_course_private.workspace_marker(p_assignment uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE l managed_rtn_course_private.assignment_links;u jsonb;BEGIN
 SELECT * INTO l FROM managed_rtn_course_private.assignment_links WHERE assignment_id=p_assignment AND student_user_id=auth.uid();
 IF l.assignment_id IS NULL OR public.can_access_course_as_learner(l.course_id)IS NOT TRUE OR rtn_private.entitled(l.organization_id,(SELECT bank_id FROM rtn_private.assignments WHERE id=p_assignment))IS NOT TRUE THEN RETURN'{}';END IF;
 u:=public.get_managed_rtn_course_unit(l.course_id);
 IF u->'unit'IS NULL OR u->'unit'='null'::jsonb OR u#>>'{unit,state}'<>'ready'OR(u->>'service_enabled')::boolean IS NOT TRUE THEN RETURN'{}';END IF;
 RETURN jsonb_build_object('managed_course',jsonb_build_object('course_id',l.course_id,'unit_id',l.course_id,'integration_ready',true));END;$f$;

CREATE OR REPLACE FUNCTION public.get_rtn_assignment(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE a rtn_private.assignments;r rtn_private.releases;k rtn_private.key_sets;b rtn_private.banks;s rtn_private.sources;br rtn_private.bank_revisions;sr rtn_private.source_revisions;BEGIN
 IF EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links WHERE assignment_id=p_assignment_id)THEN RETURN managed_rtn_course_private.assignment_detail(p_assignment_id);END IF;
 a:=rtn_private.assert_learner_assignment(p_assignment_id);
 SELECT * INTO r FROM rtn_private.releases WHERE bank_id=a.bank_id AND effective_from<=(now() AT TIME ZONE 'Europe/Moscow')::date ORDER BY effective_from DESC,published_at DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_released_bank_required' USING ERRCODE='22023';END IF;
 SELECT * INTO STRICT k FROM rtn_private.key_sets WHERE id=r.key_set_id;
 SELECT * INTO STRICT b FROM rtn_private.banks WHERE id=a.bank_id;
 SELECT * INTO STRICT s FROM rtn_private.sources WHERE id=b.source_id;
 SELECT * INTO STRICT br FROM rtn_private.bank_revisions WHERE id=k.bank_revision_id;
 SELECT * INTO STRICT sr FROM rtn_private.source_revisions WHERE id=br.source_revision_id;
  RETURN jsonb_build_object('assignment',jsonb_build_object('id',a.id,'organization_id',a.organization_id,'bank_id',b.id,'code',b.code,'title',k.display_title,'status',a.status,'can_start',rtn_private.normative_current(k.id,clock_timestamp()),'normative_status',CASE WHEN rtn_private.normative_current(k.id,clock_timestamp()) THEN 'current' ELSE 'review_required' END,'normative_cutoff_at',CASE WHEN k.editorial_review_before IS NOT NULL THEN k.normative_cutoff_at END) || rtn_private.review_policy_summary(k.id,clock_timestamp()),
  'release',jsonb_build_object('id',r.id,'effective_from',r.effective_from,'question_count',br.question_count),
  'source',jsonb_build_object('page_url',coalesce(sr.metadata->>'source_page_url',s.page_url),'document_url',sr.document_url,'approved_on',sr.metadata->>'approved_on'),
  'materials',k.materials);
END;$function$;

CREATE OR REPLACE FUNCTION public.start_rtn_attempt(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE a rtn_private.assignments;t rtn_private.attempts;r rtn_private.releases;k rtn_private.key_sets;BEGIN
 IF EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links WHERE assignment_id=p_assignment_id)THEN RETURN managed_rtn_course_private.start_attempt(p_assignment_id);END IF;
 a:=rtn_private.assert_learner_assignment(p_assignment_id);
 PERFORM pg_advisory_xact_lock(hashtextextended(a.student_user_id::text,42007));
 PERFORM pg_advisory_xact_lock(hashtextextended(a.organization_id::text,42));
 a:=rtn_private.assert_learner_assignment(p_assignment_id);
 PERFORM pg_advisory_xact_lock(hashtextextended('rtn:assignment:'||a.id::text,20261114));
 SELECT * INTO t FROM rtn_private.attempts WHERE assignment_id=a.id AND status='active';
 IF NOT FOUND THEN
  SELECT * INTO r FROM rtn_private.releases WHERE bank_id=a.bank_id AND effective_from<=(clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date ORDER BY effective_from DESC,published_at DESC,id DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'rtn_released_bank_required' USING ERRCODE='22023';END IF;
  SELECT * INTO STRICT k FROM rtn_private.key_sets WHERE id=r.key_set_id;
  PERFORM rtn_private.assert_normative_current(k.id,clock_timestamp());
  INSERT INTO rtn_private.attempts(organization_id,assignment_id,student_user_id,release_id,title_snapshot,code_snapshot,question_snapshot,key_snapshot,total)
   VALUES(a.organization_id,a.id,a.student_user_id,r.id,k.display_title,(SELECT code FROM rtn_private.banks WHERE id=a.bank_id),rtn_private.public_questions(k.questions),k.questions,jsonb_array_length(k.questions)) RETURNING * INTO t;
  UPDATE rtn_private.assignments SET status='in_progress' WHERE id=a.id;
 END IF;
 PERFORM rtn_private.record_activity(a.id,t.id,t.release_id,'attempt_start');
 RETURN jsonb_build_object('attempt_id',t.id,'release_id',t.release_id,'title',t.title_snapshot,'code',t.code_snapshot,'status',t.status,'questions',t.question_snapshot,'started_at',t.started_at,
  'materials',(SELECT k2.materials FROM rtn_private.releases r2 JOIN rtn_private.key_sets k2 ON k2.id=r2.key_set_id WHERE r2.id=t.release_id));
END;$function$;

CREATE OR REPLACE FUNCTION public.get_rtn_attempt(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t rtn_private.attempts;a rtn_private.assignments;BEGIN
 SELECT * INTO t FROM rtn_private.attempts WHERE id=p_attempt_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_attempt_not_found' USING ERRCODE='P0002';END IF;
 IF t.student_user_id=auth.uid() THEN a:=rtn_private.assert_learner_assignment(t.assignment_id);
 ELSE PERFORM rtn_private.assert_staff(t.organization_id,'courses.read');PERFORM rtn_private.assert_staff(t.organization_id,'students.read');PERFORM rtn_private.assert_entitled(t.organization_id);END IF;
 RETURN jsonb_build_object('attempt_id',t.id,'assignment_id',t.assignment_id,'release_id',t.release_id,'title',t.title_snapshot,'code',t.code_snapshot,'status',t.status,'questions',t.question_snapshot,'answers',t.answers,'started_at',t.started_at,
  'score',t.score,'total',t.total,'correct',t.correct,'passed',t.passed,'submitted_at',t.submitted_at,
  'materials',(SELECT k2.materials FROM rtn_private.releases r2 JOIN rtn_private.key_sets k2 ON k2.id=r2.key_set_id WHERE r2.id=t.release_id),
  'feedback',CASE WHEN t.status='submitted' THEN(SELECT jsonb_agg(jsonb_build_object('id',q2->>'id','explanation',q2->>'explanation','evidence',q2->'evidence')) FROM jsonb_array_elements(t.key_snapshot)q2) ELSE NULL END)||managed_rtn_course_private.attempt_context(t.id);
END;$function$;

CREATE OR REPLACE FUNCTION public.get_rtn_student_workspace()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE items jsonb;BEGIN
 IF NOT rtn_private.actor_allowed() THEN RAISE EXCEPTION 'rtn_student_required' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg((jsonb_build_object('id',a.id,'assignment_id',a.id,'organization_id',a.organization_id,'bank_id',b.id,'code',b.code,'title',coalesce(current_k.display_title,b.title),'status',a.status,'assigned_at',a.assigned_at,
  'access_allowed',rtn_private.entitled(a.organization_id,b.id),
  'can_start',rtn_private.entitled(a.organization_id,b.id) AND rtn_private.normative_current(current_k.id,clock_timestamp()),
  'normative_status',CASE WHEN rtn_private.normative_current(current_k.id,clock_timestamp()) THEN 'current' ELSE 'review_required' END,'normative_cutoff_at',CASE WHEN current_k.editorial_review_before IS NOT NULL THEN current_k.normative_cutoff_at END,'last_attempt_status',t.status,'last_attempt_id',t.id,'last_score',t.score,'last_passed',t.passed,
  'materials_available',EXISTS(SELECT 1 FROM rtn_private.releases r2 JOIN rtn_private.key_sets k2 ON k2.id=r2.key_set_id WHERE r2.bank_id=b.id AND r2.effective_from<=(now() AT TIME ZONE 'Europe/Moscow')::date AND jsonb_array_length(k2.materials)>0)) || rtn_private.review_policy_summary(current_k.id,clock_timestamp())) ORDER BY a.assigned_at DESC),'[]') INTO items
 FROM rtn_private.assignments a JOIN public.profiles p ON p.id=a.student_id AND p.organization_id=a.organization_id AND p.user_id=auth.uid()
 JOIN rtn_private.banks b ON b.id=a.bank_id
 LEFT JOIN LATERAL(SELECT key_set_id FROM rtn_private.releases r2 WHERE r2.bank_id=b.id AND r2.effective_from<=(now() AT TIME ZONE 'Europe/Moscow')::date ORDER BY r2.effective_from DESC,r2.published_at DESC,r2.id DESC LIMIT 1)current_r ON true
 LEFT JOIN rtn_private.key_sets current_k ON current_k.id=current_r.key_set_id
 LEFT JOIN LATERAL(SELECT * FROM rtn_private.attempts x WHERE x.assignment_id=a.id ORDER BY x.started_at DESC,x.id DESC LIMIT 1)t ON true
 WHERE a.student_user_id=auth.uid() AND p.archived_at IS NULL AND p.blocked_at IS NULL AND public.is_student_profile(auth.uid(),a.organization_id);
 SELECT coalesce(jsonb_agg(x||managed_rtn_course_private.workspace_marker((x->>'assignment_id')::uuid)ORDER BY ord),'[]')INTO items FROM jsonb_array_elements(items)WITH ORDINALITY a(x,ord);
 RETURN jsonb_build_object('assignments',items,'access',jsonb_build_object('allowed',true));
END;$function$;

CREATE OR REPLACE FUNCTION public.record_rtn_material_open(p_assignment_id uuid, p_release_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN IF EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links WHERE assignment_id=p_assignment_id)THEN PERFORM managed_rtn_course_private.assert_material(p_assignment_id,p_release_id);END IF;RETURN jsonb_build_object('recorded',rtn_private.record_activity(p_assignment_id,NULL,p_release_id,'materials_open'),'extra_charge',0);END;$function$;

CREATE OR REPLACE FUNCTION public.lpr_submit_test_attempt(p_attempt_id uuid, p_answers jsonb, p_expected_epoch text, p_legacy boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  s public.test_attempt_sessions%ROWTYPE;
  e public.enrollments;
  v_score integer;
  v_max integer;
  v_passed boolean;
  v_completed timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.test_attempt_sessions WHERE id = p_attempt_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Attempt not found' USING ERRCODE = '42501'; END IF;
  e:=public.lpr_lock_own_lesson(s.lesson_id,p_expected_epoch,p_legacy);
  IF e.learning_progress_reset_at IS NOT NULL AND s.started_at<e.learning_progress_reset_at
   THEN PERFORM public.lpr_reset_error(e.learning_progress_epoch,e.learning_progress_reset_at);END IF;
  PERFORM public._assert_test_learner_access(s.lesson_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(s.user_id::text || ':' || s.lesson_id::text, 0));
  SELECT * INTO STRICT s FROM public.test_attempt_sessions WHERE id = p_attempt_id FOR UPDATE;
  PERFORM public._assert_test_learner_access(s.lesson_id);
  -- A response can be lost after commit: return the original result, never regrade or recount.
  IF s.status = 'completed' THEN RETURN public._test_grade_payload(s.id)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at); END IF;
  -- Expiry limits the START window, not test duration. An attached photo remains
  -- valid during a long attempt, even if the course setting is later disabled.
  IF s.requires_final_test_photo AND NOT EXISTS (
    SELECT 1 FROM public.final_test_photo_challenges c
    WHERE c.session_id = s.id AND c.user_id = s.user_id AND c.lesson_id = s.lesson_id
      AND c.request_id = s.request_id AND c.completed_at IS NOT NULL
      AND c.completed_at <= s.started_at AND s.started_at < c.expires_at
      AND public._final_test_photo_object_valid(c.id)
  ) THEN
    RAISE EXCEPTION 'Final test photo required' USING ERRCODE = 'P0001';
  END IF;
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RAISE EXCEPTION 'answers must be an object' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_answers) a
    LEFT JOIN LATERAL (SELECT q FROM jsonb_array_elements(s.questions_snapshot) q WHERE q->>'id' = a.key) item ON true
    WHERE item.q IS NULL OR jsonb_typeof(a.value) <> 'number'
      OR a.value::text !~ '^[0-9]+$'
      OR CASE WHEN jsonb_typeof(a.value) = 'number' AND a.value::text ~ '^[0-9]+$'
        THEN (a.value::text)::numeric >= jsonb_array_length(item.q->'options') ELSE false END
  ) THEN
    RAISE EXCEPTION 'Answer is not a valid option in this attempt' USING ERRCODE = '22023';
  END IF;
  SELECT count(*)::integer, count(*) FILTER (WHERE p_answers->(q->>'id') = q->'correct_answer')::integer
    INTO v_max, v_score FROM jsonb_array_elements(s.questions_snapshot) q;
  v_passed := round(v_score * 100.0 / v_max) >= s.passing_score;
  v_completed := clock_timestamp();
  INSERT INTO public.test_attempts(user_id, lesson_id, session_id, started_at, completed_at,
    score, max_score, answers, shown_question_ids, passing_score, passed)
  VALUES (s.user_id, s.lesson_id, s.id, s.started_at, v_completed, v_score, v_max, p_answers,
    (SELECT jsonb_agg(q->'id') FROM jsonb_array_elements(s.questions_snapshot) q), s.passing_score, v_passed);
  UPDATE public.test_attempt_sessions SET status = 'completed', submitted_at = v_completed WHERE id = s.id;
  IF v_passed AND NOT managed_rtn_course_private.is_replacement_test(s.lesson_id)THEN
    INSERT INTO public.lesson_progress(user_id, lesson_id, completed, completed_at)
      VALUES (s.user_id, s.lesson_id, true, v_completed)
    ON CONFLICT (user_id, lesson_id) DO UPDATE SET completed = true,
      completed_at = coalesce(public.lesson_progress.completed_at, EXCLUDED.completed_at);
  END IF;
  RETURN public._test_grade_payload(s.id)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
END;
$function$;


REVOKE ALL ON ALL FUNCTIONS IN SCHEMA managed_rtn_course_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.get_managed_rtn_course_unit(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_managed_rtn_course_unit(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.get_managed_rtn_course_management(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_managed_rtn_course_management(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.assign_managed_rtn_course(uuid,uuid[],uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assign_managed_rtn_course(uuid,uuid[],uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_get_managed_rtn_course_setup(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_managed_rtn_course_setup(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_set_managed_rtn_service(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_managed_rtn_service(uuid,boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_set_managed_rtn_course_binding(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_managed_rtn_course_binding(uuid,uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.credit_managed_rtn_course_test(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.credit_managed_rtn_course_test(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_configure_managed_rtn_course(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_configure_managed_rtn_course(uuid,uuid,uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_record_managed_rtn_source_evidence(uuid,uuid,text,date,text,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_record_managed_rtn_source_evidence(uuid,uuid,text,date,text,text,text,boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_set_managed_rtn_source_policy(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_managed_rtn_source_policy(uuid,date) TO authenticated;
-- CREATE OR REPLACE preserves the exact existing function owners and ACLs.

DO $new_acl_hardening$
DECLARE r record;sig text;BEGIN
 FOR r IN SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)args,g.rolname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a JOIN pg_roles g ON g.oid=a.grantee WHERE n.nspname='managed_rtn_course_private'AND a.grantee<>p.proowner LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM %I',r.nspname,r.proname,r.args,r.rolname);
 END LOOP;
 FOREACH sig IN ARRAY ARRAY['public.get_managed_rtn_course_unit(uuid)','public.get_managed_rtn_course_management(uuid)','public.assign_managed_rtn_course(uuid,uuid[],uuid)','public.admin_get_managed_rtn_course_setup(uuid)','public.admin_set_managed_rtn_service(uuid,boolean)','public.admin_set_managed_rtn_course_binding(uuid,uuid,text)','public.credit_managed_rtn_course_test(uuid)','public.admin_configure_managed_rtn_course(uuid,uuid,uuid,text)','public.admin_record_managed_rtn_source_evidence(uuid,uuid,text,date,text,text,text,boolean)','public.admin_set_managed_rtn_source_policy(uuid,date)'] LOOP
  FOR r IN SELECT g.rolname FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a JOIN pg_roles g ON g.oid=a.grantee WHERE p.oid=to_regprocedure(sig)AND a.grantee<>p.proowner AND g.rolname<>'authenticated'LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',sig,r.rolname);
  END LOOP;
 END LOOP;
 FOR r IN SELECT n.nspname,c.relname,c.relkind,g.rolname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S'THEN'S'::"char"ELSE'r'::"char"END,c.relowner)))a JOIN pg_roles g ON g.oid=a.grantee WHERE n.nspname='managed_rtn_course_private'AND a.grantee<>c.relowner LOOP
  EXECUTE format('REVOKE ALL ON %s %I.%I FROM %I',CASE WHEN r.relkind='S'THEN'SEQUENCE'ELSE'TABLE'END,r.nspname,r.relname,r.rolname);
 END LOOP;
END;$new_acl_hardening$;

DO $postcondition$
DECLARE f record;proc oid;BEGIN
 FOR f IN SELECT*FROM jsonb_to_recordset('[{"signature":"public.get_rtn_assignment(uuid)","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.start_rtn_attempt(uuid)","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.get_rtn_attempt(uuid)","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.get_rtn_student_workspace()","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.record_rtn_material_open(uuid,uuid)","acl":"{postgres=X/postgres,authenticated=X/postgres}","owner":"postgres"},{"signature":"public.lpr_submit_test_attempt(uuid,jsonb,text,boolean)","acl_md5":"3e7f00ababa6f861d4dd1898e482d078","owner":"postgres"}]')AS x(signature text,acl text,acl_md5 text,owner text)LOOP
 proc:=to_regprocedure(f.signature);
 IF(SELECT pg_get_userbyid(proowner)FROM pg_proc WHERE oid=proc)IS DISTINCT FROM f.owner OR (CASE WHEN f.acl_md5 IS NOT NULL THEN(SELECT md5(proacl::text)FROM pg_proc WHERE oid=proc)IS DISTINCT FROM f.acl_md5 ELSE(SELECT proacl::text FROM pg_proc WHERE oid=proc)IS DISTINCT FROM f.acl END) THEN RAISE EXCEPTION 'managed_bridge_existing_acl_changed: %',f.signature USING ERRCODE='42501';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM managed_rtn_course_private.course_configs)OR EXISTS(SELECT 1 FROM managed_rtn_course_private.source_evidence)OR EXISTS(SELECT 1 FROM managed_rtn_course_private.organization_services)OR EXISTS(SELECT 1 FROM managed_rtn_course_private.course_heads)OR EXISTS(SELECT 1 FROM managed_rtn_course_private.binding_revisions)OR EXISTS(SELECT 1 FROM managed_rtn_course_private.assignment_links)
 THEN RAISE EXCEPTION 'managed_bridge_must_install_unconfigured' USING ERRCODE='23514';END IF;
END;$postcondition$;

DO $new_acl$
DECLARE oid_auth oid:='authenticated'::regrole;f record;BEGIN
 IF EXISTS(SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner)))a WHERE n.nspname='managed_rtn_course_private'AND(a.grantee<>n.nspowner OR pg_get_userbyid(n.nspowner)<>'postgres'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner)))a WHERE n.nspname='managed_rtn_course_private'AND c.relkind IN('r','p')AND(c.relrowsecurity IS NOT TRUE OR a.grantee<>c.relowner OR pg_get_userbyid(c.relowner)<>'postgres'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a WHERE n.nspname='managed_rtn_course_private'AND(a.grantee<>p.proowner OR pg_get_userbyid(p.proowner)<>'postgres'))
 THEN RAISE EXCEPTION 'managed_private_acl_must_be_owner_only' USING ERRCODE='42501';END IF;
 FOR f IN SELECT unnest(ARRAY['public.get_managed_rtn_course_unit(uuid)','public.get_managed_rtn_course_management(uuid)','public.assign_managed_rtn_course(uuid,uuid[],uuid)','public.admin_get_managed_rtn_course_setup(uuid)','public.admin_set_managed_rtn_service(uuid,boolean)','public.admin_set_managed_rtn_course_binding(uuid,uuid,text)','public.credit_managed_rtn_course_test(uuid)','public.admin_configure_managed_rtn_course(uuid,uuid,uuid,text)','public.admin_record_managed_rtn_source_evidence(uuid,uuid,text,date,text,text,text,boolean)','public.admin_set_managed_rtn_source_policy(uuid,date)'])signature LOOP
  IF EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a WHERE p.oid=to_regprocedure(f.signature)AND(a.grantee NOT IN(p.proowner,oid_auth)OR pg_get_userbyid(p.proowner)<>'postgres'))
  OR NOT has_function_privilege('authenticated',f.signature,'EXECUTE')THEN RAISE EXCEPTION 'managed_public_rpc_acl_changed: %',f.signature USING ERRCODE='42501';END IF;
 END LOOP;
END;$new_acl$;
COMMIT;
