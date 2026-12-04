"""SETUP ONLY for the owned native PG17 fixture; no old test suite is run.
All databases/auth/corpus/ledger stubs below are synthetic. Import executes nothing.
CI-derived from frozen Windows112b: reuse the exact existing baseline organization.
"""
from pathlib import Path
import json,hashlib,runpy

def bootstrap(fixture,plan,author_plan,resume_after_exact694=False):
    root=fixture.workspace
    inputs={Path(x['path']).name:root/x['path']for x in plan['setup_only_inputs']}
    def execute_file(name,label):
        p=inputs[name]
        if hashlib.sha256(p.read_bytes()).hexdigest()!=next(x['sha256']for x in plan['setup_only_inputs']if x['path']==str(p.relative_to(root)).replace('\\','/')):
            raise RuntimeError('V3_SETUP_PIN_CHANGED:'+name)
        text=p.read_bytes().decode('utf-8-sig')
        if name=='01_REMAINING_REAL_RTN_MIGRATIONS.sql':
            renderer=runpy.run_path(str(inputs['render_captured_b11_fixture.py']))
            source=inputs['standalone-template.sql']
            source_root=source.parents[3]
            text,receipt=renderer['expand_captured_b11_fixture'](text,source_root)
            (fixture.run_dir/'ACTUAL_FOUR_INSERT_RENDER_RECEIPT.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8')
        fixture.psql(text,label=label,timeout=180)
    names=['00_REAL_RTN_CORE_AND_DISCLOSED_ERASURE_FIXTURE.sql','01_REMAINING_REAL_RTN_MIGRATIONS.sql','02_ORDINARY_SHAPES_FROM_CAPTURE.sql','03_REAL_ORDINARY_HELPER_BODIES.sql','04_EXACT_COURSE_GATES_AND_DISCLOSED_UNRELATED_ADAPTERS.sql','05_EXACT_DEC2_CAPTURED_DEFINITIONS_AND_ACLS.sql','06_EXACT_BRIDGE_PRECONDITION_NOT_WEAKENED.sql','07_preinstall_old_rows.sql']
    if not resume_after_exact694:
        fixture.create_template()
        for i,n in enumerate(names):execute_file(n,f'setup_{i:02}')
        execute_file('20261203060000_managed_rtn_ordinary_course_bridge.sql','setup_D8_exact')
        execute_file('20261204070000_rtn_b93_manual_source_rule.sql','setup_CHECK694_exact')
    # The existing exact fixture has a small auth model, not a provider auth server.
    groups=author_plan['exact83_groups']
    inventory=fixture.json("SELECT coalesce(jsonb_agg(n.nspname||'.'||c.relname ORDER BY n.nspname,c.relname),'[]')FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND(n.nspname IN('auth','rtn_private','managed_rtn_course_private')OR(n.nspname='cron'AND c.relname='job')OR(n.nspname='public'AND c.relname IN('courses','lessons','course_modules','test_questions','enrollments','lesson_progress','test_attempts','test_attempt_sessions','homework_submissions','profiles','user_roles','organizations')));",label='setup_inventory_before_stubs')
    extra=set(inventory)-set(groups)
    if extra:raise RuntimeError('V3_UNEXPECTED_SYNTHETIC_PROTECTED_TABLES:'+repr(sorted(extra)))
    missing=sorted(set(groups)-set(inventory))
    if any(n.split('.')[0]not in('auth','cron')and n!='public.course_modules'for n in missing):
        raise RuntimeError('V3_REAL_RTN_BASELINE_MISSING_DO_NOT_STUB:'+repr(missing))
    sql='CREATE SCHEMA IF NOT EXISTS cron AUTHORIZATION postgres;\n'
    for n in missing:
        ns,t=n.split('.')
        if n=='public.course_modules':
            sql+='CREATE TABLE public.course_modules(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),course_id uuid REFERENCES public.courses(id),title text);\n'
        else:sql+=f'CREATE TABLE "{ns}"."{t}"(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),v3_synthetic_note text);\n'
    for n in author_plan['exact4_sequences']:
        ns,t=n.split('.');sql+=f'CREATE SEQUENCE IF NOT EXISTS "{ns}"."{t}";\n'
    fixture.psql(sql,label='setup_documented_auth_cron_stubs')
    # Count694 is synthetic; only D8/CHECK source values are exact production artifacts.
    d8=inputs['20261203060000_managed_rtn_ordinary_course_bridge.sql'].read_bytes()
    check=inputs['20261204070000_rtn_b93_manual_source_rule.sql'].read_bytes()
    ledger="""CREATE SCHEMA supabase_migrations AUTHORIZATION postgres;
CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY,name text,statements text[]);
INSERT INTO supabase_migrations.schema_migrations SELECT lpad(i::text,14,'0'),'SYNTHETIC_OLD_HISTORY_'||i,ARRAY['-- synthetic disposable history; not a production migration']FROM generate_series(1,692)i;
"""
    for version,name,source in [('20261203060000','managed_rtn_ordinary_course_bridge',d8),('20261204070000','rtn_b93_manual_source_rule',check)]:
        ledger+=f"INSERT INTO supabase_migrations.schema_migrations VALUES('{version}','{name}',ARRAY[convert_from(decode('{source.hex()}','hex'),'UTF8')]);\n"
    fixture.psql(ledger,label='setup_synthetic_694_ledger')
    # Match the hardened Techscope with clearly synthetic rows inside this fixture only.
    organization_rows_query="SELECT coalesce(jsonb_agg(to_jsonb(x)ORDER BY id),'[]')FROM public.organizations x;"
    organization_rows_before=fixture.json(organization_rows_query,label='setup_existing_organizations_before')
    seed="""DO $v3_existing_org$BEGIN
 IF(SELECT count(*)=1 AND bool_and(jsonb_build_object('id',id,'name',name,'is_paid',is_paid,'paid_until',paid_until,'subscription_plan',subscription_plan)='{"id":"cdd87239-1b04-47c9-8cd6-7ad57af4c54b","name":"Technical pilot","is_paid":false,"paid_until":null,"subscription_plan":"free"}'::jsonb)FROM public.organizations WHERE id='cdd87239-1b04-47c9-8cd6-7ad57af4c54b')IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'V3_SETUP_EXISTING_BASELINE_ORGANIZATION_CHANGED';END IF;
END;$v3_existing_org$;
INSERT INTO public.courses SELECT(jsonb_populate_record(NULL::public.courses,to_jsonb(x)||jsonb_build_object('id','d3c00000-0000-4000-8000-000000000001','organization_id','cdd87239-1b04-47c9-8cd6-7ad57af4c54b','title','SYNTHETIC V3 PROTECTED COURSE','slug','synthetic-v3-protected'))).*FROM public.courses x LIMIT1;
INSERT INTO public.course_modules VALUES('d3c20000-0000-4000-8000-000000000001','d3c00000-0000-4000-8000-000000000001','SYNTHETIC V3 PROTECTED MODULE');
INSERT INTO public.lessons SELECT(jsonb_populate_record(NULL::public.lessons,to_jsonb(x)||jsonb_build_object('id','d3c10000-0000-4000-8000-000000000001','course_id','d3c00000-0000-4000-8000-000000000001','module_id','d3c20000-0000-4000-8000-000000000001','title','SYNTHETIC V3 PROTECTED LESSON'))).*FROM public.lessons x LIMIT1;
""".replace('LIMIT1','LIMIT 1')
    fixture.psql(seed,label='setup_synthetic_target_scope')
    organization_rows_after=fixture.json(organization_rows_query,label='setup_existing_organizations_after')
    if organization_rows_after!=organization_rows_before:raise RuntimeError('V3_SETUP_EXISTING_ORGANIZATIONS_NOT_PRESERVED')
    fixture.mark_template()
    receipt={'status':'SETUP_ONLY_NO_OLD_CASES_EXECUTED','base_inputs':plan['setup_only_inputs'],'synthetic_missing_auth_cron_tables':missing,'synthetic_legacy_ledger_rows':694,'production_ledger_history_clone':False,'source695_executed':False,'core58_or_unknown38_cases_executed':0,'protected_target_org_is_synthetic_uuid_match_only':True,'ci_bootstrap_derived_from_windows_sha256':'112b160f23d7ead004efed900f01a032f5a2a20705fd22a49d6ec112bc3e65a4','existing_baseline_organization_exact_identity_projection_guarded':True,'all_existing_organization_full_rows_preserved':True,'organizations_before_after_sha256':hashlib.sha256(json.dumps(organization_rows_before,sort_keys=True,separators=(',',':')).encode()).hexdigest()}
    (fixture.run_dir/'ACTUAL_SETUP_ONLY_RECEIPT.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8')
    return receipt
