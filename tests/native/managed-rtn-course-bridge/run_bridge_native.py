"""NEW disposable bridge tests only; never connects to an arbitrary PostgreSQL host."""
from pathlib import Path
import argparse, hashlib, json, os, re, runpy, subprocess, sys, time

ROOT = Path(__file__).resolve().parents[3]
TEST = Path(__file__).resolve().parent
OUT = ROOT / 'outputs' / 'managed-rtn-course-bridge-native'
OUT.mkdir(parents=True, exist_ok=True)
MIGRATION = ROOT / 'supabase/migrations/20261203060000_managed_rtn_ordinary_course_bridge.sql'
EXPECTED_MIGRATION = '09e12004c4d30e1ab6ae97bde121ae3573060d3d8a4c85b2c052cac28e27df53'

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--expected-plan-sha', required=True)
    args = parser.parse_args()
    if os.environ.get('BRIDGE_ALLOW_ISOLATED_NATIVE_FIXTURE') != '1':
        raise RuntimeError('Explicit disposable fixture opt-in is required')
    if os.environ.get('PGDATABASE') != 'managed_bridge_ci' or os.environ.get('PGHOST') not in ('127.0.0.1', 'localhost'):
        raise RuntimeError('Only the designated disposable CI database and loopback client host are allowed')
    container = os.environ.get('PG_CONTAINER', '')
    if not re.fullmatch(r'[0-9a-f]{12,64}', container):
        raise RuntimeError('An explicit GitHub PostgreSQL service container ID is required')
    plan_path = TEST / 'NATIVE_EXECUTION_PLAN.json'
    if sha(plan_path) != args.expected_plan_sha or sha(MIGRATION) != EXPECTED_MIGRATION:
        raise RuntimeError('Reviewed native plan or exact new migration changed')
    plan = json.loads(plan_path.read_text(encoding='utf-8'))
    actual = {'status': 'RUNNING', 'migration_sha256': sha(MIGRATION), 'plan_sha256': sha(plan_path), 'steps': [], 'synthetic_auth_and_learner_data_only': True, 'captured_public_original_prerequisites': True}
    def save(): (OUT / 'ACTUAL_NATIVE_RECEIPT.json').write_text(json.dumps(actual, ensure_ascii=False, indent=2), encoding='utf-8')
    def psql(sql, label, transactional=False, expected_failure_state=None):
        command = ['docker', 'exec', '-i', '-e', 'PGPASSWORD=' + os.environ.get('PGPASSWORD', ''), container,
                   'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'managed_bridge_ci', '-A', '-t']
        if transactional: command.append('-1')
        started = time.monotonic()
        result = subprocess.run(command, input=sql, text=True, encoding='utf-8', capture_output=True, timeout=300)
        (OUT / (label + '.stdout')).write_text(result.stdout, encoding='utf-8')
        (OUT / (label + '.stderr')).write_text(result.stderr, encoding='utf-8')
        actual['steps'].append({'name': label, 'returncode': result.returncode, 'seconds': round(time.monotonic()-started, 3), 'transactional': transactional})
        save()
        if expected_failure_state:
            if result.returncode == 0 or not re.search(r'ERROR:\s*' + re.escape(expected_failure_state), result.stderr):
                raise RuntimeError(label + ' did not reject the changed preimage with ' + expected_failure_state)
            return result.stdout
        if result.returncode:
            raise RuntimeError(label + ' failed: ' + result.stderr[-5000:])
        return result.stdout
    try:
        fixture_plan = plan['captured_b11_fixture']
        renderer_path = TEST / 'render_captured_b11_fixture.py'
        if fixture_plan['renderer_path'] != renderer_path.name or sha(renderer_path) != fixture_plan['renderer_sha256']:
            raise RuntimeError('Reviewed captured B1.1 renderer changed')
        renderer = runpy.run_path(str(renderer_path))
        if fixture_plan['source_path'] != renderer['SOURCE_PATH'] or fixture_plan['source_sha256'] != renderer['SOURCE_SHA256']:
            raise RuntimeError('Only the pinned already tracked B1.1 source is allowed')
        baseline_path = TEST / 'baseline/01_REMAINING_REAL_RTN_MIGRATIONS.sql'
        baseline_step = next(s for s in plan['steps'] if s['path'] == 'baseline/01_REMAINING_REAL_RTN_MIGRATIONS.sql')
        if sha(baseline_path) != baseline_step['sha256']:
            raise RuntimeError('Reviewed baseline01 placeholder source changed')
        expanded_baseline, fixture_receipt = renderer['expand_captured_b11_fixture'](baseline_path.read_text(encoding='utf-8-sig'), ROOT)
        actual['captured_baseline_fixture_inputs'] = fixture_receipt
        save()
        version = psql("SELECT version();\nSELECT current_database();\n", '00_server_version')
        if not re.search(r'PostgreSQL 17\.', version) or 'managed_bridge_ci' not in version:
            raise RuntimeError('PostgreSQL17 disposable service not confirmed')
        source_manifest = [{'path': str(renderer_path.relative_to(ROOT)), 'sha256': sha(renderer_path), 'kind': 'pinned_new_renderer'}, {'path': fixture_receipt['source_path'], 'sha256': fixture_receipt['source_sha256'], 'kind': 'already_tracked_captured_source_four_inserts_only'}]
        for index, step in enumerate(plan['steps'], 1):
            path = (TEST / step['path']).resolve()
            if (not path.is_relative_to(TEST) and path != MIGRATION.resolve()) or not path.is_file() or sha(path) != step['sha256']:
                raise RuntimeError('Native source changed: ' + step['path'])
            source_manifest.append({'path': str(path.relative_to(ROOT)), 'sha256': sha(path)})
            (OUT / 'EXACT_EXECUTED_SOURCE_MANIFEST.json').write_text(json.dumps(source_manifest, indent=2), encoding='utf-8')
            if path == MIGRATION.resolve():
                mismatch = """\\set VERBOSITY sqlstate
BEGIN;
DO $mismatch$DECLARE ddl text;BEGIN
 SELECT pg_get_functiondef('public.start_rtn_attempt(uuid)'::regprocedure) INTO ddl;
 ddl:=replace(ddl,'BEGIN','BEGIN /* disposable preimage mismatch */');
 EXECUTE ddl;
END;$mismatch$;
"""
                psql(mismatch + path.read_text(encoding='utf-8-sig'), '07_negative_preimage_rollback', expected_failure_state='40001')
                psql("SELECT lab.check('bridge.install.mismatch_rolled_back',to_regnamespace('managed_rtn_course_private') IS NULL AND (SELECT md5(pg_get_functiondef(oid))='37fe4b7fc4231c532367c5dab793abd4' FROM pg_proc WHERE oid='public.start_rtn_attempt(uuid)'::regprocedure));", '07_preimage_restored')
            sql = expanded_baseline if path == baseline_path.resolve() else path.read_text(encoding='utf-8-sig')
            if path == baseline_path.resolve():
                source_manifest[-1]['executed_sql_utf8_lf_sha256'] = fixture_receipt['executed_sql_utf8_lf_sha256']
                (OUT / 'EXACT_EXECUTED_SOURCE_MANIFEST.json').write_text(json.dumps(source_manifest, indent=2), encoding='utf-8')
            psql(sql, f'{index:02d}_' + path.stem, step['transactional'])
        (OUT / 'EXACT_EXECUTED_SOURCE_MANIFEST.json').write_text(json.dumps(source_manifest, indent=2), encoding='utf-8')
        names_text = psql("SELECT coalesce(jsonb_agg(name ORDER BY name),'[]') FROM lab.results WHERE name LIKE 'bridge.%';", '99_results')
        names = json.loads(names_text.strip().splitlines()[-1])
        expected = sorted(plan['expected_cases'])
        if sorted(names) != expected or len(names) < 40 or len(set(names)) != len(names):
            raise RuntimeError('New case set incomplete: actual=' + str(names))
        actual.update(status='PASS', checks=len(names), case_names=names, baseline_scope=plan['baseline_scope'])
        save()
        print(json.dumps({'status': 'PASS', 'new_bridge_checks': len(names), 'migration_sha256': EXPECTED_MIGRATION}))
    except BaseException as error:
        actual.update(status='FAIL', error=str(error)); save(); raise

if __name__ == '__main__': main()
