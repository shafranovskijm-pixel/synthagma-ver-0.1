import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// ONE new synthetic database case. No Docker CLI, source HTTP, provider or old SQL suite.
const root = resolve(import.meta.dirname, '..');
const report = resolve(root, process.env.RTN_ANSWERS_ARTIFACT_DIR || 'artifacts/rtn-on-demand-answers');
if (process.env.RTN_ANSWERS_SYNTHETIC_ONLY !== '1'
  || process.env.PGDATABASE !== 'rtn_answers_on_demand_ci'
  || !['127.0.0.1', 'localhost'].includes(process.env.PGHOST || '')) {
  throw new Error('Explicit isolated CI database required');
}
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const product = await readFile(resolve(root, 'supabase/migrations/20261130120000_rtn_on_demand_answers.sql'));
const template = await readFile(resolve(root, 'supabase/tests/rtn-answers-on-demand/standalone-template.sql'));
if (hash(product) !== '46303f94c67db0fc8e8aa1d5102c47bd1500668719a89013e364699a8b79fa1e'
  || hash(template) !== '7a30661ea312d9e25e68ee0ae31d687826aea0004acd33ad2fe7e89061c0b8b3') {
  throw new Error('Frozen new product or case changed');
}
const marker = '@@EXACT_PRODUCT@@';
const source = template.toString('utf8');
if (source.split(marker).length !== 2) throw new Error('Expected exactly one product marker');
const [prefix, suffix] = source.split(marker);
const assembled = Buffer.concat([Buffer.from(prefix, 'utf8'), product, Buffer.from(suffix, 'utf8')]);
if (!assembled.subarray(Buffer.byteLength(prefix), Buffer.byteLength(prefix) + product.length).equals(product)) {
  throw new Error('Exact raw product embedding required');
}
await mkdir(report, { recursive: true });
const casePath = resolve(report, 'actual-case.sql');
await writeFile(casePath, assembled);
const started = new Date().toISOString();
const run = spawnSync('psql', ['-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-f', casePath], {
  cwd: root, encoding: 'utf8', timeout: 180_000, maxBuffer: 8 * 1024 * 1024,
  env: { ...process.env, PGCLIENTENCODING: 'UTF8' },
});
await writeFile(resolve(report, 'actual-stdout.txt'), run.stdout || '');
await writeFile(resolve(report, 'actual-stderr.txt'), run.stderr || '');
const objects = (run.stdout || '').split(/\r?\n/).flatMap((line) => {
  try { const value = JSON.parse(line); return value && typeof value === 'object' ? [value] : []; }
  catch { return []; }
});
const functional = objects.find((row) => row.new_case === 'rtn-on-demand-v1');
let rollback = objects.find((row) => Object.hasOwn(row, 'rollback_all_new_schemas_absent'));
let failureCleanup;
if (run.status !== 0 || run.error) {
  // A failed psql connection closes its sole transaction. Observe only cleanup, never retry case.
  failureCleanup = spawnSync('psql', ['-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c',
    "SELECT jsonb_build_object('rollback_all_new_schemas_absent',to_regnamespace('rtn_private')IS NULL AND to_regnamespace('lab')IS NULL AND to_regnamespace('auth')IS NULL AND to_regnamespace('billing_access_private')IS NULL,'rollback_synthetic_roles_absent',NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('anon','authenticated','service_role','sandbox_exec_atxwvjxbqjgkbjlhsdch')));"],
  { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } });
  await writeFile(resolve(report, 'failure-readonly-cleanup-stdout.txt'), failureCleanup.stdout || '');
  await writeFile(resolve(report, 'failure-readonly-cleanup-stderr.txt'), failureCleanup.stderr || '');
  try { rollback = JSON.parse((failureCleanup.stdout || '').trim()); } catch { /* explicitly unproved */ }
}
const accepted = run.status === 0 && !run.error && functional?.all_passed === true
  && functional.assertions >= 55 && functional.results?.every((row) => row.passed === true)
  && rollback?.rollback_all_new_schemas_absent === true && rollback?.rollback_synthetic_roles_absent === true;
const receipt = {
  scope: 'ONE NEW synthetic on-demand request/lease/draft/page/currentness case; not live UI/legal acceptance',
  started, finished: new Date().toISOString(), exit_code: run.status,
  error: run.error ? String(run.error) : null,
  product: { bytes: product.length, sha256: hash(product) },
  template: { bytes: template.length, sha256: hash(template) },
  assembled: { bytes: assembled.length, sha256: hash(assembled) },
  stdout_sha256: hash(Buffer.from(run.stdout || '')), stderr_sha256: hash(Buffer.from(run.stderr || '')),
  functional: functional || null, rollback: rollback || null,
  cleanup_exit_code: failureCleanup?.status ?? null, accepted,
};
await writeFile(resolve(report, 'ACTUAL_NEW_ON_DEMAND_PG17_RECEIPT.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify({ accepted, assertions: functional?.assertions ?? 0, rollback, report }));
if (!accepted) process.exitCode = 1;
