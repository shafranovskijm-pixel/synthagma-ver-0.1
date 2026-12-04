"""Six NEW exact-file transport groups only; old suites are never invoked.
Synthetic net response rows model transport guards, not a live pg_net extension.
"""
from pathlib import Path
import argparse,base64,hashlib,json,re,sys,traceback

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
OLD=HERE.parent/'managed-rtn-v3/native/linux-remaining'
sys.path.insert(0,str(OLD))
from owned_linux_pg17 import OwnedLinuxPg17
from bootstrap_v3_fixture import bootstrap
from new_v3_linux_remaining_cases import Lab

SHA=lambda raw:hashlib.sha256(raw).hexdigest()
PROD_SHA='e1eb84b1f2f8d4269d5517bf918081f4a9134aaf29dc2b48186745841935775d'
PROD_BLOB='05451226e0515aebb2f1932aaf271921efcad4ee'
TEMPLATE_SHA='3e45b81194deee3e491d539aee6a2ed86ed63986451ef43d2461e42d0a556f0b'
DDL_TRAP='EXACT_FILE_NATIVE_CANONICAL_DDL_REACHED'


def verify():
    frozen=json.loads((HERE/'FROZEN_EXACT_FILE_NATIVE.json').read_text(encoding='utf-8'))
    for name,meta in frozen['files'].items():
        p=(ROOT/name).resolve()
        if not p.is_relative_to(ROOT)or not p.is_file()or p.stat().st_size!=meta['bytes']or SHA(p.read_bytes())!=meta['sha256']:
            raise RuntimeError('EXACT_FILE_NATIVE_FROZEN_SOURCE_CHANGED:'+name)
    template=(HERE/'EXACT_FILE_TRACKED_LOADER_TEMPLATE.sql').read_bytes()
    if len(template)!=1376 or SHA(template)!=TEMPLATE_SHA:raise RuntimeError('EXACT_FILE_NATIVE_CURRENT_TEMPLATE_REQUIRED')
    return frozen,template.decode('utf-8')


def encoded_text(value):
    return "pg_catalog.convert_from(pg_catalog.decode('"+value.encode('utf-8').hex()+"','hex'),'UTF8')"


