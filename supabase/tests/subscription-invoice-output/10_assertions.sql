\set ON_ERROR_STOP on
DO $guard$ BEGIN
 IF current_database() !~ '^qa_invoice_output_20261201[a-z0-9_]*$' THEN RAISE EXCEPTION 'wrong QA database'; END IF;
END $guard$;
SELECT public.qa_assert('ACL: authenticated execute only; no PUBLIC/anon execute',
 has_function_privilege('authenticated','public.record_subscription_invoice_output(uuid,text)','EXECUTE')
 AND NOT has_function_privilege('anon','public.record_subscription_invoice_output(uuid,text)','EXECUTE'));
SELECT public.qa_assert('security definer uses bounded search path',
 (SELECT prosecdef AND proconfig=ARRAY['search_path=pg_catalog, public']::text[] FROM pg_proc WHERE oid='public.record_subscription_invoice_output(uuid,text)'::regprocedure));
SET ROLE anon;
SELECT public.qa_expect_error('anon cannot execute', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000001','print_requested')$$,'42501');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
SET ROLE authenticated;
SELECT public.qa_expect_error('authenticated without uid denied', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000001','print_requested')$$,'42501');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SET ROLE authenticated;
SELECT public.qa_expect_error('cross organization denied', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000003','print_requested')$$,'42501');
SELECT public.qa_expect_error('nonexistent invoice denied identically', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-999999999999','print_requested')$$,'42501');
SELECT public.qa_expect_error('unknown output kind denied', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000001','paid')$$,'22023');
SELECT public.qa_expect_error('null output kind denied', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000001',NULL)$$,'22023');
SELECT public.qa_expect_error('null invoice denied', $$SELECT public.record_subscription_invoice_output(NULL,'print_requested')$$,'22023');
SELECT public.qa_expect_error('service-only dedup helper remains private', $$SELECT public.claim_notification_dedup('forged')$$,'42501');
SELECT public.qa_expect_error('direct customer dedup INSERT denied by RLS', $$INSERT INTO public.notification_dedup_log(key) VALUES('forged')$$,'42501');
SELECT public.qa_assert('unpaid owner may record finance request despite billing gate false',
 public.account_deletion_access_allowed()=false AND
 public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000001','print_requested')->>'outcome'='recorded');
SELECT public.qa_assert('repeat and different output format share same daily claim',
 public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000001','docx_handoff')->>'outcome'='already_recorded');
RESET ROLE;
SELECT public.qa_assert('one exact notice with source-derived metadata and no paid claim',
 (SELECT count(*)=1 FROM public.admin_notifications WHERE metadata->>'invoice_id'='30000000-0000-4000-8000-000000000001')
 AND EXISTS(SELECT 1 FROM public.admin_notifications WHERE metadata->>'invoice_id'='30000000-0000-4000-8000-000000000001'
  AND type='invoice_output' AND related_entity_id='10000000-0000-4000-8000-000000000001'
  AND metadata->>'organization_id'='10000000-0000-4000-8000-000000000001'
  AND metadata->>'invoice_number'='QA-1' AND metadata->>'actor_user_id'='20000000-0000-4000-8000-000000000001'
  AND metadata->>'evidence'='browser_print_requested' AND message LIKE '%Оплата не подтверждена.%'));
-- Deleting a notice does not delete the separate atomic claim or resurrect it.
DELETE FROM public.admin_notifications WHERE metadata->>'invoice_id'='30000000-0000-4000-8000-000000000001';
SET ROLE authenticated;
SELECT public.qa_assert('notice deletion does not resurrect same-day event',
 public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000001','print_requested')->>'outcome'='already_recorded');
WITH removed AS (DELETE FROM public.notification_dedup_log WHERE key LIKE 'subscription-invoice-output:v1:%' RETURNING key)
SELECT public.qa_assert('direct customer dedup DELETE affects zero rows',(SELECT count(*)=0 FROM removed));
RESET ROLE;
SELECT public.qa_assert('atomic claim retained after forbidden direct delete',
 EXISTS(SELECT 1 FROM public.notification_dedup_log WHERE key='subscription-invoice-output:v1:30000000-0000-4000-8000-000000000001:'||to_char(now() AT TIME ZONE 'Europe/Moscow','YYYY-MM-DD')));
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000003',false);
SET ROLE authenticated;
SELECT public.qa_expect_error('same-org student denied', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000002','print_requested')$$,'42501');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000004',false);
SET ROLE authenticated;
SELECT public.qa_expect_error('expired billing staff denied', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000002','print_requested')$$,'42501');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000005',false);
SET ROLE authenticated;
SELECT public.qa_expect_error('owner role cannot override staff without billing permission', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000002','print_requested')$$,'42501');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000006',false);
SET ROLE authenticated;
SELECT public.qa_assert('active staff explicit billing.read permits narrow event',
 public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000002','docx_handoff')->>'outcome'='recorded');
RESET ROLE;
SELECT public.qa_assert('second invoice independent event and honest download handoff',
 EXISTS(SELECT 1 FROM public.admin_notifications WHERE metadata->>'invoice_id'='30000000-0000-4000-8000-000000000002'
  AND metadata->>'evidence'='browser_download_handoff' AND metadata->>'actor_user_id'='20000000-0000-4000-8000-000000000006'));
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000007',false);
SET ROLE authenticated;
SELECT public.qa_assert('real admin preview ignored even for another org',
 public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000003','print_requested')->>'outcome'='ignored_admin');
RESET ROLE;
SELECT public.qa_assert('admin preview created no claim or notice',
 NOT EXISTS(SELECT 1 FROM public.admin_notifications WHERE metadata->>'invoice_id'='30000000-0000-4000-8000-000000000003')
 AND NOT EXISTS(SELECT 1 FROM public.notification_dedup_log WHERE key LIKE 'subscription-invoice-output:v1:30000000-0000-4000-8000-000000000003:%'));
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000008',false);
SET ROLE authenticated;
SELECT public.qa_expect_error('revoked owner denied even for finance', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000004','print_requested')$$,'42501');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000009',false);
SET ROLE authenticated;
SELECT public.qa_expect_error('revoked admin denied before preview ignore', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000004','print_requested')$$,'42501');
RESET ROLE;
-- Force notice insertion failure, then prove its claimed key rolled back atomically.
ALTER TABLE public.admin_notifications ADD CONSTRAINT qa_forced_failure CHECK(title NOT LIKE 'Счёт QA-ROLLBACK%');
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SET ROLE authenticated;
SELECT public.qa_expect_error('failed notice insertion aborts whole function', $$SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000004','print_requested')$$,'23514');
RESET ROLE;
SELECT public.qa_assert('failed notice leaves no consumed dedup claim',
 NOT EXISTS(SELECT 1 FROM public.notification_dedup_log WHERE key LIKE 'subscription-invoice-output:v1:30000000-0000-4000-8000-000000000004:%'));
ALTER TABLE public.admin_notifications DROP CONSTRAINT qa_forced_failure;
SET ROLE authenticated;
SELECT public.qa_assert('real retry succeeds after atomic rollback',
 public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000004','print_requested')->>'outcome'='recorded');
RESET ROLE;
INSERT INTO public.notification_dedup_log(key) VALUES('subscription-invoice-output:v1:30000000-0000-4000-8000-000000000006:'||to_char((now() AT TIME ZONE 'Europe/Moscow')-interval '1 day','YYYY-MM-DD'));
SET ROLE authenticated;
SELECT public.qa_assert('previous Moscow day does not suppress current-day action',
 public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000006','print_requested')->>'outcome'='recorded');
RESET ROLE;
SELECT public.qa_assert('Moscow calendar date pinned in key and metadata',
 EXISTS(SELECT 1 FROM public.notification_dedup_log WHERE key='subscription-invoice-output:v1:30000000-0000-4000-8000-000000000006:'||to_char(now() AT TIME ZONE 'Europe/Moscow','YYYY-MM-DD'))
 AND EXISTS(SELECT 1 FROM public.admin_notifications WHERE metadata->>'invoice_id'='30000000-0000-4000-8000-000000000006'
  AND metadata->>'dedup_day_moscow'=to_char(now() AT TIME ZONE 'Europe/Moscow','YYYY-MM-DD')));
SELECT public.qa_assert('all invoice financial rows exactly preserved',
 (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.subscription_invoices i)
 =(SELECT jsonb_agg(row_value ORDER BY id) FROM public.qa_financial_baseline WHERE kind='invoice'));
SELECT public.qa_assert('all organization access/payment rows exactly preserved',
 (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM public.organizations o)
 =(SELECT jsonb_agg(row_value ORDER BY id) FROM public.qa_financial_baseline WHERE kind='organization'));
SELECT count(*) AS passed_sequential_cases FROM public.qa_check_results;
