import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
const here=dirname(fileURLToPath(import.meta.url));
if(process.env.PB4_ALLOW_ISOLATED_NATIVE_FIXTURE!=='1')throw new Error('Explicit isolated native-fixture environment required');
const host=process.env.PGHOST||'127.0.0.1';
const db=process.env.PGDATABASE||'pb4_narrow_ci';
if(!['127.0.0.1','localhost','::1'].includes(host)||!/^pb4_[a-z0-9_]+$/.test(db))throw new Error('Refuse nonlocal or non-fixture database');
const binary=process.env.PSQL_BINARY||'psql';
const base=['-h',host,'-p',process.env.PGPORT||'5432','-U',process.env.PGUSER||'postgres','-d',db,'-X','-A','-t','-v','ON_ERROR_STOP=1'];
const run=(extra)=>new Promise(resolveResult=>execFile(binary,[...base,...extra],{windowsHide:true,maxBuffer:6000000,timeout:60000},(error,stdout,stderr)=>resolveResult({code:error?.code||0,stdout,stderr})));
const query=async(sql)=>{const r=await run(['-c',sql]);if(r.code)throw new Error(r.stderr||'psql query failed');return r.stdout;};
const fresh=await query("SELECT to_regnamespace('fixture')IS NULL AND to_regclass('public.courses')IS NULL");
if(fresh.trim()!=='t')throw new Error('Refuse existing database; this runner requires a NEW empty isolated database');
const file=async(name)=>{const r=await run(['-f',resolve(here,name)]);if(r.code)throw new Error(name+' failed: '+r.stderr);return r;};
const denied=async(name,marker)=>{const r=await run(['-f',resolve(here,name)]);if(r.code===0||!r.stderr.includes(marker))throw new Error(name+' expected '+marker+', got '+r.stderr);};
await file('00_bootstrap_r3.sql');
const migrationIndex=process.argv.indexOf('--migration');
if(migrationIndex>=0){if(!process.argv[migrationIndex+1])throw new Error('--migration needs path');const r=await run(['-f',resolve(process.argv[migrationIndex+1])]);if(r.code)throw new Error('Runtime migration failed: '+r.stderr);}
else{const r=await run(['-f',resolve(here,'../../../supabase/migrations/20261202100000_pb4_narrow_practice_and_private_archive.sql')]);if(r.code)throw new Error('Runtime migration failed: '+r.stderr);}
await file('01_actual_access_reset.sql');await file('02_actual_test_start.sql');await file('03a_role_policy_setup.sql');
await denied('04_authenticated_self_enroll_case.sql','PB4_STAFF_ENROLLMENT_REQUIRED');await file('04b_record_self_insert_denial.sql');
await file('03_narrow_gate_cases.sql');await file('05_lifecycle_setup.sql');
await denied('06_authenticated_lifecycle_rollback.sql','PB4_STAFF_REQUIRED_FOR_ACCESS_OR_RESET_CHANGE');await file('06b_record_lifecycle_denial.sql');
await file('07_additional_gate_and_archive_cases.sql');await file('08_mismatched_saved_session_cases.sql');
const raw=await query("SELECT json_build_object('server_version',current_setting('server_version'),'passed',count(*),'failed',count(*)FILTER(WHERE NOT passed),'unique_names',count(DISTINCT name))FROM fixture.results");
const result=JSON.parse(raw.trim());if(result.passed!==44||result.failed!==0||result.unique_names!==44)throw new Error('Unexpected final assertion summary: '+raw);
console.log(JSON.stringify({status:'PASS',...result,authorizationBoundary:'Real saved test start/submit/reset/normalizer and scoped guards. Identity/permissions/limits/photo/response plumbing partly synthetic; no production role/UI acceptance claim.'}));
