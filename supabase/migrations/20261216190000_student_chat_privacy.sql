-- Keep existing grants, permissive policies, account-deletion fences and history.
-- current_organization_id() alone also matches other learners in the same school.
BEGIN;
DO $guard$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.org_student_messages'::regclass)
     OR NOT EXISTS (
       SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'org_student_messages'
       AND policyname = 'account_deletion_no_revoked_access' AND permissive = 'RESTRICTIVE' AND cmd = 'ALL'
     ) THEN
    RAISE EXCEPTION 'student_chat_missing_access_fence' USING ERRCODE = '55000';
  END IF;
END;
$guard$;

CREATE POLICY student_chat_no_guests ON public.org_student_messages AS RESTRICTIVE
  FOR ALL TO anon USING (false) WITH CHECK (false);

-- FOR ALL also applies this USING predicate as WITH CHECK to new row versions.
CREATE POLICY student_chat_participants ON public.org_student_messages AS RESTRICTIVE
  FOR ALL TO authenticated USING (
    (SELECT auth.uid() IS NOT NULL AND NOT public.is_user_blocked(auth.uid())
       AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.archived_at IS NOT NULL))
    AND (
      (student_user_id = (SELECT auth.uid())
       AND organization_id = (SELECT p.organization_id FROM public.profiles p
                             WHERE p.user_id = auth.uid() AND p.blocked_at IS NULL AND p.archived_at IS NULL)
       AND public.is_student_profile(student_user_id, organization_id))
      OR (public.can_access_organization(organization_id, 'chats.read')
          AND public.uc_document_student_scope_allowed(organization_id, student_user_id))
    )
  );

CREATE POLICY student_chat_authorship ON public.org_student_messages AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (
    sender_user_id = (SELECT auth.uid()) AND is_read IS FALSE
    AND (student_user_id = sender_user_id OR public.can_access_organization(organization_id, 'chats.write'))
  );

-- Only the receiving side can acknowledge a message. A colleague cannot
-- acknowledge an outgoing reply on the learner's behalf.
CREATE POLICY student_chat_receipt ON public.org_student_messages AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (
    (student_user_id = (SELECT auth.uid()) AND sender_user_id <> student_user_id)
    OR (student_user_id <> (SELECT auth.uid()) AND sender_user_id = student_user_id)
  ) WITH CHECK (is_read IS TRUE);

-- Validate the recipient even for chat staff without general roster access.
-- AFTER runs only for writes that passed RLS. No callable lookup or new grants.
CREATE FUNCTION public.guard_student_chat_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $guard$
BEGIN
  IF auth.uid() IS NULL OR auth.role() = 'service_role' THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = NEW.student_user_id AND p.organization_id = NEW.organization_id
        AND p.blocked_at IS NULL AND p.archived_at IS NULL
        AND public.is_student_profile(p.user_id, p.organization_id)
    ) THEN
      RAISE EXCEPTION 'student_chat_unavailable' USING ERRCODE = '42501';
    END IF;
  ELSIF (to_jsonb(NEW) - 'is_read') IS DISTINCT FROM (to_jsonb(OLD) - 'is_read') THEN
    RAISE EXCEPTION 'student_chat_receipt_only' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$guard$;
REVOKE ALL ON FUNCTION public.guard_student_chat_write() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER student_chat_write_guard AFTER INSERT OR UPDATE ON public.org_student_messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_chat_write();
COMMIT;
