"""NEW B93 CHECK-only synthetic CI. Exact existing RTN baseline; never production."""
from pathlib import Path
import argparse
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[3]
TEST = Path(__file__).resolve().parent
OUT = ROOT / 'outputs/rtn-b93-manual-source-native'
MIGRATION = ROOT / 'supabase/migrations/20261204070000_rtn_b93_manual_source_rule.sql'
EXPECTED_MIGRATION = 'ac7817887ed4718d683c5ee1c9efaca49ca6c261e8b8bd95efccd4e35256f0d8'
OLD = "CHECK (trusted_anchor_rule = ANY (ARRAY['a1'::text, 'energy-xlsx'::text, 'b1-1'::text]))"
NEW = "CHECK (trusted_anchor_rule = ANY (ARRAY['a1'::text, 'energy-xlsx'::text, 'b1-1'::text, 'b9-3'::text]))"
MARKER = '/*__B93_EXACT_CHECK_MIGRATION__*/'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def negative(name, setup, expected, migration, after=''):
    # A caught exception rolls back setup AND candidate DDL in one subtransaction.
    body = setup + '\nEXECUTE $exact_b93$' + migration + '$exact_b93$;\n' + after
    return "DO $negative$BEGIN BEGIN\n" + body + "\nRAISE EXCEPTION 'B93_EXPECTED_DENIAL_MISSING';\nEXCEPTION WHEN raise_exception THEN IF SQLERRM<>" + "'" + expected + "'" + " THEN RAISE;END IF;END;\nPERFORM lab.check('b93.negative." + name + "',true);END;$negative$;\n"


def unknown(name, rule):
    return """DO $unknown$DECLARE target text;BEGIN BEGIN
 INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)
 VALUES('b9300000-0000-4000-8000-000000000070','synthetic-denied','SYNTHETIC rule probe',
 'https://www.gosnadzor.ru/service/list/b93-fixture/','https://www.gosnadzor.ru/upload/b93-fixture-probe.pdf','""" + rule + """','industrial-pdf');
 RAISE EXCEPTION 'B93_EXPECTED_CHECK_DENIAL_MISSING';
 EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS target=CONSTRAINT_NAME;
 IF target<>'sources_trusted_anchor_rule_check' THEN RAISE;END IF;END;
 PERFORM lab.check('b93.negative.""" + name + """',true);END;$unknown$;
"""