class Transport:
    def __init__(self,marker,template):
        self.template=template
        plan=json.loads((OLD.parent/'V3_NEW_NATIVE_VALIDATION_PLAN_R2.json').read_text(encoding='utf-8'))
        author_plan=json.loads((OLD.parent.parent/'author/STATIC_AND_SERVER_CAPTURE_PLAN.json').read_text(encoding='utf-8'))
        f=OwnedLinuxPg17(OLD,plan,marker,setup_mode=True)
        try:
            # SETUP ONLY: exact accepted baseline through synthetic694, no old positive/cases.
            bootstrap(f,plan,author_plan)
            f.psql("CREATE SCHEMA net AUTHORIZATION postgres;CREATE TABLE net._http_response(id bigint,status_code integer,timed_out boolean,error_msg text,content text);",label='exact_file_setup_synthetic_net_model')
        finally:f.stop()
        self.lab=Lab(marker)
        self.out=self.lab.f.run_dir/'exact-file-transport-cases'
        self.out.mkdir(exist_ok=False)
        self.lab.out=self.out
        self.groups=[];self.variants=[];self.request_serial=910000
        self.plan=json.loads((HERE/'PLAN.json').read_text(encoding='utf-8'))
        (self.out/'SYNTHETIC_TRANSPORT_LIMITS.json').write_text(json.dumps({'setup':'accepted bootstrap694 only; no old positive or run_all invoked','net_model':'five used columns, nonunique id deliberately allows duplicate guard test; not actual pg_net schema/HTTP/extension','old_suites_executed':0,'lab_only_variants':'actual lab R3 ledger digest/static anchor are already accepted substitutions; outer expectedGitBlob/size/SHA/requestID only; production template/R3 untouched','runtime_lifecycle':'root-approved unchanged lifecycle owns exact CID; adapter attaches only'},indent=2),encoding='utf-8')

    def fresh(self,label,negative):
        db=self.lab.clone(label)
        if negative:
            # New LAB-only trap: old inner-current_query marker would be false for OUTER.
            self.lab.f.psql("CREATE FUNCTION lab.exact_file_ddl_trap()RETURNS event_trigger LANGUAGE plpgsql AS $t$BEGIN IF TG_TAG='ALTER TABLE'THEN RAISE EXCEPTION '"+DDL_TRAP+"';END IF;END;$t$;CREATE EVENT TRIGGER exact_file_native_ddl_trap ON ddl_command_start EXECUTE FUNCTION lab.exact_file_ddl_trap();",db,label=label+'_new_unconditional_lab_ddl_trap')
        else:
            self.lab.f.psql("CREATE SCHEMA exact_file_evil;CREATE DOMAIN exact_file_evil.record AS pg_catalog.text CHECK(VALUE='never');CREATE DOMAIN exact_file_evil.text AS pg_catalog.text CHECK(VALUE='never');CREATE FUNCTION exact_file_evil.set_config(pg_catalog.text,pg_catalog.text,pg_catalog.bool)RETURNS pg_catalog.text LANGUAGE plpgsql AS $e$BEGIN RAISE EXCEPTION 'EXACT_FILE_HOSTILE_SET_CONFIG';END;$e$;CREATE FUNCTION exact_file_evil.sha256(pg_catalog.bytea)RETURNS pg_catalog.bytea LANGUAGE plpgsql AS $e$BEGIN RAISE EXCEPTION 'EXACT_FILE_HOSTILE_SHA';END;$e$;CREATE FUNCTION exact_file_evil.json_field(pg_catalog.jsonb,pg_catalog.text)RETURNS pg_catalog.text LANGUAGE plpgsql AS $e$BEGIN RAISE EXCEPTION 'EXACT_FILE_HOSTILE_JSON_OPERATOR';END;$e$;CREATE OPERATOR exact_file_evil.->> (LEFTARG=pg_catalog.jsonb,RIGHTARG=pg_catalog.text,PROCEDURE=exact_file_evil.json_field);",db,label=label+'_hostile_initial_path_objects')
        q=self.lab.qual(db,label)
        before=self.lab.state(db,'before',label+'_before')
        inner=self.lab.bind(q)
        assert SHA(inner.encode())!=PROD_SHA,'LAB_VARIANT_MUST_NOT_PRETEND_PRODUCTION_PAYLOAD'
        self.request_serial+=1
        raw=inner.encode('utf-8');blob=hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
        size=len(raw);digest=SHA(raw);request=self.request_serial
        outer=self.template
        replacements=[("'"+PROD_BLOB+"'","'"+blob+"'",1),("'size' IS DISTINCT FROM '65514'","'size' IS DISTINCT FROM '"+str(size)+"'",1),("octet_length(s) IS DISTINCT FROM 65514","octet_length(s) IS DISTINCT FROM "+str(size),1),("'"+PROD_SHA+"'","'"+digest+"'",1),('id=__REQUEST_ID__','id='+str(request),2)]
        for old,new,count in replacements:
            assert outer.count(old)==count,(old,outer.count(old));outer=outer.replace(old,new)
        inverse=outer
        for old,new,count in reversed(replacements):
            assert inverse.count(new)==count,(new,inverse.count(new));inverse=inverse.replace(new,old)
        assert inverse==self.template
        metadata={'sha':blob,'encoding':'base64','size':size,'content':base64.b64encode(raw).decode('ascii')}
        (self.out/(label+'_lab_payload.sql')).write_bytes(raw)
        (self.out/(label+'_lab_binding.json')).write_text(json.dumps({'production_template_sha256':TEMPLATE_SHA,'production_source_not_executed':True,'lab_inner_sha256':digest,'lab_inner_bytes':size,'lab_git_blob_id':blob,'request_id':request,'lab_outer_sha256':SHA(outer.encode()),'outer_expected_literal_inverse_exact':True,'canonical695_source_sha256':self.lab.ap['canonical_source_sha256'],'no_production_inner_rewrite':True},indent=2),encoding='utf-8')
        return db,q,before,inner,outer,metadata,request

    def insert_response(self,db,label,request,metadata,status=200,timed_out=False,error=None,copies=1):
        value=json.dumps(metadata,separators=(',',':'))
        status_sql='NULL'if status is None else str(status)
        timeout_sql='NULL'if timed_out is None else 'true'if timed_out else 'false'
        error_sql='NULL'if error is None else encoded_text(error)
        for i in range(copies):
            self.lab.f.psql('INSERT INTO net._http_response VALUES('+str(request)+','+status_sql+','+timeout_sql+','+error_sql+','+encoded_text(value)+');',db,label=label+'_synthetic_response_'+str(i))
        count=self.lab.f.json('SELECT to_jsonb(count(*))FROM net._http_response WHERE id='+str(request)+';',db,label=label+'_actual_response_count')
        assert count==copies

    def success(self):
        label='nested_success_hostile_path'
        db,q,before,inner,outer,metadata,request=self.fresh(label,False)
        control=self.lab.f.wire_sequence(["SET search_path=exact_file_evil,public,pg_catalog;","SELECT '{}'::pg_catalog.jsonb ->> 'sha'::pg_catalog.text;"],db,label+'_hostile_operator_negative_control',allow_failure=True)
        assert control.returncode!=0 and len(control.backend_errors)==1 and control.backend_errors[0].get('C')=='P0001'and control.backend_errors[0].get('M')=='EXACT_FILE_HOSTILE_JSON_OPERATOR',control.backend_errors
        assert self.lab.rollback_check(db,q,label+'_after_hostile_control')==before
        self.insert_response(db,label,request,metadata)
        prefix='SET search_path=exact_file_evil,public,pg_catalog;\n'
        result=self.lab.execute(db,outer,label,prefix)
        assert result.returncode==0,result.stderr.decode('utf-8','replace')
        detail=self.lab.check_success(db,q,outer,label)
        actual=self.lab.success[3]
        receipt=self.lab.success[4]
        assert receipt['before']==before
        assert receipt['current_query_sha256']==SHA(outer.encode())!=SHA(inner.encode())
        try:self.lab.v.validate_postread(actual,q,self.lab.ap,SHA(inner.encode()))
        except ValueError:pass
        else:raise AssertionError('INNER_QUERY_DIGEST_WRONGLY_ACCEPTED')
        return detail|{'receipt_query_digest_is_actual_outer_not_inner':True,'inner_expected_digest_rejected':True,'hostile_initial_path_set_in_separate_wire_query':True,'loader_first_BEGIN_path_hardening_and_qualified_record_succeeded':True,'hostile_unqualified_json_operator_negative_control_actual_P0001':True,'old_positive_case_executed':False}

    def negative(self,label,kind):
        db,q,before,inner,outer,metadata,request=self.fresh(label,True)
        expected='RTN_FILE_HTTP_NOT_OK';kwargs={}
        if kind=='corrupt_payload':
            raw=bytearray(inner.encode());at=raw.index(b'-- Additive follow-up only.');raw[at]=ord('X')
            metadata['content']=base64.b64encode(raw).decode();assert len(raw)==len(inner.encode())and SHA(raw)!=SHA(inner.encode())
            expected='RTN_FILE_BYTE_HASH_MISMATCH'
        elif kind=='http_status':kwargs['status']=503
        elif kind=='http_error':kwargs['error']='SYNTHETIC_HTTP_ERROR'
        elif kind=='http_timed_out':kwargs['timed_out']=True
        elif kind=='http_timeout_null':kwargs['timed_out']=None
        elif kind=='absent_id':kwargs['copies']=0;expected='RTN_FILE_RESPONSE_COUNT'
        elif kind=='duplicate_id':kwargs['copies']=2;expected='RTN_FILE_RESPONSE_COUNT'
        elif kind=='blob_sha':metadata['sha']='0'*40;expected='RTN_FILE_BLOB_IDENTITY'
        elif kind=='blob_encoding':metadata['encoding']='utf8';expected='RTN_FILE_BLOB_IDENTITY'
        elif kind=='blob_size':metadata['size']+=1;expected='RTN_FILE_BLOB_IDENTITY'
        else:raise AssertionError(kind)
        self.insert_response(db,label,request,metadata,**kwargs)
        result=self.lab.execute(db,outer,label)
        errors=result.backend_errors
        assert result.returncode!=0 and len(errors)==1 and errors[0].get('C')=='P0001'and errors[0].get('M')==expected,errors
        assert DDL_TRAP not in result.stderr.decode('utf-8','replace')
        after=self.lab.rollback_check(db,q,label+'_rollback')
        assert after==before
        return {'variant':kind,'actual_sqlstate':'P0001','exact_error':expected,'new_unconditional_lab_ddl_trap_not_reached':True,'all83_catalog14_and_core38_old694_exact':True,'new695_absent':True,'canonical_source_unchanged':True}

    def record(self,name,variants):
        results=[]
        try:
            for label,kind in variants:
                detail=self.success()if kind=='success'else self.negative(label,kind)
                row={'name':label,'pass':True,'detail':detail};results.append(row);self.variants.append(row)
            group={'name':name,'pass':True,'variants':results}
        except BaseException as error:
            group={'name':name,'pass':False,'completed_variants':results,'error':str(error),'traceback':traceback.format_exc()}
        self.groups.append(group)
        (self.out/'ACTUAL_NEW_TRANSPORT_PROGRESS.json').write_text(json.dumps(self.groups,indent=2),encoding='utf-8')
        print(json.dumps({'name':name,'pass':group['pass'],'error':group.get('error')}),flush=True)
        return group['pass']

    def run(self):
        groups=[('exact_file.nested_success_outer_receipt',[('nested_success_hostile_path','success')]),('exact_file.corrupt_payload_before_ddl',[('corrupt_same_size_payload','corrupt_payload')]),('exact_file.http_not_ok_before_ddl',[('http_status_503','http_status'),('http_error_nonnull','http_error'),('http_timed_out_true','http_timed_out'),('http_timed_out_null','http_timeout_null')]),('exact_file.absent_response_id',[('absent_response_id','absent_id')]),('exact_file.duplicate_response_id',[('duplicate_response_id','duplicate_id')]),('exact_file.blob_identity_before_ddl',[('blob_sha_wrong','blob_sha'),('blob_encoding_wrong','blob_encoding'),('blob_size_wrong','blob_size')])]
        assert [name for name,_ in groups]==self.plan['group_names']
        for name,variants in groups:
            if not self.record(name,variants):break
        passed=len(self.groups)==6 and all(g['pass']for g in self.groups)
        final={'status':'PASS_SIX_NEW_EXACT_FILE_TRANSPORT_GROUPS_ONLY'if passed else'FAILED_OR_INCOMPLETE_NOT_TRANSPORT_ACCEPTANCE','groups_expected':6,'groups_executed':len(self.groups),'groups_passed':sum(g['pass']for g in self.groups),'variants_expected':11,'variants_passed':len(self.variants),'template_sha256':TEMPLATE_SHA,'production_inner_bound_sha256':PROD_SHA,'canonical695_source_sha256':self.lab.ap['canonical_source_sha256'],'fixture_run_id':self.lab.f.run_id,'container_id':self.lab.f.marker['container_id'],'system_identifier':self.lab.f.identity['system_identifier'],'old_31_or38_or58_cases_executed':0,'old_positive_setup_case_executed':0,'actual_pg_net_extension_or_internet_delivery_proven':False,'official_tracked_provider_route_proven':False,'production_executions':0,'paid_calls':0,'host_packages_installed':0,'ephemeral_ci_dependency':'same accepted pglast==7.25 Linux wheel only','groups':self.groups}
        (self.out/'ACTUAL_EXACT_FILE_NATIVE_FINAL.json').write_text(json.dumps(final,indent=2),encoding='utf-8')
        output=ROOT/'outputs/managed-rtn-exact-file-native';output.mkdir(parents=True,exist_ok=True)
        (output/'ACTUAL_EXACT_FILE_NATIVE_FINAL.json').write_text(json.dumps(final,indent=2),encoding='utf-8')
        print(json.dumps({k:v for k,v in final.items()if k!='groups'}),flush=True)
        return passed


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--verify-only',action='store_true');parser.add_argument('--marker');args=parser.parse_args()
    frozen,template=verify()
    if args.verify_only:
        print(json.dumps({'status':'LOCAL_SOURCE_PINS_VERIFIED_NO_SQL','template_sha256':TEMPLATE_SHA,'old_cases_executed':0}),flush=True);return
    if not args.marker:parser.error('--marker required for native execution')
    transport=None
    try:
        transport=Transport(args.marker,template)
        if not transport.run():raise SystemExit(1)
    finally:
        if transport:transport.lab.f.stop()

if __name__=='__main__':main()
