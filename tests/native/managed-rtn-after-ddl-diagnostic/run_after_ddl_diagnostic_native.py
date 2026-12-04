"""NEW after-DDL diagnostic R1 checks only. No old suite or production execution."""
from pathlib import Path
import argparse,hashlib,json,sys,traceback

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
OLD=HERE.parent/'managed-rtn-v3/native/linux-remaining'
sys.path.insert(0,str(OLD))
from owned_linux_pg17 import OwnedLinuxPg17
from bootstrap_v3_fixture import bootstrap
from new_v3_linux_remaining_cases import Lab

SHA=lambda b:hashlib.sha256(b).hexdigest()
TEMPLATE_SHA='88e45135fd5fc7a873883ca33dcab7af24fa28a757487d5315c438d06714f897'
BOUND_SHA='2bbdae32d0bb18b30e005977988f770c0fd3bb781ab097bdc95892266429c4d6'
PROD_LEDGER='18b3dd73560e1923bcaaffa2c0045dd2'
ANCHOR='d8f441fb678dcbb8d76d18d522ffa9cc0311c9e1e77c771eda3ddc86cb6da754'
MARKER='__FROZEN_STATIC_ANCHOR_SHA256__'
PREFIX='V3_AFTER_DDL_PRESERVATION_FAILED: '
PRIVATE='DIAG_SYNTHETIC_PRIVATE_email@example.invalid_12345678-1234-4234-8234-123456789abc'
AFTER=" v_after_started:=clock_timestamp();EXECUTE v_state_sql INTO STRICT v_after USING 'after';v_after_finished:=clock_timestamp();"
BEFORE_DDL=' -- V3_NATIVE_SEAM_BEFORE_DDL: comments only; production has no injected clock or writes.'
AGG='   SELECT pg_catalog.string_agg(name,\',\' ORDER BY name COLLATE"C")INTO v_diagnostic FROM paths;'


def verify():
    freeze=json.loads((HERE/'FROZEN_DIAGNOSTIC_NATIVE.json').read_text(encoding='utf-8'))
    for name,meta in freeze['files'].items():
        p=(ROOT/name).resolve()
        if not p.is_relative_to(ROOT)or not p.is_file()or p.stat().st_size!=meta['bytes']or SHA(p.read_bytes())!=meta['sha256']:
            raise RuntimeError('DIAG_FROZEN_SOURCE_CHANGED:'+name)
    raw=(HERE/'DIAGNOSTIC_R1_TEMPLATE.sql').read_bytes()
    assert len(raw)==72690 and SHA(raw)==TEMPLATE_SHA
    text=raw.decode('utf-8');assert text.count(MARKER)==1
    assert SHA(text.replace(MARKER,ANCHOR).encode())==BOUND_SHA
    assert text.count(AFTER)==1 and text.count(BEFORE_DDL)==1 and text.count(AGG)==1
    start=text.index(" IF v_after IS DISTINCT FROM v_before THEN\n");end=text.index(" IF v_after_started<v_before_finished",start)
    original=text[:start]+" IF v_after IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'V3_AFTER_DDL_PRESERVATION_FAILED';END IF;\n"+text[end:]
    original=original.replace("\n v_diagnostic pg_catalog.text;","")
    assert SHA(original.encode())=='d18b1336a328f866799f82ab830fc4bbbe6b37322ad635ff00a03f5615a3771a'
    return text


