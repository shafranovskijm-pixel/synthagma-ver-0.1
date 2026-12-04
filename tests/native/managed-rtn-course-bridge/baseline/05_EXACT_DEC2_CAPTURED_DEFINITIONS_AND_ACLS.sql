SET ROLE postgres;
SET check_function_bodies=false;
CREATE OR REPLACE FUNCTION public.get_rtn_assignment(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE a rtn_private.assignments;r rtn_private.releases;k rtn_private.key_sets;b rtn_private.banks;s rtn_private.sources;br rtn_private.bank_revisions;sr rtn_private.source_revisions;BEGIN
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
ALTER FUNCTION public.get_rtn_assignment(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_rtn_assignment(uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.get_rtn_assignment(uuid) TO postgres;
GRANT EXECUTE ON FUNCTION public.get_rtn_assignment(uuid) TO authenticated;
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
  'feedback',CASE WHEN t.status='submitted' THEN(SELECT jsonb_agg(jsonb_build_object('id',q2->>'id','explanation',q2->>'explanation','evidence',q2->'evidence')) FROM jsonb_array_elements(t.key_snapshot)q2) ELSE NULL END);
END;$function$;
ALTER FUNCTION public.get_rtn_attempt(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_rtn_attempt(uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.get_rtn_attempt(uuid) TO postgres;
GRANT EXECUTE ON FUNCTION public.get_rtn_attempt(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.get_rtn_attempt_draft(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t rtn_private.attempts;d rtn_private.attempt_drafts;BEGIN
 SELECT * INTO t FROM rtn_private.attempts WHERE id=p_attempt_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_attempt_not_found' USING ERRCODE='P0002';END IF;
 PERFORM rtn_private.assert_learner_assignment(t.assignment_id);
 SELECT * INTO d FROM rtn_private.attempt_drafts WHERE attempt_id=t.id;
 RETURN jsonb_build_object('attempt_id',t.id,'status',t.status,'revision',coalesce(d.revision,0),
  'answers',CASE WHEN t.status='submitted' THEN t.answers ELSE coalesce(d.answers,'{}') END,'saved_at',d.saved_at);
END;$function$;
ALTER FUNCTION public.get_rtn_attempt_draft(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_rtn_attempt_draft(uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.get_rtn_attempt_draft(uuid) TO postgres;
GRANT EXECUTE ON FUNCTION public.get_rtn_attempt_draft(uuid) TO authenticated;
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
 RETURN jsonb_build_object('assignments',items,'access',jsonb_build_object('allowed',true));
END;$function$;
ALTER FUNCTION public.get_rtn_student_workspace() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_rtn_student_workspace() FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.get_rtn_student_workspace() TO postgres;
GRANT EXECUTE ON FUNCTION public.get_rtn_student_workspace() TO authenticated;
CREATE OR REPLACE FUNCTION public.get_rtn_workspace(p_organization_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE can_manage boolean;can_students boolean;allowed boolean;v_banks jsonb;v_checks jsonb;v_students jsonb:='[]';v_groups jsonb:='[]';v_assignments jsonb:='[]';v_results jsonb:='[]';v_settings jsonb;v_archived jsonb:='[]';BEGIN
 PERFORM rtn_private.assert_staff(p_organization_id,'courses.read');
 allowed:=rtn_private.entitled(p_organization_id);
 can_manage:=allowed AND public.can_access_organization(p_organization_id,'courses.write');
 can_students:=allowed AND public.can_access_organization(p_organization_id,'students.read');
 SELECT jsonb_build_object('notify_updates',coalesce(s.notify_updates,true),'show_archived_releases',coalesce(s.show_archived_releases,false)) INTO v_settings
 FROM(VALUES(1))dummy(n) LEFT JOIN rtn_private.settings s ON s.organization_id=p_organization_id;
 SELECT coalesce(jsonb_agg((jsonb_build_object('id',b.id,'code',b.code,'title',coalesce(active_k.display_title,b.title),'domain',b.domain,'source_id',s.id,'source_url',coalesce(active_sr.metadata->>'source_page_url',sr.metadata->>'source_page_url',s.last_resolved_page_url,s.page_url),'document_url',coalesce(active_sr.document_url,sr.document_url,s.document_url),'latest_document_url',latest_sr.document_url,
  'approved_on',coalesce(active_sr.metadata->>'approved_on',sr.metadata->>'approved_on'),'effective_from',coalesce(r.effective_from::text,sr.metadata->>'effective_from'),
  'question_count',coalesce(active_br.question_count,br.question_count,0),'release_id',r.id,'published_at',r.published_at,'source_revision_id',coalesce(active_br.source_revision_id,br.source_revision_id),'bank_revision_id',coalesce(active_br.id,br.id),
  'key_status',CASE WHEN r.id IS NOT NULL THEN 'released' WHEN EXISTS(SELECT 1 FROM rtn_private.key_sets k WHERE k.bank_revision_id=br.id) THEN 'reviewed' ELSE 'unreviewed' END,
  'normative_status',CASE WHEN rtn_private.normative_current(active_k.id,clock_timestamp()) THEN 'current' ELSE 'review_required' END,'normative_cutoff_at',CASE WHEN active_k.editorial_review_before IS NOT NULL THEN active_k.normative_cutoff_at END,
  'available_for_training',r.id IS NOT NULL AND rtn_private.entitled(p_organization_id,b.id) AND rtn_private.normative_current(active_k.id,clock_timestamp()),'next_check_after',retry.next_check_after,'can_manual_check',can_manage AND rtn_private.entitled(p_organization_id,b.id) AND coalesce(clock_timestamp()>=retry.next_check_after,true),
  'parent_bank_id',b.parent_bank_id,'active_release',CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object('release_id',r.id,'published_at',r.published_at,'source_revision_id',active_br.source_revision_id,'bank_revision_id',active_br.id,'question_count',active_br.question_count,'effective_from',r.effective_from,'approved_on',active_sr.metadata->>'approved_on') END,
  'coverage',jsonb_build_object('kind',CASE WHEN b.parent_bank_id IS NULL THEN 'full_bank' ELSE 'module' END,'question_count',coalesce(active_br.question_count,br.question_count,0),
   'source_question_count',coalesce((SELECT full_br.question_count FROM rtn_private.bank_revisions full_br WHERE full_br.id=coalesce(active_br.parent_bank_revision_id,br.parent_bank_revision_id)),active_br.question_count,br.question_count,0)),
  'normalization_version',coalesce(active_br.normalization_version,br.normalization_version),'normalized_sha256',coalesce(active_br.normalized_sha256,br.normalized_sha256),
  'latest_source_revision_id',latest_sr.id,'pending_source_revision_id',CASE WHEN latest_sr.id IS DISTINCT FROM active_br.source_revision_id
    OR(br.source_revision_id=latest_sr.id AND br.id IS DISTINCT FROM active_br.id)
    OR(b.parent_bank_id IS NOT NULL AND latest_parent.id IS DISTINCT FROM br.parent_bank_revision_id) THEN latest_sr.id END,
  'pending_bank_revision_id',CASE WHEN br.source_revision_id=latest_sr.id AND br.id IS DISTINCT FROM active_br.id THEN br.id END,
  'pending_key_status',CASE WHEN latest_sr.id IS DISTINCT FROM active_br.source_revision_id
    OR(br.source_revision_id=latest_sr.id AND br.id IS DISTINCT FROM active_br.id)
    OR(b.parent_bank_id IS NOT NULL AND latest_parent.id IS DISTINCT FROM br.parent_bank_revision_id) THEN
    CASE WHEN b.parent_bank_id IS NOT NULL AND latest_parent.id IS DISTINCT FROM br.parent_bank_revision_id THEN 'unreviewed'
     WHEN br.source_revision_id IS DISTINCT FROM latest_sr.id THEN 'normalization_required'
     WHEN EXISTS(SELECT 1 FROM rtn_private.key_sets k WHERE k.bank_revision_id=br.id) THEN 'reviewed' ELSE 'unreviewed' END ELSE NULL END,
  'source_acquisition_method',CASE WHEN active_sr.id IS NOT NULL THEN CASE WHEN active_sr.metadata->>'acquisition_method'='admin_upload' THEN 'admin_upload' WHEN EXISTS(SELECT 1 FROM rtn_private.check_runs checked WHERE checked.revision_id=active_sr.id AND checked.status IN('changed','unchanged') AND checked.http_status=200)THEN 'official_http' ELSE 'unknown' END ELSE CASE WHEN sr.metadata->>'acquisition_method'='admin_upload' THEN 'admin_upload' WHEN EXISTS(SELECT 1 FROM rtn_private.check_runs checked WHERE checked.revision_id=sr.id AND checked.status IN('changed','unchanged') AND checked.http_status=200)THEN 'official_http' ELSE 'unknown' END END,'source_received_at',CASE WHEN active_sr.id IS NOT NULL THEN active_sr.captured_at ELSE sr.captured_at END,'last_checked_at',s.last_checked_at,'last_success_at',s.last_success_at,'check_status',coalesce(open_check.status,s.last_status,'not_checked')) || rtn_private.review_policy_summary(active_k.id,clock_timestamp())) ORDER BY b.code),'[]') INTO v_banks
 FROM rtn_private.banks b JOIN rtn_private.sources s ON s.id=b.source_id
 LEFT JOIN LATERAL(SELECT rtn_private.source_retry_after(s.id)next_check_after)retry ON true
 LEFT JOIN LATERAL(SELECT * FROM rtn_private.source_revisions x WHERE x.source_id=s.id AND x.sha256=s.last_sha256 LIMIT 1)latest_sr ON true
 LEFT JOIN LATERAL(SELECT x.* FROM rtn_private.bank_revisions x JOIN rtn_private.source_revisions xsr ON xsr.id=x.source_revision_id WHERE x.bank_id=b.id
  ORDER BY(x.source_revision_id=latest_sr.id) DESC,xsr.captured_at DESC,x.normalization_version DESC,x.created_at DESC,x.id DESC LIMIT 1)br ON true
 LEFT JOIN LATERAL(SELECT id FROM rtn_private.bank_revisions x WHERE x.bank_id=b.parent_bank_id AND x.source_revision_id=latest_sr.id ORDER BY x.normalization_version DESC LIMIT 1)latest_parent ON true
 LEFT JOIN rtn_private.source_revisions sr ON sr.id=br.source_revision_id
 LEFT JOIN LATERAL(SELECT * FROM rtn_private.releases x WHERE x.bank_id=b.id AND x.effective_from<=(now() AT TIME ZONE 'Europe/Moscow')::date ORDER BY x.effective_from DESC,x.published_at DESC,x.id DESC LIMIT 1)r ON true
 LEFT JOIN rtn_private.key_sets active_k ON active_k.id=r.key_set_id
 LEFT JOIN rtn_private.bank_revisions active_br ON active_br.id=active_k.bank_revision_id
 LEFT JOIN rtn_private.source_revisions active_sr ON active_sr.id=active_br.source_revision_id
 LEFT JOIN LATERAL(SELECT status FROM rtn_private.check_runs c WHERE c.source_id=s.id AND c.status IN('queued','running') LIMIT 1)open_check ON true
 WHERE s.active;
 SELECT coalesce(jsonb_agg(x.payload ORDER BY x.queued_at DESC),'[]') INTO v_checks FROM(
  SELECT c.queued_at,jsonb_build_object('id',c.id,'run_id',c.id,'source_id',c.source_id,'kind',c.kind,'status',c.status,'queued_at',c.queued_at,'completed_at',c.completed_at,'error',c.error,'http_status',c.http_status,'revision_id',c.revision_id,
   'observations',c.result_metadata->'observations','source_page_url',c.result_metadata->>'source_page_url')payload
  FROM rtn_private.check_runs c WHERE EXISTS(SELECT 1 FROM rtn_private.banks b WHERE b.source_id=c.source_id)
  ORDER BY c.queued_at DESC LIMIT 30)x;
 IF allowed AND(v_settings->>'show_archived_releases')::boolean THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('bank_id',b.id,'bank_code',b.code,'title',k.display_title,'release_id',r.id,'key_set_id',k.id,'bank_revision_id',br.id,'source_revision_id',sr.id,
   'question_count',br.question_count,'effective_from',r.effective_from,'published_at',r.published_at,'is_current',coalesce(r.id=current_release.id,false),
   'state',CASE WHEN r.effective_from>(now() AT TIME ZONE 'Europe/Moscow')::date THEN 'scheduled' WHEN r.id=current_release.id THEN 'current' ELSE 'archived' END,
   'source_url',coalesce(sr.metadata->>'source_page_url',s.page_url),'document_url',sr.document_url) ORDER BY r.effective_from DESC,r.published_at DESC,r.id),'[]') INTO v_archived
  FROM rtn_private.releases r JOIN rtn_private.key_sets k ON k.id=r.key_set_id JOIN rtn_private.bank_revisions br ON br.id=k.bank_revision_id
  JOIN rtn_private.source_revisions sr ON sr.id=br.source_revision_id JOIN rtn_private.banks b ON b.id=r.bank_id JOIN rtn_private.sources s ON s.id=b.source_id
  LEFT JOIN LATERAL(SELECT id FROM rtn_private.releases x WHERE x.bank_id=b.id AND x.effective_from<=(now() AT TIME ZONE 'Europe/Moscow')::date ORDER BY x.effective_from DESC,x.published_at DESC,x.id DESC LIMIT 1)current_release ON true;
 END IF;
 IF can_students THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'user_id',p.user_id,'full_name',p.full_name,'group_id',p.student_group_id,
   'group_ids',coalesce((SELECT jsonb_agg(DISTINCT m.group_id ORDER BY m.group_id) FROM public.student_group_memberships_effective m
     WHERE m.organization_id=p_organization_id AND m.user_id=p.user_id AND m.group_id IS NOT NULL),
     CASE WHEN p.student_group_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(p.student_group_id) END)) ORDER BY p.full_name,p.id),'[]') INTO v_students
   FROM public.profiles p WHERE p.organization_id=p_organization_id AND p.archived_at IS NULL AND p.blocked_at IS NULL
    AND public.is_student_profile(p.user_id,p_organization_id) AND NOT EXISTS(SELECT 1 FROM public.account_deletion_revocations d WHERE d.user_id=p.user_id);
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.name,g.id),'[]') INTO v_groups FROM public.student_groups g WHERE g.organization_id=p_organization_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'bank_id',a.bank_id,'student_id',a.student_id,'student_name',p.full_name,'group_id',a.group_id,'status',a.status,'assigned_at',a.assigned_at) ORDER BY a.assigned_at DESC),'[]') INTO v_assignments
   FROM rtn_private.assignments a JOIN public.profiles p ON p.id=a.student_id WHERE a.organization_id=p_organization_id;
  SELECT coalesce(jsonb_agg(x.payload ORDER BY x.started_at DESC),'[]') INTO v_results FROM(
   SELECT t.started_at,jsonb_build_object('attempt_id',t.id,'assignment_id',a.id,'bank_id',a.bank_id,'title',t.title_snapshot,'student_id',a.student_id,'student_name',p.full_name,'release_id',t.release_id,'status',t.status,'score',t.score,'correct',t.correct,'total',t.total,'passed',t.passed,'started_at',t.started_at,'submitted_at',t.submitted_at)payload
   FROM rtn_private.attempts t JOIN rtn_private.assignments a ON a.id=t.assignment_id JOIN public.profiles p ON p.id=a.student_id
   WHERE t.organization_id=p_organization_id ORDER BY t.started_at DESC LIMIT 200)x;
 END IF;
 RETURN jsonb_build_object('access',jsonb_build_object('allowed',allowed,'reason',CASE WHEN allowed THEN 'included'
    WHEN EXISTS(SELECT 1 FROM rtn_private.rollout_state WHERE stage='pilot') THEN 'pilot_not_enabled' ELSE 'active_platform_access_required' END,
  'rollout_stage',(SELECT stage FROM rtn_private.rollout_state WHERE id=1),
  'can_manage',can_manage,'can_assign',can_manage AND public.can_access_organization(p_organization_id,'students.write'),'can_view_results',can_students,
  'pilot',EXISTS(SELECT 1 FROM rtn_private.pilot_grants WHERE organization_id=p_organization_id),
  'pilot_kind',CASE WHEN p_organization_id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b'::uuid THEN 'technoservice'
    WHEN EXISTS(SELECT 1 FROM rtn_private.pilot_grants WHERE organization_id=p_organization_id) THEN 'technical_qa' ELSE NULL END),
  'banks',v_banks,'settings',v_settings,'checks',v_checks,'students',v_students,'groups',v_groups,'assignments',v_assignments,'results',v_results,'archived_releases',v_archived);
