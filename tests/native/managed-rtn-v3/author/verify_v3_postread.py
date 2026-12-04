"""Strict offline V3 receipt/postread validation. Never executes a SQL comment."""
from pathlib import Path
from datetime import datetime
from hashlib import sha256
import argparse,json,re,sys
from bind_v3 import HERE,PREFIX,PLAN_SHA,no_duplicates,read_json,unwrap,load_plan,load_actual

TOP_KEYS={'format','source_sha256','static_plan_sha256','static_anchor_sha256','current_query_sha256','capture_started_at','capture_finished_at','after_ddl_started_at','after_ddl_finished_at','before','after_ddl','receipt_stage','commit_requires_final_assertion'}
STATE_KEYS={'rows','catalog','guards'}
GUARD_KEYS={'exact83_inventory','exact4_sequence_inventory','core38','date_schema'}
MD5=re.compile(r'[a-f0-9]{32}\Z');SHA=re.compile(r'[a-f0-9]{64}\Z')

def require(test,message):
    if not test:raise ValueError(message)
def counted(value):
    return isinstance(value,dict)and set(value)=={'count','md5'}and type(value['count'])is int and value['count']>=0 and isinstance(value['md5'],str)and MD5.fullmatch(value['md5'])is not None
def validate_state(state,plan,semantic):
    require(isinstance(state,dict)and set(state)==STATE_KEYS,'State must contain exactly rows/catalog/guards')
    rows=state['rows'];require(isinstance(rows,list)and len(rows)==83,'Expected83 row groups')
    names=[]
    for r in rows:
        require(isinstance(r,dict)and set(r)=={'group_name','row_count','full_rows_md5'},'Unexpected row metadata or raw data')
        require(isinstance(r['group_name'],str)and type(r['row_count'])is int and r['row_count']>=0 and isinstance(r['full_rows_md5'],str)and MD5.fullmatch(r['full_rows_md5']),'Invalid full-row digest/count')
        names.append(r['group_name'])
    require(names==plan['exact83_groups']and len(set(names))==83,'Row set/order differs from exact scope')
    cat=state['catalog'];require(isinstance(cat,dict)and set(cat)==set(plan['catalog14_keys']),'Expected exact14 catalog groups')
    require({k:cat[k]for k in plan['static12_keys']}==semantic,'Frozen static12/old694 history changed')
    for k,v in cat.items():
        if k in {'ledger_old','functions','sequences','source_retry'}:require(counted(v),'Invalid count/fingerprint '+k)
        else:require(isinstance(v,str)and MD5.fullmatch(v),'Invalid catalog digest '+k)
    require(cat['ledger_old']['count']==694,'Old history must contain694 rows')
    require(cat['sequences']['count']==4,'Expected4 sequences')
    require(isinstance(state['guards'],dict)and set(state['guards'])==GUARD_KEYS and all(v is True for v in state['guards'].values()),'Phase schema/function/scope guard failed')

def validate_receipt(comment,plan,expected_query_sha256,expected_static_sha256,expected_semantic):
    require(isinstance(comment,str)and comment.startswith(PREFIX),'Exact receipt prefix required')
    require(len(comment.encode('utf-8'))<=1048576,'Receipt exceeds bounded size')
    require(not any(c in comment for c in ['\r','\n','\x00']),'Receipt must be one SQL-comment line')
    require(SHA.fullmatch(expected_query_sha256)and SHA.fullmatch(expected_static_sha256),'External expected hashes required')
    payload=comment[len(PREFIX):]
    value,end=json.JSONDecoder(object_pairs_hook=no_duplicates).raw_decode(payload)
    require(end==len(payload)and isinstance(value,dict)and set(value)==TOP_KEYS,'Receipt JSON keys or trailing tokens invalid')
    require(value['format']=='managed_rtn_preservation_receipt_v3','Unknown receipt format')
    require(value['source_sha256']==plan['canonical_source_sha256']and value['static_plan_sha256']==PLAN_SHA,'Source/plan mismatch')
    require(value['current_query_sha256']==expected_query_sha256,'Receipt current_query hash differs from separately reviewed actual transport')
    require(value['static_anchor_sha256']==expected_static_sha256,'Receipt static anchor mismatch')
    require(value['receipt_stage']=='after_ddl_before_ledger'and value['commit_requires_final_assertion']is True,'Receipt must not claim a stored postledger snapshot')
    names=['capture_started_at','capture_finished_at','after_ddl_started_at','after_ddl_finished_at'];times=[]
    for k in names:
        require(isinstance(value[k],str),'Capture time must be a server timestamp string')
        t=datetime.fromisoformat(value[k].replace('Z','+00:00'));require(t.tzinfo is not None,'Capture timestamp lacks timezone');times.append(t)
    require(times==sorted(times)and 0<=(times[-1]-times[0]).total_seconds()<=900,'Capture window/clock order invalid')
    validate_state(value['before'],plan,expected_semantic);validate_state(value['after_ddl'],plan,expected_semantic)
    require(value['before']==value['after_ddl'],'Actual before/afterDDL differ')
    return value

