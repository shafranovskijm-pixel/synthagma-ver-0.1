\set ON_ERROR_STOP on
DO $guard$ BEGIN
 IF current_database() !~ '^qa_invoice_output_20261201[a-z0-9_]*$' THEN RAISE EXCEPTION 'wrong QA database'; END IF;
END $guard$;
BEGIN;
SELECT set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
SET LOCAL ROLE authenticated;
SELECT public.record_subscription_invoice_output('30000000-0000-4000-8000-000000000005','print_requested')->>'outcome' AS first_outcome;
\echo QA_CONCURRENCY_CLAIM_HELD
SELECT pg_sleep(2);
COMMIT;