def assemble(template, migration):
    src = """INSERT INTO rtn_private.sources(id,code,title,page_url,document_url,trusted_anchor_rule,parser)
 VALUES('b9300000-0000-4000-8000-000000000071','rtn-industrial-b9-3-public','SYNTHETIC absent-source guard',
 'https://www.gosnadzor.ru/service/list/b93-fixture/','https://www.gosnadzor.ru/upload/b93-fixture-probe.pdf','a1','industrial-pdf');"""
    bank = """INSERT INTO rtn_private.banks(id,source_id,code,title,domain) VALUES
 ('b9300000-0000-4000-8000-000000000072','b9300000-0000-4000-8000-000000000001','B.9.3','SYNTHETIC absent-bank guard','industrial-safety');"""
    wrong = """ALTER TABLE rtn_private.sources DROP CONSTRAINT sources_trusted_anchor_rule_check;
 ALTER TABLE rtn_private.sources ADD CONSTRAINT sources_trusted_anchor_rule_check CHECK(trusted_anchor_rule IN('a1','energy-xlsx','b1-1','unexpected'));"""
    neg = unknown('unknown_before', 'unknown-rule') + unknown('b93_before', 'b9-3')
    for name, setup, error in [
        ('wrong_old_preimage', wrong, 'RTN_B93_CHECK_PREIMAGE_CHANGED'),
        ('existing_source', src, 'RTN_B93_SOURCE_ALREADY_PRESENT'),
        ('existing_bank', bank, 'RTN_B93_SOURCE_ALREADY_PRESENT'),
        ('wrong_role', 'SET LOCAL ROLE authenticated;', 'RTN_B93_CHECK_CONTEXT_CHANGED'),
        ('unexpected_acl', 'GRANT SELECT ON rtn_private.sources TO authenticated;', 'RTN_B93_CHECK_PREIMAGE_CHANGED'),
    ]:
        neg += negative(name, setup, error, migration)
    neg += negative('atomic_postalter_rollback', '', 'B93_FORCED_AFTER_CHECK', migration,
                    "RAISE EXCEPTION 'B93_FORCED_AFTER_CHECK';")
    post = unknown('unknown_after', 'unknown-rule')
    post += negative('replay_preimage', '', 'RTN_B93_CHECK_PREIMAGE_CHANGED', migration)
    for marker in ['/*__NEGATIVE_CASES__*/', MARKER, '/*__POSTINSTALL_NEGATIVES__*/']:
        if template.count(marker) != 1:
            raise RuntimeError('Exact new case marker changed: ' + marker)
    result = template.replace('/*__NEGATIVE_CASES__*/', neg).replace(MARKER, migration).replace('/*__POSTINSTALL_NEGATIVES__*/', post)
    if '/*__' in result:
        raise RuntimeError('An unexpanded case marker remains')
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--expected-plan-sha', required=True)
    ap.add_argument('--assemble-only', action='store_true')
    args = ap.parse_args()
    plan_path = TEST / 'PLAN.json'
    if sha(plan_path) != args.expected_plan_sha or sha(MIGRATION) != EXPECTED_MIGRATION:
        raise RuntimeError('Reviewed B93 plan or exact CHECK migration changed')
    plan = json.loads(plan_path.read_text(encoding='utf-8'))
    sources = []
    for step in plan['baseline']:
        path = (ROOT / step['path']).resolve()
        if not path.is_relative_to(ROOT / 'tests/native/managed-rtn-course-bridge/baseline') or sha(path) != step['sha256']:
            raise RuntimeError('Exact fixed-order RTN baseline changed: ' + step['path'])
        sources.append({'path': step['path'], 'sha256': sha(path)})
    renderer_path = ROOT / plan['baseline_renderer']['path']
    if not renderer_path.resolve().is_relative_to(ROOT / 'tests/native/managed-rtn-course-bridge') or sha(renderer_path) != plan['baseline_renderer']['sha256']:
        raise RuntimeError('Exact shared in-memory B11 prerequisite renderer changed')
    source_path = ROOT / plan['baseline_renderer']['existing_source_path']
    if source_path.resolve() != (ROOT / 'supabase/tests/rtn-answers-on-demand/standalone-template.sql').resolve() or sha(source_path) != plan['baseline_renderer']['existing_source_sha256']:
        raise RuntimeError('Existing qualified original fixture source changed')
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location('b93_shared_captured_fixture', renderer_path)
    renderer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(renderer)
    sources += [{'path': plan['baseline_renderer']['path'], 'sha256': sha(renderer_path)},
                {'path': plan['baseline_renderer']['existing_source_path'], 'sha256': sha(source_path)}]
    baseline_inputs = []
    expansion_receipts = []
    for step in plan['baseline']:
        text = (ROOT / step['path']).read_text(encoding='utf-8')
        if step.get('render_captured_b11_prerequisite'):
            text, expansion = renderer.expand_captured_b11_fixture(text, ROOT)
            expansion_receipts.append(expansion)
        baseline_inputs.append(text)
    case_path = TEST / 'cases.sql'
    if sha(case_path) != plan['case_template_sha256']:
        raise RuntimeError('Reviewed new B93 case template changed')
    sql = assemble(case_path.read_text(encoding='utf-8'), MIGRATION.read_text(encoding='utf-8'))
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'exact-new-cases.sql').write_text(sql, encoding='utf-8')
    sources += [{'path': str(MIGRATION.relative_to(ROOT)), 'sha256': sha(MIGRATION)},
                {'path': str(case_path.relative_to(ROOT)), 'sha256': sha(case_path)}]
    (OUT / 'SOURCE_MANIFEST.json').write_text(json.dumps(sources, indent=2), encoding='utf-8')
    actual = {'status': 'PREPARED_NOT_EXECUTED', 'synthetic_only': True, 'head_from_CI': os.environ.get('GITHUB_SHA'),
              'plan_sha256': sha(plan_path), 'migration_sha256': sha(MIGRATION),
              'in_memory_baseline_expansions': expansion_receipts, 'steps': []}
    def save():
        (OUT / 'ACTUAL_RECEIPT.json').write_text(json.dumps(actual, indent=2), encoding='utf-8')
    save()
    if args.assemble_only:
        print(json.dumps({'status': actual['status'], 'cases': len(plan['expected_cases']), 'SQL_execution': False}))
        return
    if (os.environ.get('B93_ALLOW_ISOLATED_NATIVE_FIXTURE') != '1'
        or os.environ.get('PGHOST') != '127.0.0.1' or os.environ.get('PGDATABASE') != 'managed_bridge_ci'
        or os.environ.get('PGUSER') != 'postgres' or os.environ.get('PGPASSWORD') != 'synthetic_b93_fixture_only'):
        raise RuntimeError('Explicit isolated B93 PostgreSQL17 CI fixture required')
    container = os.environ.get('PG_CONTAINER', '')
    if not re.fullmatch(r'[0-9a-f]{12,64}', container):
        raise RuntimeError('An explicit GitHub disposable PostgreSQL service container ID is required')
    def psql(text, label):
        command = ['docker','exec','-i','-e','PGPASSWORD=synthetic_b93_fixture_only',container,
                   'psql','-X','-q','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','postgres','-d','managed_bridge_ci','-A','-t']
        started = time.monotonic()
        result = subprocess.run(command, input=text, text=True, encoding='utf-8', capture_output=True, timeout=300)
        (OUT / (label+'.stdout')).write_text(result.stdout, encoding='utf-8')
        (OUT / (label+'.stderr')).write_text(result.stderr, encoding='utf-8')
        actual['steps'].append({'name':label,'returncode':result.returncode,'seconds':round(time.monotonic()-started,3)})
        save()
        if result.returncode:
            raise RuntimeError(label+' failed: '+result.stderr[-5000:])
        return result.stdout
    try:
        actual['status']='RUNNING'; save()
        version = psql("SELECT jsonb_build_object('server_version_num',current_setting('server_version_num'),'database',current_database(),'empty_rtn',to_regnamespace('rtn_private') IS NULL);", '00_version')
        v = json.loads(version.strip())
        if not 170000 <= int(v['server_version_num']) < 180000 or v['database']!='managed_bridge_ci' or not v['empty_rtn']:
            raise RuntimeError('Fresh PostgreSQL17 disposable service not confirmed')
        for i, baseline_sql in enumerate(baseline_inputs, 1):
            psql(baseline_sql, f'{i:02d}_baseline')
        result = psql(sql, '03_new_b93_check_cases')
        proofs = [json.loads(line) for line in result.splitlines() if line.startswith('{')]
        phases = {x['phase']:x for x in proofs if 'phase' in x}
        if phases['pristine']['constraint'] != OLD or phases['baseline']['constraint']['definition'] != OLD:
            raise RuntimeError('Actual installed old3-rule constraint mismatch')
        if phases['after_exact_check']['target'] != {'definition':NEW,'validated':True}:
            raise RuntimeError('Exact only-CHECK postimage missing')
        if phases['baseline']['snapshot'] != phases['after_exact_check']['snapshot'] or phases['baseline']['snapshot'] != phases['final']['snapshot']:
            raise RuntimeError('Old full rows/queue/backoff/catalog/functions/ACL changed')
        if phases['final']['cases'] != sorted(plan['expected_cases']):
            raise RuntimeError('Exact new B93 case set incomplete')
        last = phases['after_outer_rollback']
        if not all(last[k] for k in ['sources_original_only','banks_original_only','queue_empty','fixture_helper_absent']) or last['constraint'] != OLD or last['functions_md5'] != phases['pristine']['functions_md5'] or last['old_rows_md5'] != phases['pristine']['old_rows_md5']:
            raise RuntimeError('Outer rollback did not restore the original actual14 baseline')
        actual.update(status='PASS', checks=len(plan['expected_cases']), cases=phases['final']['cases'],
                      actual_server_version_num=v['server_version_num'], old3_source_queue_backoff_functions_acl_exact=True,
                      outer_rollback_restored=True, proof_phases=phases)
        save(); print(json.dumps({'status':'PASS','new_B93_checks':actual['checks'],'migration_sha256':EXPECTED_MIGRATION}))
    except BaseException as error:
        actual.update(status='FAIL',error=str(error)); save(); raise


if __name__ == '__main__':
    main()
