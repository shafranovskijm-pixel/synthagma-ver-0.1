"""Additive unknown-date checks on a disposable GitHub PostgreSQL17 service only."""
from pathlib import Path
import argparse, hashlib, json, os, re, subprocess, sys, time
ROOT = Path(__file__).resolve().parents[3]
TEST = Path(__file__).resolve().parent
OUT = ROOT / 'outputs/managed-rtn-unknown-date-native'
OUT.mkdir(parents=True, exist_ok=True)
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--expected-plan-sha', required=True)
    args = parser.parse_args()
    if os.environ.get('BRIDGE_ALLOW_ISOLATED_NATIVE_FIXTURE') != '1' or os.environ.get('PGDATABASE') != 'managed_bridge_ci' or os.environ.get('PGHOST') not in ('127.0.0.1','localhost'):
        raise RuntimeError('Only the explicitly opted-in loopback disposable bridge CI database is allowed')
    container = os.environ.get('PG_CONTAINER','')
    if not re.fullmatch(r'[0-9a-f]{12,64}',container): raise RuntimeError('An explicit GitHub PostgreSQL service container is required')
    plan_path = TEST/'NATIVE_EXECUTION_PLAN.json'
    if sha(plan_path) != args.expected_plan_sha: raise RuntimeError('Unknown-date plan changed')
    plan = json.loads(plan_path.read_text(encoding='utf-8'))
    allowed = {'core_plan_path':'tests/native/managed-rtn-course-bridge/NATIVE_EXECUTION_PLAN.json','core_runner_path':'tests/native/managed-rtn-course-bridge/run_bridge_native.py','followup_migration_path':'supabase/migrations/20261204080000_managed_rtn_unknown_official_date.sql','cases_path':'tests/native/managed-rtn-unknown-date/11_unknown_date_cases.sql'}
    for key,path in allowed.items():
        if plan[key] != path or sha(ROOT/path) != plan[key.replace('_path','_sha256')]: raise RuntimeError('Exact native input changed: '+key)
    actual={'status':'RUNNING','plan_sha256':sha(plan_path),'steps':[],'synthetic_only':True}
    def save(): (OUT/'ACTUAL_NATIVE_RECEIPT.json').write_text(json.dumps(actual,indent=2),encoding='utf-8')
    def psql(sql,label,expected_state=None):
        command=['docker','exec','-i','-e','PGPASSWORD='+os.environ.get('PGPASSWORD',''),container,'psql','-X','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','postgres','-d','managed_bridge_ci','-A','-t']
        started=time.monotonic();result=subprocess.run(command,input=sql,text=True,encoding='utf-8',capture_output=True,timeout=300)
        (OUT/(label+'.stdout')).write_text(result.stdout,encoding='utf-8');(OUT/(label+'.stderr')).write_text(result.stderr,encoding='utf-8')
        actual['steps'].append({'name':label,'returncode':result.returncode,'seconds':round(time.monotonic()-started,3)});save()
        if expected_state:
            if result.returncode==0 or not re.search(r'ERROR:\s*'+re.escape(expected_state),result.stderr): raise RuntimeError('Preimage mismatch was not rejected with '+expected_state)
        elif result.returncode: raise RuntimeError(label+' failed: '+result.stderr[-4000:])
        return result.stdout
    try:
        save()
        core=subprocess.run([sys.executable,str(ROOT/plan['core_runner_path']),'--expected-plan-sha',plan['core_plan_sha256']],cwd=ROOT,text=True,encoding='utf-8',capture_output=True,timeout=900)
        (OUT/'00_core.stdout').write_text(core.stdout,encoding='utf-8');(OUT/'00_core.stderr').write_text(core.stderr,encoding='utf-8')
        if core.returncode: raise RuntimeError('Pinned original core native suite failed: '+core.stderr[-4000:])
        core_receipt=json.loads((ROOT/'outputs/managed-rtn-course-bridge-native/ACTUAL_NATIVE_RECEIPT.json').read_text(encoding='utf-8'))
        if core_receipt.get('status')!='PASS' or core_receipt.get('migration_sha256')!=plan['base_core_migration_sha256']: raise RuntimeError('Original core PASS receipt not established')
        actual['core_checks']=core_receipt['checks'];save()
        migration=(ROOT/plan['followup_migration_path']).read_text(encoding='utf-8')
        mismatch=r"""\set VERBOSITY sqlstate
BEGIN;
DO $negative$DECLARE ddl text;BEGIN
 SELECT pg_get_functiondef('managed_rtn_course_private.source_current(uuid)'::regprocedure)INTO ddl;
 EXECUTE replace(ddl,'BEGIN','BEGIN /* disposable unknown-date changed preimage */');
END;$negative$;
"""
        psql(mismatch+migration,'01_negative_preimage',expected_state='40001')
        psql("SELECT lab.check('unknown.install.preimage_mismatch_rolled_back',(SELECT attnotnull FROM pg_attribute WHERE attrelid='managed_rtn_course_private.source_evidence'::regclass AND attname='official_edition_on')AND position('disposable unknown-date changed preimage'IN(SELECT prosrc FROM pg_proc WHERE oid='managed_rtn_course_private.source_current(uuid)'::regprocedure))=0);",'02_preimage_restored')
        psql(migration,'03_exact_followup_migration')
        psql((ROOT/plan['cases_path']).read_text(encoding='utf-8'),'04_unknown_date_cases')
        names_text=psql("SELECT coalesce(jsonb_agg(name ORDER BY name),'[]')FROM lab.results WHERE name LIKE'unknown.%';",'99_results')
        names=json.loads(names_text.strip().splitlines()[-1])
        if sorted(names)!=sorted(plan['expected_cases']) or len(set(names))!=len(names): raise RuntimeError('Unknown-date case set differs from reviewed plan')
        for label,path in [('SOURCE_PLAN.json',plan_path),('SOURCE_FOLLOWUP.sql',ROOT/plan['followup_migration_path']),('SOURCE_CASES.sql',ROOT/plan['cases_path'])]: (OUT/label).write_bytes(path.read_bytes())
        actual.update(status='PASS',checks=len(names),case_names=names,followup_migration_sha256=plan['followup_migration_sha256']);save()
        print(json.dumps({'status':'PASS','core_checks':actual['core_checks'],'new_unknown_date_checks':len(names)}))
    except BaseException as error:
        actual.update(status='FAIL',error=str(error));save();raise
if __name__=='__main__':main()
