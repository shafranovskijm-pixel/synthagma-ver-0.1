\set ON_ERROR_STOP on
DO $guard$ BEGIN
 IF current_database() !~ '^qa_invoice_output_20261201[a-z0-9_]*$' THEN RAISE EXCEPTION 'wrong QA database'; END IF;
END $guard$;
BEGIN;
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000006',true);
SET LOCAL ROLE authenticated;
SELECT public.qa_assert('two concurrent actors/formats claim only once',
 public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000005','docx_handoff')->>'outcome'='already_recorded');
COMMIT;