class Diagnostic:
    def __init__(self,marker,template):
        self.template=template
        plan=json.loads((OLD.parent/'V3_NEW_NATIVE_VALIDATION_PLAN_R2.json').read_text(encoding='utf-8'))
        ap=json.loads((OLD.parent.parent/'author/STATIC_AND_SERVER_CAPTURE_PLAN.json').read_text(encoding='utf-8'))
        f=OwnedLinuxPg17(OLD,plan,marker,setup_mode=True)
        try:bootstrap(f,plan,ap)
        finally:f.stop()
        self.lab=Lab(marker)
        self.out=self.lab.f.run_dir/'after-ddl-diagnostic-r1-cases';self.out.mkdir(exist_ok=False);self.lab.out=self.out
        self.groups=[];self.variants=[]

    @staticmethod
    def replace_one(text,old,new):
        assert text.count(old)==1,old
        result=text.replace(old,new)
        assert result.count(new)==1 and result.replace(new,old)==text
        return result

    def bind(self,q):
        assert self.template.count(PROD_LEDGER)==1 and self.template.count(MARKER)==1
        bound=self.template.replace(PROD_LEDGER,self.lab.ledger['md5']).replace(MARKER,q['static_sha256']).rstrip('\r\n')
        inverse=bound.replace(q['static_sha256'],MARKER).replace(self.lab.ledger['md5'],PROD_LEDGER)
        assert inverse==self.template.rstrip('\r\n')
        return bound

    def fresh(self,label):
        db=self.lab.clone(label);q=self.lab.qual(db,label);before=self.lab.state(db,'before',label+'_before');sql=self.bind(q)
        assert all(v is True for v in before['guards'].values())and before['catalog']['ledger_old']==self.lab.ledger
        (self.out/(label+'_binding.json')).write_text(json.dumps({'template_sha256':TEMPLATE_SHA,'production_bound_sha256':BOUND_SHA,'lab_query_sha256':SHA(sql.encode()),'lab_only_694_md5_and_static_binding_inverse_exact':True,'canonical_source_sha256':self.lab.ap['canonical_source_sha256'],'old_suites_run':0},indent=2),encoding='utf-8')
        return db,q,before,sql

    def success(self):
        label='new_diagnostic_success';db,q,before,sql=self.fresh(label)
        result=self.lab.execute(db,sql,label);assert result.returncode==0,result.stderr.decode('utf-8','replace')
        detail=self.lab.check_success(db,q,sql,label)
        assert self.lab.success[4]['before']==before
        return detail|{'new_diagnostic_version_control':True,'old_positive_case_invoked':False,'diagnostic_branch_not_entered_on_equal_snapshots':True}

    def row_fault(self):
        index=self.lab.ap['exact83_groups'].index('public.courses')
        return " v_after:=pg_catalog.jsonb_set(v_after,'{rows,"+str(index)+",full_rows_md5}',pg_catalog.to_jsonb('"+PRIVATE+"'::pg_catalog.text));"

    def catalog_fault(self):
        return " v_after:=pg_catalog.jsonb_set(v_after,'{catalog,functions,md5}',pg_catalog.to_jsonb('"+PRIVATE+"'::pg_catalog.text));"

    def guard_fault(self):return " v_after:=pg_catalog.jsonb_set(v_after,'{guards,core38}','false'::pg_catalog.jsonb);"

    def negative(self,label,fault,paths,constructor=False,physical=False):
        db,q,before,sql=self.fresh(label)
        original=sql
        if physical:
            injection="\n UPDATE public.courses SET title=title||' "+PRIVATE+"'WHERE id='d3c00000-0000-4000-8000-000000000001';"
            sql=self.replace_one(sql,BEFORE_DDL,BEFORE_DDL+injection)
        else:sql=self.replace_one(sql,AFTER,AFTER+'\n'+fault)
        if constructor:
            forced='   SELECT (1/0)::pg_catalog.text INTO v_diagnostic FROM paths;'
            sql=self.replace_one(sql,AGG,forced)
        # Reverse only the explicitly disclosed LAB faults; production diagnostics stay immutable.
        inverse=sql
        if constructor:inverse=inverse.replace(forced,AGG)
        inverse=inverse.replace(BEFORE_DDL+injection,BEFORE_DDL)if physical else inverse.replace(AFTER+'\n'+fault,AFTER)
        assert inverse==original
        (self.out/(label+'_fault_inverse.json')).write_text(json.dumps({'lab_only_fault':True,'after_actual_snapshot_before_original_IF':not physical,'physical_same_transaction_course_write':physical,'constructor_aggregate_1_div_0_fault':constructor,'inverse_restores_exact_lab_bound':True,'query_sha256':SHA(sql.encode()),'expected_message':PREFIX+paths},indent=2),encoding='utf-8')
        result=self.lab.execute(db,sql,label);errors=result.backend_errors
        assert result.returncode!=0 and len(errors)==1 and errors[0].get('C')=='P0001'and errors[0].get('M')==PREFIX+paths,errors
        primary='\n'.join(errors[0].get(k,'')for k in ('M','D','H'))
        for secret in (PRIVATE,'email@example.invalid','12345678-1234-4234-8234-123456789abc'):
            assert secret not in primary,'PRIVATE_VALUE_IN_PRIMARY_DIAGNOSTIC_FIELDS'
        after=self.lab.rollback_check(db,q,label+'_rollback');assert after==before
        return {'actual_sqlstate':'P0001','exact_primary_message':errors[0]['M'],'primary_M_D_H_no_synthetic_private_values':True,'context_W_or_saved_fixture_SQL_not_claimed_sanitized':True,'all83_catalog14_core38_and_old694_exact_after_rollback':True,'new695_and_receipt_absent':True,'lab_fault_inverse_exact':True}

    def record(self,name,items):
        results=[]
        try:
            for label,kind in items:
                if kind=='success':detail=self.success()
                elif kind=='row':detail=self.negative(label,self.row_fault(),'rows.public.courses')
                elif kind=='catalog':detail=self.negative(label,self.catalog_fault(),'catalog.functions')
                elif kind=='guard':detail=self.negative(label,self.guard_fault(),'guards.core38')
                elif kind=='combined':detail=self.negative(label,self.row_fault()+'\n'+self.catalog_fault()+'\n'+self.guard_fault(),'catalog.functions,guards.core38,rows.public.courses')
                elif kind=='scalar_rows':detail=self.negative(label," v_after:=pg_catalog.jsonb_set(v_after,'{rows}',pg_catalog.to_jsonb('"+PRIVATE+"'::pg_catalog.text));",'state.shape')
                elif kind=='missing_row':detail=self.negative(label," v_after:=pg_catalog.jsonb_set(v_after,'{rows}',(v_after->'rows')-0);",'state.shape')
                elif kind=='duplicate_row':detail=self.negative(label," v_after:=pg_catalog.jsonb_set(v_after,'{rows}',(v_after->'rows')||pg_catalog.jsonb_build_array(v_after->'rows'->0));",'state.shape')
                elif kind=='unknown_row':detail=self.negative(label," v_after:=pg_catalog.jsonb_set(v_after,'{rows,0,group_name}',pg_catalog.to_jsonb('"+PRIVATE+"'::pg_catalog.text));",'state.shape')
                elif kind=='catalog_unknown_key':detail=self.negative(label," v_after:=pg_catalog.jsonb_set(v_after,'{catalog}',(v_after->'catalog')||pg_catalog.jsonb_build_object('"+PRIVATE+"','"+PRIVATE+"'));",'state.shape')
                elif kind=='guard_wrong_type':detail=self.negative(label," v_after:=pg_catalog.jsonb_set(v_after,'{guards,core38}',pg_catalog.to_jsonb('"+PRIVATE+"'::pg_catalog.text));",'state.shape')
                elif kind=='root_unknown_key':detail=self.negative(label," v_after:=v_after||pg_catalog.jsonb_build_object('"+PRIVATE+"','"+PRIVATE+"');",'state.shape')
                elif kind=='reorder':detail=self.negative(label," v_after:=pg_catalog.jsonb_set(v_after,'{rows}',(SELECT pg_catalog.jsonb_agg(value ORDER BY ord DESC)FROM pg_catalog.jsonb_array_elements(v_after->'rows')WITH ORDINALITY z(value,ord)));",'state.unclassified')
                elif kind=='constructor':detail=self.negative(label,self.guard_fault(),'state.unclassified',constructor=True)
                elif kind=='physical':detail=self.negative(label,'','rows.public.courses',physical=True)
                else:raise AssertionError(kind)
                result={'name':label,'pass':True,'detail':detail};results.append(result);self.variants.append(result)
            group={'name':name,'pass':True,'variants':results}
        except BaseException as error:group={'name':name,'pass':False,'completed_variants':results,'error':str(error),'traceback':traceback.format_exc()}
        self.groups.append(group);(self.out/'ACTUAL_DIAGNOSTIC_PROGRESS.json').write_text(json.dumps(self.groups,indent=2),encoding='utf-8')
        print(json.dumps({'name':name,'pass':group['pass'],'error':group.get('error')}),flush=True);return group['pass']

    def run(self):
        groups=[('diagnostic.new_version_success',[('new_diagnostic_success','success')]),('diagnostic.fixed_paths_exact',[('fixed_row','row'),('fixed_catalog','catalog'),('fixed_guard','guard'),('fixed_combined_sorted','combined')]),('diagnostic.shape_duplicate_unknown_failclosed',[('shape_scalar_rows','scalar_rows'),('shape_missing_row','missing_row'),('shape_duplicate_row','duplicate_row'),('shape_unknown_row','unknown_row'),('shape_catalog_unknown','catalog_unknown_key'),('shape_guard_type','guard_wrong_type'),('shape_root_unknown','root_unknown_key')]),('diagnostic.reordered_rows_unclassified',[('reordered_rows_only','reorder')]),('diagnostic.constructor_exception_unclassified',[('constructor_division_by_zero','constructor')]),('diagnostic.real_row_drift_rollback',[('physical_course_row_drift','physical')])]
        for name,items in groups:
            if not self.record(name,items):break
        passed=len(self.groups)==6 and all(g['pass']for g in self.groups)and len(self.variants)==15
        final={'status':'PASS_NEW_DIAGNOSTIC_R1_SIX_GROUPS_ONLY'if passed else'FAILED_OR_INCOMPLETE_NOT_NATIVE_ACCEPTANCE','groups_expected':6,'groups_passed':sum(g['pass']for g in self.groups),'variants_expected':15,'variants_passed':len(self.variants),'template_sha256':TEMPLATE_SHA,'production_bound_sha256':BOUND_SHA,'canonical_source_sha256':self.lab.ap['canonical_source_sha256'],'fixture_run':self.lab.f.run_id,'container_id':self.lab.f.marker['container_id'],'system_identifier':self.lab.f.identity['system_identifier'],'old38_31_58_or6_groups_run':0,'old_positive_or_bootstrap_regression_suite_run':0,'bootstrap694_is_setup_only':True,'privacy_limit':'Only primary backend M/D/H are asserted value-free; raw fixture query/context W may show synthetic injected literals.','production_executions':0,'paid_calls':0,'host_packages_installed':0,'ephemeral_ci_dependency':'unchanged accepted pglast==7.25 hashed Linux wheel','groups':self.groups}
        (self.out/'ACTUAL_DIAGNOSTIC_NATIVE_FINAL.json').write_text(json.dumps(final,indent=2),encoding='utf-8')
        output=ROOT/'outputs/managed-rtn-after-ddl-diagnostic-native';output.mkdir(parents=True,exist_ok=True);(output/'ACTUAL_DIAGNOSTIC_NATIVE_FINAL.json').write_text(json.dumps(final,indent=2),encoding='utf-8')
        print(json.dumps({k:v for k,v in final.items()if k!='groups'}),flush=True);return passed


def main():
    p=argparse.ArgumentParser();p.add_argument('--verify-only',action='store_true');p.add_argument('--marker');a=p.parse_args();template=verify()
    if a.verify_only:print(json.dumps({'status':'DIAGNOSTIC_SOURCE_PINS_PASS_NO_SQL','native_cases_run':0}),flush=True);return
    if not a.marker:p.error('--marker required')
    lab=None
    try:
        lab=Diagnostic(a.marker,template)
        if not lab.run():raise SystemExit(1)
    finally:
        if lab:lab.lab.f.stop()

if __name__=='__main__':main()
