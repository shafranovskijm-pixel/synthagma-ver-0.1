-- Records only an authenticated customer's invoice output request/handoff.
-- It never confirms a physical save or payment and never changes paid access.
CREATE OR REPLACE FUNCTION public.record_subscription_invoice_output(
  p_invoice_id uuid,
  p_output_kind text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_invoice record;
  v_key text;
  v_notification_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
  END IF;
  -- Keep account erasure/revocation enforcement, independently of billing suspension.
  -- A suspended customer must still be able to obtain an invoice to pay it.
  IF EXISTS (SELECT 1 FROM public.account_deletion_revocations WHERE user_id = v_actor) THEN
    RAISE EXCEPTION 'access_revoked' USING ERRCODE = '42501';
  END IF;
  IF p_invoice_id IS NULL OR p_output_kind IS NULL
     OR p_output_kind NOT IN ('docx_handoff', 'print_requested') THEN
    RAISE EXCEPTION 'invalid_invoice_output' USING ERRCODE = '22023';
  END IF;
  -- The real platform admin remains an admin when previewing another organization.
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_actor AND role = 'admin'::public.app_role) THEN
    RETURN jsonb_build_object('invoice_id', p_invoice_id, 'outcome', 'ignored_admin');
  END IF;

  SELECT i.id, i.organization_id, i.invoice_number, o.name AS organization_name
  INTO v_invoice
  FROM public.subscription_invoices i
  JOIN public.organizations o ON o.id = i.organization_id
  WHERE i.id = p_invoice_id
    AND i.organization_id = public.current_organization_id()
    AND (
      EXISTS (
        SELECT 1 FROM public.user_roles ur
        JOIN public.profiles p ON p.user_id = ur.user_id
        WHERE ur.user_id = v_actor AND ur.role = 'organization'::public.app_role
          AND p.organization_id = i.organization_id
          AND NOT EXISTS (SELECT 1 FROM public.org_staff os WHERE os.user_id = v_actor AND os.organization_id = i.organization_id)
      )
      OR (
        EXISTS (SELECT 1 FROM public.org_staff os
          WHERE os.user_id = v_actor AND os.organization_id = i.organization_id
            AND (os.expires_at IS NULL OR os.expires_at > now()))
        AND 'billing.read' = ANY(public.get_org_staff_permissions(v_actor, i.organization_id))
      )
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invoice_output_forbidden' USING ERRCODE = '42501';
  END IF;

  -- One signal per invoice per Moscow calendar day, regardless of tab, format or user.
  -- Existing service-only atomic dedup claims are reused; their grants stay unchanged.
  v_key := 'subscription-invoice-output:v1:' || p_invoice_id::text || ':'
    || to_char(now() AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD');
  IF NOT public.claim_notification_dedup(v_key) THEN
    RETURN jsonb_build_object('invoice_id', p_invoice_id, 'outcome', 'already_recorded');
  END IF;
  INSERT INTO public.admin_notifications(type, title, message, related_entity_id, metadata)
  VALUES (
    'invoice_output',
    'Счёт ' || v_invoice.invoice_number || ': действие клиента',
    'Организация «' || coalesce(v_invoice.organization_name, 'Организация') || '» '
      || CASE p_output_kind
           WHEN 'docx_handoff' THEN 'подготовила файл счёта ' || v_invoice.invoice_number || ' к скачиванию.'
           ELSE 'открыла печать/PDF счёта ' || v_invoice.invoice_number || '.'
         END || ' Оплата не подтверждена.',
    v_invoice.organization_id::text,
    jsonb_build_object(
      'invoice_id', p_invoice_id,
      'invoice_number', v_invoice.invoice_number,
      'organization_id', v_invoice.organization_id,
      'actor_user_id', v_actor,
      'output_kind', p_output_kind,
      'evidence', CASE WHEN p_output_kind = 'docx_handoff' THEN 'browser_download_handoff' ELSE 'browser_print_requested' END,
      'dedup_day_moscow', to_char(now() AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD')
    )
  ) RETURNING id INTO v_notification_id;
  RETURN jsonb_build_object('invoice_id', p_invoice_id, 'outcome', 'recorded', 'notification_id', v_notification_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.record_subscription_invoice_output(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_subscription_invoice_output(uuid,text) TO authenticated;
COMMENT ON FUNCTION public.record_subscription_invoice_output(uuid,text) IS
  'Customer invoice output telemetry; Moscow-day dedup; no payment or subscription writes; admin previews ignored.';
