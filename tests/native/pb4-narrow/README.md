# PB4 narrow native fixture

Use a NEW isolated PostgreSQL 17 database named pb4_narrow_ci on localhost. This creates synthetic tables/people only; never run it on a real application database. The runner refuses nonlocal hosts, names without pb4_ prefix, or existing course/fixture schemas.

Set PB4_ALLOW_ISOLATED_NATIVE_FIXTURE=1, PGHOST, PGPORT, PGUSER, PGDATABASE and optionally PSQL_BINARY; inherit PGPASSWORD without printing it. Run node run_narrow_gate.mjs. Parent CI may pass --migration /path/to/one-new-runtime-migration.sql to test the combined source instead of the two pinned standalone SQL files. A qualified production installer is a different artifact and is NOT accepted as a fixture migration.

The component files were actually executed once in sequence against R3; 44 unique assertions passed. The portable runner is authored for CI and has NOT been rerun locally, avoiding repetition of passed cases.

Actual saved production definitions: lpr_start_test_attempt, lpr_submit_test_attempt, _test_normalize_options, reset_course_learning_progress, lpr_guard_homework_epoch, recalc_enrollment_progress, auto_complete_enrollment, current-session/account-deletion guards and access delegates. Identity plumbing, deeper organization permission mapping, locks' lookup wrapper, limits/photo and response helper surfaces are partly synthetic. This verifies new scoped behavior, not full production RLS/roles/limits/photo/UI. Two cases run as real SQL authenticated role behind permissive own-row fixture policies.

Cases cover lawful A after live B, new B, original snapshot/attempt preservation, reset generations, all four practices, fake/mismatched grade/session, blocked actors/learner, OLD expiry and entitlement/lifecycle authority, exact erasure boundary, unaffected other course, private typed archive ACL/immutability/TRUNCATE and course/org cascades. No content CAS is executed here.
