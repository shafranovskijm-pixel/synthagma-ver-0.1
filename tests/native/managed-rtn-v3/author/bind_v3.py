"""Offline production binding only; never queries or installs SQL."""
from pathlib import Path
from hashlib import sha256
from datetime import datetime
import argparse,json,re

HERE=Path(__file__).resolve().parent
PLAN_SHA='6c1b46a672a7fb3d26ec79ef5f0a273fbbf49781013e8336d82b20386568d889'
QUERY_SHA='f0d5585c6bd8228c302f43a2eaa1d7ef34b0598bc16965eff2389f754913573a'
TEMPLATE_SHA='d18b1336a328f866799f82ab830fc4bbbe6b37322ad635ff00a03f5615a3771a'
ACTUAL_INPUT_SHA='b7df400e95ca49baf1418e4cec65d5019401f0fe56f3f8f705a0dc9939535c82'
ACTUAL_STATIC_SHA='d8f441fb678dcbb8d76d18d522ffa9cc0311c9e1e77c771eda3ddc86cb6da754'
PREFIX='-- managed_rtn_preservation_receipt_v3 '
GATES={'CHECK4','context','ledger694','pair_absent','core38_before','coreD8_source','b93_694_source','unknown_absent','exact83_inventory','kind_check_before','known_date_before','old694_fullrows_pinned','exact4_sequence_inventory'}

def digest(b):return sha256(b).hexdigest()
def no_duplicates(pairs):
    result={}
    for k,v in pairs:
        if k in result:raise ValueError('Duplicate JSON key: '+k)
        result[k]=v
    return result
def read_json(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'),object_pairs_hook=no_duplicates)
def unwrap(obj,key):
    if key in obj:return obj[key]
    if obj.get('isError')is True:raise ValueError('Actual tool response is an error')
    obj=obj.get('structuredContent',obj)
    if set(obj)>={'rows'}and isinstance(obj['rows'],list)and len(obj['rows'])==1 and key in obj['rows'][0]:return obj['rows'][0][key]
    raise ValueError('Expected exactly one actual SELECT cell '+key)
def load_plan():
    p=read_json(HERE/'STATIC_AND_SERVER_CAPTURE_PLAN.json');s=p.pop('plan_sha256')
    if s!=PLAN_SHA or digest(json.dumps(p,sort_keys=True,separators=(',',':')).encode())!=s:raise ValueError('Frozen plan changed')
    p['plan_sha256']=s;return p
def load_actual(p):
    p=Path(p)
    if digest(p.read_bytes())!=ACTUAL_INPUT_SHA:raise ValueError('Only independently accepted actual production static response is permitted')
    a=unwrap(read_json(p),'managed_rtn_v3_static_qualification');plan=load_plan()
    if a['format']!='managed_rtn_static_qualification_v3'or a['current_user']!='postgres'or a['isolation']!='read committed'or int(a['server_version_num'])//10000!=17:raise ValueError('Actual qualification context changed')
    moment=datetime.fromisoformat(a['captured_at'].replace('Z','+00:00'))
    if moment.tzinfo is None:raise ValueError('Server timestamp must be timezone-aware')
    anchor=a['static_anchor'];canonical=a['static_canonical_text']
    if set(anchor)!={'plan_sha256','gates','preimage','semantic'}or anchor['plan_sha256']!=PLAN_SHA:raise ValueError('Actual anchor shape/plan changed')
    if json.loads(canonical,object_pairs_hook=no_duplicates)!=anchor or digest(canonical.encode())!=a['static_sha256']or a['static_sha256']!=ACTUAL_STATIC_SHA:raise ValueError('Actual server canonical proof changed')
    if set(anchor['gates'])!=GATES or any(v is not True for v in anchor['gates'].values()):raise ValueError('Static qualification failed')
    if set(anchor['semantic'])!=set(plan['static12_keys']):raise ValueError('Static12 projection changed')
    if anchor['semantic']['ledger_old']!={'count':694,'md5':'18b3dd73560e1923bcaaffa2c0045dd2'}:raise ValueError('Old694 static history changed')
    if anchor['preimage']!={'core38_count':38,'core38_full_catalog_md5':'71eb0c9bfcb850aba43bf5a99a00e32d','date_kind_constraint_md5':'e4b8e8746ba05d434b2a22e6d1089d6b'}:raise ValueError('Accepted38/CHECK preimage changed')
    return a

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--actual',type=Path,required=True);ap.add_argument('--output',type=Path,required=True);ap.add_argument('--receipt',type=Path,required=True);a=ap.parse_args()
    actual=load_actual(a.actual);template=(HERE/'STATIC_BOUND_SINGLE_DO_V3_TEMPLATE.sql').read_bytes();query=(HERE/'READONLY_STATIC_QUALIFICATION_V3.sql').read_bytes()
    if digest(template)!=TEMPLATE_SHA or digest(query)!=QUERY_SHA:raise ValueError('Reviewed template/static query changed; new independent review required')
    marker=b'__FROZEN_STATIC_ANCHOR_SHA256__'
    if template.count(marker)!=1:raise ValueError('Exactly one static literal binding required')
    bound=template.replace(marker,actual['static_sha256'].encode())
    if bound.replace(actual['static_sha256'].encode(),marker)!=template:raise ValueError('Only exact one-literal inverse permitted')
    a.output.write_bytes(bound)
    receipt={'status':'BOUND_LOCAL_ONLY_NOT_EXECUTED','template_sha256':digest(template),'static_query_sha256':digest(query),'actual_input_sha256':digest(a.actual.read_bytes()),'static_anchor_sha256':actual['static_sha256'],'static_plan_sha256':PLAN_SHA,'bound_query_sha256':digest(bound),'bound_bytes':len(bound),'exactly_one_literal_binding':True,'external_timestamp_binding':False,'external_actions':0,'note':'The runtime starts its own dynamic15minute clock after approval/static qualification. Only static schema/security and old694 history are frozen externally. This binder does not approve, install, deploy or claim receipt.'}
    a.receipt.write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8');print(json.dumps(receipt))

if __name__=='__main__':main()