END;$function$;
ALTER FUNCTION public.get_rtn_workspace(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_rtn_workspace(uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.get_rtn_workspace(uuid) TO postgres;
GRANT EXECUTE ON FUNCTION public.get_rtn_workspace(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.record_rtn_material_open(p_assignment_id uuid, p_release_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN RETURN jsonb_build_object('recorded',rtn_private.record_activity(p_assignment_id,NULL,p_release_id,'materials_open'),'extra_charge',0);END;$function$;
ALTER FUNCTION public.record_rtn_material_open(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_rtn_material_open(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.record_rtn_material_open(uuid,uuid) TO postgres;
GRANT EXECUTE ON FUNCTION public.record_rtn_material_open(uuid,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.save_rtn_attempt_draft(p_attempt_id uuid, p_answers jsonb, p_expected_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t rtn_private.attempts;d rtn_private.attempt_drafts;BEGIN
 IF p_expected_revision IS NULL OR p_expected_revision<0 THEN RAISE EXCEPTION 'rtn_invalid_draft_revision' USING ERRCODE='22023';END IF;
 SELECT * INTO t FROM rtn_private.attempts WHERE id=p_attempt_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_attempt_not_found' USING ERRCODE='P0002';END IF;
 PERFORM rtn_private.assert_learner_assignment(t.assignment_id);
 -- Same subject -> organization -> attempt order as quota and privacy erasure.
 PERFORM pg_advisory_xact_lock(hashtextextended(t.student_user_id::text,42007));
 PERFORM pg_advisory_xact_lock(hashtextextended(t.organization_id::text,42));
 PERFORM rtn_private.assert_learner_assignment(t.assignment_id);
 SELECT * INTO STRICT t FROM rtn_private.attempts WHERE id=p_attempt_id FOR UPDATE;
 SELECT * INTO d FROM rtn_private.attempt_drafts WHERE attempt_id=t.id;
 IF t.status='submitted' THEN
  RETURN jsonb_build_object('attempt_id',t.id,'status',t.status,'revision',coalesce(d.revision,0),'answers',t.answers,'saved_at',t.submitted_at,'replayed',true);
 END IF;
 IF NOT rtn_private.valid_partial_answers(t.question_snapshot,p_answers) THEN RAISE EXCEPTION 'rtn_invalid_partial_answers' USING ERRCODE='22023';END IF;
 -- Exact retry is a no-op even if the response to the previous save was lost.
 IF coalesce(d.answers,'{}')=p_answers THEN
  RETURN jsonb_build_object('attempt_id',t.id,'status',t.status,'revision',coalesce(d.revision,0),'answers',p_answers,'saved_at',d.saved_at,'replayed',true);
 END IF;
 IF p_expected_revision<>coalesce(d.revision,0) THEN RAISE EXCEPTION 'rtn_draft_revision_conflict' USING ERRCODE='40001';END IF;
 INSERT INTO rtn_private.attempt_drafts(attempt_id,answers,revision,saved_at) VALUES(t.id,p_answers,coalesce(d.revision,0)+1,now())
 ON CONFLICT(attempt_id) DO UPDATE SET answers=excluded.answers,revision=excluded.revision,saved_at=excluded.saved_at RETURNING * INTO d;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_answers)e WHERE jsonb_array_length(e.value)>0) THEN
  PERFORM rtn_private.record_activity(t.assignment_id,t.id,t.release_id,'attempt_answer');
 END IF;
 RETURN jsonb_build_object('attempt_id',t.id,'status',t.status,'revision',d.revision,'answers',d.answers,'saved_at',d.saved_at,'replayed',false);
END;$function$;
ALTER FUNCTION public.save_rtn_attempt_draft(uuid,jsonb,bigint) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_rtn_attempt_draft(uuid,jsonb,bigint) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.save_rtn_attempt_draft(uuid,jsonb,bigint) TO postgres;
GRANT EXECUTE ON FUNCTION public.save_rtn_attempt_draft(uuid,jsonb,bigint) TO authenticated;
CREATE OR REPLACE FUNCTION public.start_rtn_attempt(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE a rtn_private.assignments;t rtn_private.attempts;r rtn_private.releases;k rtn_private.key_sets;BEGIN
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
ALTER FUNCTION public.start_rtn_attempt(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.start_rtn_attempt(uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.start_rtn_attempt(uuid) TO postgres;
GRANT EXECUTE ON FUNCTION public.start_rtn_attempt(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.submit_rtn_attempt(p_attempt_id uuid, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE t rtn_private.attempts;a rtn_private.assignments;q jsonb;given text[];expected text[];valid_ids text[];v_correct integer:=0;answer_key text;BEGIN
 SELECT * INTO t FROM rtn_private.attempts WHERE id=p_attempt_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_attempt_not_found' USING ERRCODE='P0002';END IF;
 a:=rtn_private.assert_learner_assignment(t.assignment_id);
 PERFORM pg_advisory_xact_lock(hashtextextended(a.student_user_id::text,42007));
 PERFORM pg_advisory_xact_lock(hashtextextended(a.organization_id::text,42));
 SELECT * INTO STRICT t FROM rtn_private.attempts WHERE id=p_attempt_id FOR UPDATE;
 a:=rtn_private.assert_learner_assignment(t.assignment_id);
 IF t.status='submitted' THEN
  IF t.answers IS DISTINCT FROM p_answers THEN RAISE EXCEPTION 'rtn_submission_conflict' USING ERRCODE='40001';END IF;
 ELSE
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text)>1048576 THEN RAISE EXCEPTION 'rtn_invalid_answers' USING ERRCODE='22023';END IF;
  FOR answer_key IN SELECT jsonb_object_keys(p_answers) LOOP
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(t.key_snapshot)qq WHERE qq->>'id'=answer_key) THEN RAISE EXCEPTION 'rtn_unknown_question' USING ERRCODE='22023';END IF;
  END LOOP;
  FOR q IN SELECT value FROM jsonb_array_elements(t.key_snapshot) LOOP
   IF jsonb_typeof(p_answers->(q->>'id')) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'rtn_all_answers_required' USING ERRCODE='22023';END IF;
   SELECT array_agg(value ORDER BY value) INTO given FROM jsonb_array_elements_text(p_answers->(q->>'id'));
   SELECT array_agg(value ORDER BY value) INTO expected FROM jsonb_array_elements_text(q->'correct_option_ids');
   SELECT array_agg(o->>'id') INTO valid_ids FROM jsonb_array_elements(q->'options')o;
   IF coalesce(cardinality(given),0)=0 OR NOT given<@valid_ids OR cardinality(given)<>(SELECT count(DISTINCT x) FROM unnest(given)x)
   THEN RAISE EXCEPTION 'rtn_invalid_answer_option' USING ERRCODE='22023';END IF;
   IF given=expected THEN v_correct:=v_correct+1;END IF;
  END LOOP;
  IF v_correct=t.total THEN PERFORM rtn_private.reserve_monthly_completion(a.id,t.id);END IF;
  UPDATE rtn_private.attempts SET status='submitted',submitted_at=now(),answers=p_answers,correct=v_correct,
   score=round(100.0*v_correct/total,2),passed=(v_correct=total) WHERE id=t.id RETURNING * INTO t;
  UPDATE rtn_private.assignments SET status='completed' WHERE id=a.id;
  PERFORM rtn_private.record_activity(a.id,t.id,t.release_id,'attempt_submit');
 END IF;
 RETURN jsonb_build_object('attempt_id',t.id,'release_id',t.release_id,'status',t.status,'score',t.score,'total',t.total,'correct',t.correct,'passed',t.passed,'submitted_at',t.submitted_at);
END;$function$;
ALTER FUNCTION public.submit_rtn_attempt(uuid,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.submit_rtn_attempt(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.submit_rtn_attempt(uuid,jsonb) TO postgres;
GRANT EXECUTE ON FUNCTION public.submit_rtn_attempt(uuid,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION rtn_private.assert_bank_normative_current(p_bank uuid, p_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE key_set uuid;BEGIN
 -- Select the latest applicable edition FIRST. Filtering by freshness here
 -- would silently fall back to an older edition, which is forbidden.
 SELECT key_set_id INTO key_set FROM rtn_private.releases WHERE bank_id=p_bank AND effective_from<=(p_at AT TIME ZONE 'Europe/Moscow')::date
  ORDER BY effective_from DESC,published_at DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'rtn_released_bank_required' USING ERRCODE='22023';END IF;
 PERFORM rtn_private.assert_normative_current(key_set,p_at);
END;$function$;
ALTER FUNCTION rtn_private.assert_bank_normative_current(uuid,timestamp with time zone) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.assert_bank_normative_current(uuid,timestamp with time zone) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.assert_bank_normative_current(uuid,timestamp with time zone) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.assert_entitled(p_org uuid, p_bank uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN IF NOT rtn_private.entitled(p_org,p_bank) THEN RAISE EXCEPTION 'rtn_active_platform_access_required' USING ERRCODE='42501';END IF;END;$function$;
ALTER FUNCTION rtn_private.assert_entitled(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.assert_entitled(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.assert_entitled(uuid,uuid) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.assert_normative_current(p_key_set uuid, p_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE cutoff timestamptz;editorial date;BEGIN
 SELECT normative_cutoff_at,editorial_review_before INTO cutoff,editorial FROM rtn_private.key_sets WHERE id=p_key_set;
 IF NOT FOUND OR NOT rtn_private.normative_current(p_key_set,p_at) THEN
  RAISE EXCEPTION 'rtn_normative_review_required' USING ERRCODE='22023',DETAIL=coalesce(rtn_private.review_policy_status(p_key_set,p_at)->>'admission_reason','not_reviewed');
 END IF;
END;$function$;
ALTER FUNCTION rtn_private.assert_normative_current(uuid,timestamp with time zone) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.assert_normative_current(uuid,timestamp with time zone) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.assert_normative_current(uuid,timestamp with time zone) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.assert_staff(p_org uuid, p_permission text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 IF NOT rtn_private.actor_allowed() OR NOT coalesce(public.can_access_organization(p_org,p_permission),false)
  OR EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=auth.uid() AND p.organization_id=p_org AND(p.archived_at IS NOT NULL OR p.blocked_at IS NOT NULL))
 THEN RAISE EXCEPTION 'rtn_organization_permission_required' USING ERRCODE='42501';END IF;
END;$function$;
ALTER FUNCTION rtn_private.assert_staff(uuid,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.assert_staff(uuid,text) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.assert_staff(uuid,text) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.editorial_deadline(p_module jsonb, p_reviewed_at timestamp with time zone)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
END;$function$;
ALTER FUNCTION rtn_private.editorial_deadline(jsonb,timestamp with time zone) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.editorial_deadline(jsonb,timestamp with time zone) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.editorial_deadline(jsonb,timestamp with time zone) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.normative_bounds(p_module jsonb, p_questions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
END;$function$;
ALTER FUNCTION rtn_private.normative_bounds(jsonb,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.normative_bounds(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.normative_bounds(jsonb,jsonb) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.valid_materials(p_materials jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE m jsonb;ids text[]:=ARRAY[]::text[];BEGIN
 IF jsonb_typeof(p_materials) IS DISTINCT FROM 'array' OR jsonb_array_length(p_materials) NOT BETWEEN 1 AND 100 OR octet_length(p_materials::text)>2097152 THEN RETURN false;END IF;
 FOR m IN SELECT value FROM jsonb_array_elements(p_materials) LOOP
  IF nullif(btrim(m->>'id'),'') IS NULL OR length(m->>'id')>160 OR m->>'id'=ANY(ids)
   OR length(coalesce(m->>'title','')) NOT BETWEEN 1 AND 1000 OR length(coalesce(m->>'body','')) NOT BETWEEN 1 AND 60000
   OR jsonb_typeof(m->'source_refs') IS DISTINCT FROM 'array' OR jsonb_array_length(m->'source_refs') NOT BETWEEN 1 AND 20
  THEN RETURN false;END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(m->'source_refs')r WHERE length(coalesce(r->>'citation','')) NOT BETWEEN 1 AND 4000
   OR(coalesce(r->>'url','') !~ '^https://' AND coalesce(r->>'url','') !~ '^http://(publication\.|actual\.)?pravo\.gov\.ru/')) THEN RETURN false;END IF;
  ids:=array_append(ids,m->>'id');
 END LOOP;RETURN true;
END;$function$;
ALTER FUNCTION rtn_private.valid_materials(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.valid_materials(jsonb) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.valid_materials(jsonb) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.valid_reviewed_question_annotations(p_question jsonb, p_source_question jsonb, p_source_sha text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
END;$function$;
ALTER FUNCTION rtn_private.valid_reviewed_question_annotations(jsonb,jsonb,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.valid_reviewed_question_annotations(jsonb,jsonb,text) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.valid_reviewed_question_annotations(jsonb,jsonb,text) TO postgres;
CREATE OR REPLACE FUNCTION public.complete_own_course_enrollment_at_epoch(p_enrollment_id uuid, p_expected_epoch text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$ SELECT public.lpr_complete_own_course_enrollment(p_enrollment_id,p_expected_epoch,false);$function$;
ALTER FUNCTION public.complete_own_course_enrollment_at_epoch(uuid,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.complete_own_course_enrollment_at_epoch(uuid,text) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.complete_own_course_enrollment_at_epoch(uuid,text) TO postgres;
GRANT EXECUTE ON FUNCTION public.complete_own_course_enrollment_at_epoch(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_own_course_enrollment_at_epoch(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_own_course_enrollment_at_epoch(uuid,text) TO sandbox_exec_atxwvjxbqjgkbjlhsdch;
CREATE OR REPLACE FUNCTION public.lpr_lock_own_enrollment(p_enrollment_id uuid, p_expected text, p_legacy boolean DEFAULT false)
 RETURNS enrollments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE e public.enrollments;initial_course uuid;
BEGIN
 IF auth.uid() IS NULL OR public.account_deletion_access_allowed() IS NOT TRUE
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid() AND blocked_at IS NULL)
  THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 -- Same subject fence as the existing account-deletion write guard; before the enrollment/LP locks.
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,42007));
 SELECT course_id INTO initial_course FROM public.enrollments WHERE id=p_enrollment_id AND user_id=auth.uid();
 IF initial_course=ANY(ARRAY['7630559a-6caf-42e7-97f9-1cd0e4598c39','7e5bc4e6-0629-4186-9745-a821cbe7255a']::uuid[])
  THEN PERFORM pg_advisory_xact_lock(7630559,178);END IF;
 SELECT * INTO e FROM public.enrollments WHERE id=p_enrollment_id AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'enrollment_not_found' USING ERRCODE='P0002';END IF;
 IF e.course_id IS DISTINCT FROM initial_course THEN RAISE EXCEPTION 'enrollment changed' USING ERRCODE='40001';END IF;
 IF NOT public.can_access_course_as_learner(e.course_id) OR public.uc_enrollment_is_withdrawn(e.id)
  THEN RAISE EXCEPTION 'retained_enrollment_learning_denied' USING ERRCODE='42501';END IF;
 PERFORM public.lpr_assert_epoch(e.learning_progress_epoch,e.learning_progress_reset_at,p_expected,p_legacy);
 RETURN e;
END;$function$;
ALTER FUNCTION public.lpr_lock_own_enrollment(uuid,text,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.lpr_lock_own_enrollment(uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.lpr_lock_own_enrollment(uuid,text,boolean) TO postgres;
GRANT EXECUTE ON FUNCTION public.lpr_lock_own_enrollment(uuid,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.lpr_lock_own_enrollment(uuid,text,boolean) TO sandbox_exec_atxwvjxbqjgkbjlhsdch;
CREATE OR REPLACE FUNCTION public.lpr_start_test_attempt(p_lesson_id uuid, p_request_id uuid, p_expected_epoch text, p_legacy boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  e public.enrollments;
  v_session uuid;
  v_limits jsonb;
  v_questions jsonb;
  v_count integer;
  v_passing integer;
  v_show boolean;
  v_photo_required boolean;
  v_photo_id uuid;
  v_started_at timestamptz;
BEGIN
  e:=public.lpr_lock_own_lesson(p_lesson_id,p_expected_epoch,p_legacy);
  PERFORM public._assert_test_learner_access(p_lesson_id);
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'request_id is required' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_lesson_id::text, 0));
  PERFORM 1 FROM public.enrollments enr JOIN public.lessons l ON l.course_id = enr.course_id
    WHERE l.id = p_lesson_id AND enr.user_id = v_user FOR UPDATE OF enr;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrollment is not available' USING ERRCODE = '42501'; END IF;
  PERFORM public._assert_test_learner_access(p_lesson_id);
  IF public._test_manual_credit(p_lesson_id) IS NOT NULL THEN
    RAISE EXCEPTION 'Course already credited by the organization' USING ERRCODE = 'P0001';
  END IF;
  SELECT session_id INTO v_session FROM public.test_attempt_start_requests
    WHERE user_id = v_user AND lesson_id = p_lesson_id AND request_id = p_request_id;
  IF v_session IS NOT NULL THEN
    IF e.learning_progress_reset_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.test_attempt_sessions ss WHERE ss.id=v_session AND ss.started_at>=e.learning_progress_reset_at)
     THEN PERFORM public.lpr_reset_error(e.learning_progress_epoch,e.learning_progress_reset_at);END IF;
    RETURN public._test_session_payload(v_session)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
  END IF;
  -- A second tab or a network retry resumes the same attempt, including across midnight.
  SELECT id INTO v_session FROM public.test_attempt_sessions
    WHERE user_id = v_user AND lesson_id = p_lesson_id AND status = 'in_progress'
      AND(e.learning_progress_reset_at IS NULL OR started_at>=e.learning_progress_reset_at);
  IF v_session IS NOT NULL THEN
    INSERT INTO public.test_attempt_start_requests(user_id, lesson_id, request_id, session_id)
      VALUES (v_user, p_lesson_id, p_request_id, v_session);
    RETURN public._test_session_payload(v_session)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
  END IF;
  v_limits := public._test_attempt_limits(p_lesson_id, v_user);
  IF (v_limits->>'maxAttempts')::integer > 0
    AND (v_limits->>'attemptsUsed')::integer >= (v_limits->>'maxAttempts')::integer THEN
    RAISE EXCEPTION 'Attempts exhausted' USING ERRCODE = 'P0001', DETAIL = v_limits::text;
  END IF;
  IF (v_limits->>'maxAttemptsPerDay')::integer > 0
    AND (v_limits->>'attemptsUsedToday')::integer >= (v_limits->>'maxAttemptsPerDay')::integer THEN
    RAISE EXCEPTION 'Daily attempts exhausted' USING ERRCODE = 'P0001', DETAIL = v_limits::text;
  END IF;
  SELECT test_questions_to_show, test_passing_score, test_show_answers
    INTO v_count, v_passing, v_show FROM public.lessons WHERE id = p_lesson_id;
  -- Validate every candidate before sampling: malformed content must not randomly
  -- consume a quota slot or silently disappear from the configured question bank.
  WITH normalized AS MATERIALIZED (
    SELECT tq.id, tq.lesson_id, tq.question,
      public._test_normalize_options(tq.options, tq.correct_answer) AS options,
      tq.order_index, tq.correct_answer, tq.explanation, tq.image_url, tq.is_bank_question
    FROM public.test_questions tq WHERE tq.lesson_id = p_lesson_id
  )
  SELECT jsonb_agg(to_jsonb(q) ORDER BY q.position) INTO v_questions FROM (
    SELECT tq.*, row_number() OVER () AS position
    FROM (SELECT * FROM normalized ORDER BY random()
      LIMIT CASE WHEN v_count > 0 THEN v_count ELSE NULL END) tq
  ) q;
  IF v_questions IS NULL OR jsonb_array_length(v_questions) = 0 THEN
    RAISE EXCEPTION 'No test questions available' USING ERRCODE = '22023';
  END IF;
  -- Use one reservation timestamp for expiry and the session. Crossing the
  -- expiry boundary between SELECT and INSERT must not consume an invalid slot.
  v_started_at := clock_timestamp();
  v_photo_required := public._final_test_photo_required(p_lesson_id);
  IF v_photo_required THEN
    SELECT c.id INTO v_photo_id FROM public.final_test_photo_challenges c
      JOIN public.enrollments enr ON enr.id = c.enrollment_id AND enr.user_id = v_user AND enr.course_id = c.course_id
      WHERE c.user_id = v_user AND c.lesson_id = p_lesson_id AND c.request_id = p_request_id
        AND c.completed_at IS NOT NULL AND c.expires_at > v_started_at AND c.session_id IS NULL
        AND public._final_test_photo_object_valid(c.id)
      FOR UPDATE OF c;
    IF v_photo_id IS NULL THEN
      RAISE EXCEPTION 'Final test photo required' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  INSERT INTO public.test_attempt_sessions(user_id, lesson_id, request_id, started_at, questions_snapshot, passing_score, show_answers, requires_final_test_photo)
    VALUES (v_user, p_lesson_id, p_request_id, v_started_at, v_questions, coalesce(v_passing, 60), v_show, v_photo_required)
    RETURNING id INTO v_session;
  IF v_photo_id IS NOT NULL THEN
    UPDATE public.final_test_photo_challenges SET session_id = v_session WHERE id = v_photo_id;
  END IF;
  INSERT INTO public.test_attempt_start_requests(user_id, lesson_id, request_id, session_id)
    VALUES (v_user, p_lesson_id, p_request_id, v_session);
  RETURN public._test_session_payload(v_session)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
END;
$function$;
ALTER FUNCTION public.lpr_start_test_attempt(uuid,uuid,text,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.lpr_start_test_attempt(uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.lpr_start_test_attempt(uuid,uuid,text,boolean) TO postgres;
GRANT EXECUTE ON FUNCTION public.lpr_start_test_attempt(uuid,uuid,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.lpr_start_test_attempt(uuid,uuid,text,boolean) TO sandbox_exec_atxwvjxbqjgkbjlhsdch;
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
  IF v_passed THEN
    INSERT INTO public.lesson_progress(user_id, lesson_id, completed, completed_at)
      VALUES (s.user_id, s.lesson_id, true, v_completed)
    ON CONFLICT (user_id, lesson_id) DO UPDATE SET completed = true,
      completed_at = coalesce(public.lesson_progress.completed_at, EXCLUDED.completed_at);
  END IF;
  RETURN public._test_grade_payload(s.id)||jsonb_build_object('learning_progress_epoch',e.learning_progress_epoch::text,'learning_progress_reset_at',e.learning_progress_reset_at);
END;
$function$;
ALTER FUNCTION public.lpr_submit_test_attempt(uuid,jsonb,text,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.lpr_submit_test_attempt(uuid,jsonb,text,boolean) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.lpr_submit_test_attempt(uuid,jsonb,text,boolean) TO postgres;
GRANT EXECUTE ON FUNCTION public.lpr_submit_test_attempt(uuid,jsonb,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.lpr_submit_test_attempt(uuid,jsonb,text,boolean) TO sandbox_exec_atxwvjxbqjgkbjlhsdch;
CREATE OR REPLACE FUNCTION public.reset_course_learning_progress(p_enrollment_id uuid, p_organization_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE e public.enrollments;org uuid;target uuid;initial_course uuid;who uuid;rows_before jsonb;at_time timestamptz;
BEGIN
 IF auth.uid()IS NULL OR public.account_deletion_access_allowed()IS NOT TRUE
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid()AND blocked_at IS NULL)
  THEN RAISE EXCEPTION 'unauthenticated' USING ERRCODE='42501';END IF;
 SELECT user_id,course_id INTO target,initial_course FROM public.enrollments WHERE id=p_enrollment_id;
 IF target IS NULL THEN RAISE EXCEPTION 'enrollment not found' USING ERRCODE='P0002';END IF;
 FOR who IN SELECT DISTINCT v FROM unnest(ARRAY[target,auth.uid()])v ORDER BY v LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(who::text,42007));
 END LOOP;
 IF initial_course=ANY(ARRAY['7630559a-6caf-42e7-97f9-1cd0e4598c39','7e5bc4e6-0629-4186-9745-a821cbe7255a']::uuid[])
  THEN PERFORM pg_advisory_xact_lock(7630559,178);END IF;
 SELECT * INTO e FROM public.enrollments WHERE id=p_enrollment_id FOR UPDATE;
 IF NOT FOUND OR e.user_id<>target OR e.course_id IS DISTINCT FROM initial_course THEN RAISE EXCEPTION 'enrollment changed' USING ERRCODE='40001';END IF;
 SELECT organization_id INTO org FROM public.courses WHERE id=e.course_id;
 IF p_organization_id IS NULL OR org IS DISTINCT FROM p_organization_id
  OR NOT public.can_access_course(e.course_id,'students.write')THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM public.platform_course_learning_policies WHERE course_id=e.course_id)
  OR EXISTS(SELECT 1 FROM public.platform_course_learning_bindings WHERE enrollment_id=e.id)
  THEN RAISE EXCEPTION 'PLP_EXPLICIT_RESET_REQUIRED' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM public.account_deletion_revocations WHERE user_id=e.user_id)
  OR public.uc_enrollment_is_withdrawn(e.id)THEN RAISE EXCEPTION 'retained_enrollment_learning_denied' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(lp)ORDER BY lp.lesson_id),'[]'::jsonb)INTO rows_before
 FROM public.lesson_progress lp JOIN public.lessons l ON l.id=lp.lesson_id
 WHERE lp.user_id=e.user_id AND l.course_id=e.course_id;
 at_time:=clock_timestamp();
 INSERT INTO public.course_learning_progress_resets(enrollment_id,organization_id,user_id,course_id,actor_id,
 previous_epoch,learning_progress_epoch,reset_at,before_enrollment,lesson_progress_snapshot)
 VALUES(e.id,org,e.user_id,e.course_id,auth.uid(),e.learning_progress_epoch,e.learning_progress_epoch+1,at_time,to_jsonb(e),rows_before);
 DELETE FROM public.lesson_progress lp USING public.lessons l
 WHERE lp.lesson_id=l.id AND l.course_id=e.course_id AND lp.user_id=e.user_id;
 -- Existing PLP/retention/CSZ guards are NOT disabled or bypassed. Any denial rolls back this whole reset.
 UPDATE public.enrollments SET progress=0,status='active',completed_at=NULL,
 learning_progress_epoch=e.learning_progress_epoch+1,learning_progress_reset_at=at_time WHERE id=e.id;
 -- Preserve old credit records, revoke any current one even if status was already active.
 UPDATE public.course_manual_credits SET revoked_at=at_time,revoked_by=auth.uid()
 WHERE enrollment_id=e.id AND revoked_at IS NULL;
 RETURN jsonb_build_object('enrollmentId',e.id,'reset',true,'learning_progress_epoch',(e.learning_progress_epoch+1)::text,
 'learning_progress_reset_at',at_time);
END;$function$;
ALTER FUNCTION public.reset_course_learning_progress(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reset_course_learning_progress(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.reset_course_learning_progress(uuid,uuid) TO postgres;
GRANT EXECUTE ON FUNCTION public.reset_course_learning_progress(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reset_course_learning_progress(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.reset_course_learning_progress(uuid,uuid) TO sandbox_exec_atxwvjxbqjgkbjlhsdch;
CREATE OR REPLACE FUNCTION public.save_own_lesson_progress(p_enrollment_id uuid, p_lesson_id uuid, p_expected_epoch text, p_completed boolean DEFAULT NULL::boolean, p_video_position real DEFAULT NULL::real, p_video_duration real DEFAULT NULL::real, p_seconds integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE e public.enrollments;l public.lessons;old_lp public.lesson_progress;total integer;done integer;floor_progress integer;
BEGIN
 e:=public.lpr_lock_own_enrollment(p_enrollment_id,p_expected_epoch,false);
 SELECT * INTO l FROM public.lessons WHERE id=p_lesson_id AND course_id=e.course_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'lesson_not_in_enrollment' USING ERRCODE='42501';END IF;
 IF p_seconds IS NOT NULL AND(p_seconds<0 OR p_seconds>86400)
  OR p_video_position IS NOT NULL AND NOT(p_video_position>=0 AND p_video_position<=604800)
  OR p_video_duration IS NOT NULL AND NOT(p_video_duration>=0 AND p_video_duration<=604800)
  THEN RAISE EXCEPTION 'invalid_progress_payload' USING ERRCODE='22023';END IF;
 SELECT * INTO old_lp FROM public.lesson_progress WHERE user_id=e.user_id AND lesson_id=p_lesson_id;
 IF p_completed IS FALSE AND old_lp.completed THEN RAISE EXCEPTION 'explicit_staff_reset_required' USING ERRCODE='42501';END IF;
 IF p_completed IS TRUE AND e.learning_progress_epoch>0
  AND NOT EXISTS(SELECT 1 FROM public.course_manual_credits WHERE enrollment_id=e.id AND revoked_at IS NULL)THEN
  IF(l.type='test' AND NOT public.lpr_current_test_passed(e.user_id,l.id,e.learning_progress_reset_at))
   OR(l.type='homework' AND NOT public.lpr_current_homework_approved(e.user_id,l.id,e.course_id,e.learning_progress_epoch))
   THEN RAISE EXCEPTION 'current_learning_evidence_required' USING ERRCODE='23514';END IF;
 END IF;
 INSERT INTO public.lesson_progress(user_id,lesson_id,completed,completed_at,time_spent,video_position,video_duration)
 VALUES(e.user_id,l.id,coalesce(p_completed,false),CASE WHEN p_completed IS TRUE THEN clock_timestamp()END,
 coalesce(p_seconds,0),coalesce(p_video_position,0),coalesce(p_video_duration,0))
 ON CONFLICT(user_id,lesson_id)DO UPDATE SET
 completed=coalesce(p_completed,lesson_progress.completed),
 completed_at=CASE WHEN p_completed IS TRUE THEN coalesce(lesson_progress.completed_at,EXCLUDED.completed_at)ELSE lesson_progress.completed_at END,
 time_spent=coalesce(lesson_progress.time_spent,0)+coalesce(p_seconds,0),
 video_position=coalesce(p_video_position,lesson_progress.video_position),
 video_duration=coalesce(p_video_duration,lesson_progress.video_duration);
 SELECT count(*),count(*)FILTER(WHERE p.completed)INTO total,done FROM public.lessons x
 LEFT JOIN public.lesson_progress p ON p.lesson_id=x.id AND p.user_id=e.user_id WHERE x.course_id=e.course_id;
 floor_progress:=CASE WHEN total=0 THEN 0 ELSE(done*100)/total END;
 UPDATE public.enrollments SET progress=greatest(progress,floor_progress),
 time_spent=coalesce(time_spent,0)+coalesce(p_seconds,0)WHERE id=e.id;
 RETURN public.lpr_snapshot(e.id);
END;$function$;
ALTER FUNCTION public.save_own_lesson_progress(uuid,uuid,text,boolean,real,real,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_own_lesson_progress(uuid,uuid,text,boolean,real,real,integer) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.save_own_lesson_progress(uuid,uuid,text,boolean,real,real,integer) TO postgres;
GRANT EXECUTE ON FUNCTION public.save_own_lesson_progress(uuid,uuid,text,boolean,real,real,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_own_lesson_progress(uuid,uuid,text,boolean,real,real,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_own_lesson_progress(uuid,uuid,text,boolean,real,real,integer) TO sandbox_exec_atxwvjxbqjgkbjlhsdch;
CREATE OR REPLACE FUNCTION public.start_test_attempt(p_lesson_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$ SELECT public.lpr_start_test_attempt(p_lesson_id,p_request_id,NULL,true);$function$;
ALTER FUNCTION public.start_test_attempt(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.start_test_attempt(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.start_test_attempt(uuid,uuid) TO postgres;
GRANT EXECUTE ON FUNCTION public.start_test_attempt(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_test_attempt(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.start_test_attempt(uuid,uuid) TO sandbox_exec_atxwvjxbqjgkbjlhsdch;
CREATE OR REPLACE FUNCTION public.submit_test_attempt(p_attempt_id uuid, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$ SELECT public.lpr_submit_test_attempt(p_attempt_id,p_answers,NULL,true);$function$;
ALTER FUNCTION public.submit_test_attempt(uuid,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.submit_test_attempt(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.submit_test_attempt(uuid,jsonb) TO postgres;
GRANT EXECUTE ON FUNCTION public.submit_test_attempt(uuid,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_test_attempt(uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_test_attempt(uuid,jsonb) TO sandbox_exec_atxwvjxbqjgkbjlhsdch;
CREATE OR REPLACE FUNCTION public.uc_enrollment_is_withdrawn(p_enrollment uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT EXISTS(SELECT 1 FROM public.uc_enrollment_withdrawal_states s WHERE s.enrollment_id=p_enrollment AND NOT s.redacted)
 OR EXISTS(SELECT 1 FROM public.uc_course_assignment_removal_events e WHERE e.enrollment_id=p_enrollment AND e.state='cancelled'AND NOT EXISTS(SELECT 1 FROM public.uc_course_assignment_removal_events later WHERE later.enrollment_id=e.enrollment_id AND later.revision>e.revision))
$function$;
ALTER FUNCTION public.uc_enrollment_is_withdrawn(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.uc_enrollment_is_withdrawn(uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION public.uc_enrollment_is_withdrawn(uuid) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.erasure_allowed(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT coalesce(p_user IS NOT NULL AND auth.role()='service_role'
 AND current_setting('sintagma.account_deletion_erase_user',true)=p_user::text
 AND EXISTS(SELECT 1 FROM public.account_deletion_revocations r WHERE r.user_id=p_user)
 AND EXISTS(SELECT 1 FROM rtn_private.erasure_contexts c JOIN public.account_deletion_jobs j ON j.id=c.request_id
  WHERE c.backend_pid=pg_backend_pid() AND c.transaction_id=txid_current() AND c.subject_user_id=p_user
   AND j.user_id=p_user AND j.state='cleanup_pending' AND j.consent_version='full-personal-data-v1'),false)
$function$;
ALTER FUNCTION rtn_private.erasure_allowed(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.erasure_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.erasure_allowed(uuid) TO postgres;
CREATE OR REPLACE FUNCTION rtn_private.reserve_monthly_completion(p_assignment uuid, p_attempt uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE a rtn_private.assignments;m date:=date_trunc('month',statement_timestamp() AT TIME ZONE 'Europe/Moscow')::date;l record;n integer;BEGIN
 SELECT * INTO STRICT a FROM rtn_private.assignments WHERE id=p_assignment;
 PERFORM pg_advisory_xact_lock(hashtextextended(a.student_user_id::text,42007));
 PERFORM pg_advisory_xact_lock(hashtextextended(a.organization_id::text,42));
 SELECT * INTO l FROM public._organization_monthly_course_limits(a.organization_id);
 INSERT INTO public.organization_monthly_course_usage(organization_id,month_start) VALUES(a.organization_id,m) ON CONFLICT DO NOTHING;
 SELECT completed_trainings INTO n FROM public.organization_monthly_course_usage WHERE organization_id=a.organization_id AND month_start=m FOR UPDATE;
 IF EXISTS(SELECT 1 FROM rtn_private.monthly_completions WHERE organization_id=a.organization_id AND month_start=m AND assignment_id=a.id) THEN RETURN false;END IF;
 IF l.max_trainings<>-1 AND n>=l.max_trainings THEN RAISE EXCEPTION USING ERRCODE='P0001',
  MESSAGE='Достигнут месячный лимит завершённых обучений. Обратитесь к администратору организации.',DETAIL='TRAINING_COMPLETION_LIMIT_EXCEEDED';END IF;
 INSERT INTO rtn_private.monthly_completions VALUES(a.organization_id,m,a.id,a.student_user_id,p_attempt,statement_timestamp());
 UPDATE public.organization_monthly_course_usage SET completed_trainings=completed_trainings+1 WHERE organization_id=a.organization_id AND month_start=m;
 RETURN true;
END;$function$;
ALTER FUNCTION rtn_private.reserve_monthly_completion(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION rtn_private.reserve_monthly_completion(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,sandbox_exec_atxwvjxbqjgkbjlhsdch;
GRANT EXECUTE ON FUNCTION rtn_private.reserve_monthly_completion(uuid,uuid) TO postgres;
SET check_function_bodies=true;
