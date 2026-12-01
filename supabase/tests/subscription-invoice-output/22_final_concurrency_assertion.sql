\set ON_ERROR_STOP on
DO $guard$ BEGIN
 IF current_database() !~ '^qa_invoice_output_20261201[a-z0-9_]*$' THEN RAISE EXCEPTION 'wrong QA database'; END IF;
END $guard$;
SELECT public.qa_assert('concurrent calls create exactly one notice and one claim',
 (SELECT count(*)=1 FROM public.admin_notifications WHERE metadata->>'invoice_id'='30000000-0000-4000-8000-000000000005')
 AND (SELECT count(*)=1 FROM public.notification_dedup_log WHERE key LIKE 'subscription-invoice-output:v1:30000000-0000-4000-8000-000000000005:%'));
SELECT public.qa_assert('financial invoice rows preserved after concurrency',
 (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.subscription_invoices i)
 =(SELECT jsonb_agg(row_value ORDER BY id) FROM public.qa_financial_baseline WHERE kind='invoice'));
SELECT public.qa_assert('access/payment org rows preserved after concurrency',
 (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM public.organizations o)
 =(SELECT jsonb_agg(row_value ORDER BY id) FROM public.qa_financial_baseline WHERE kind='organization'));
SELECT count(*) AS passed_all_cases FROM public.qa_check_results;