def exact_pair_semantics(definition):
    # Reuse the unchanged independently reviewed AST comparator; never parse SQL with EXECUTE.
    old=HERE.parents[1]/'unknown-date-gate-v2'
    comparator=old/'verify_unknown_postread.py'
    require(sha256(comparator.read_bytes()).hexdigest()=='682b64283bb93946ab08bf3188133a75bd187d7428ab861144347769c583f956','Reviewed old AST comparator changed')
    sys.path.insert(0,str(old))
    from verify_unknown_postread import pair_check_semantics
    return pair_check_semantics(definition)

def validate_postread(actual,static,plan,expected_query_sha256):
    require(actual['current_user']=='postgres'and actual['isolation']=='read committed'and int(actual['server_version_num'])//10000==17,'Actual postread context changed')
    row=actual['ledger695'];require(isinstance(row,dict)and set(row)=={'version','name','statement_count','source_sha256','source_bytes','receipt_comment'},'Unexpected695 row shape')
    require(row['version']=='20261204080000'and row['name']=='managed_rtn_unknown_official_date'and row['statement_count']==2,'Expected exactly new695 source+comment shape2')
    require(row['source_sha256']==plan['canonical_source_sha256']and row['source_bytes']==17064,'Canonical statement1 changed')
    require(actual['ledger_count']==695 and actual['ledger_max']=='20261204080000','Actual695 ledger is not current')
    require(actual['known_kind_constraint_absent']is True and actual['official_date_column']=={'type':'date','notnull':False,'dropped':False},'Date schema postimage changed')
    require(exact_pair_semantics(actual['pair_check_definition']),'Paired CHECK is not semantically identical to canonical84d')
    receipt=validate_receipt(row['receipt_comment'],plan,expected_query_sha256,static['static_sha256'],static['static_anchor']['semantic'])
    validate_state(actual['state'],plan,static['static_anchor']['semantic'])
    require(actual['state']==receipt['before'],'Current postread differs from preserved committed snapshot; diagnose later legitimate activity without restoring it')
    t=datetime.fromisoformat(actual['captured_at'].replace('Z','+00:00'));last=datetime.fromisoformat(receipt['after_ddl_finished_at'].replace('Z','+00:00'))
    require(t.tzinfo is not None and t>=last,'After-read capture is older than the reported migration')
    return receipt

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--actual-static',type=Path,required=True);ap.add_argument('--actual-postread',type=Path,required=True);ap.add_argument('--expected-transport-sha256',required=True);ap.add_argument('--receipt',type=Path,required=True);args=ap.parse_args()
    static=load_actual(args.actual_static);plan=load_plan();actual=unwrap(read_json(args.actual_postread),'managed_rtn_v3_postread')
    receipt=validate_postread(actual,static,plan,args.expected_transport_sha256)
    out={'status':'PASS_ACTUAL_V3_SCHEMA_AND_PRESERVATION_ONLY','source_sha256':plan['canonical_source_sha256'],'plan_sha256':PLAN_SHA,'expected_actual_transport_sha256':args.expected_transport_sha256,'static_input_sha256':sha256(args.actual_static.read_bytes()).hexdigest(),'postread_input_sha256':sha256(args.actual_postread.read_bytes()).hexdigest(),'comment_sha256':sha256(actual['ledger695']['receipt_comment'].encode()).hexdigest(),'all83_and14_before_afterDDL_current_exact':True,'old694_history_static_pinned':True,'canonical_statement1_exact_shape2':True,'receipt_is_one_nonexecuted_SQL_comment':True,'committed_row_semantics':'The stored receipt contains before/afterDDL only. Root must independently establish committed terminal success of the exact approved singleDO; that DO performs a further final assertion after695 insert. No raw postledger snapshot is claimed stored.','source_import_release_or_learner_pilot_claim':False,'external_actions':0}
    args.receipt.write_text(json.dumps(out,indent=2)+'\n',encoding='utf-8');print(json.dumps(out))

if __name__=='__main__':main()
