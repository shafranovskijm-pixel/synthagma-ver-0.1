"""Compose only actual bounded SELECT evidence; prepare one offline bound file.

No DB/HTTP/Git/browser/install calls. --prepare emits the server-canonical SELECT,
which root must execute independently. --bind requires that real saved result.
"""
from __future__ import annotations
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
from prepare_unknown_gate_v2 import HERE, CORE_SHA, SOURCE_SHA, literal, sha, unwrap


def load_plan() -> dict:
    p = json.loads((HERE/'QUALIFICATION_SPLIT_PLAN.json').read_text(encoding='utf-8'))
    d = dict(p);h = d.pop('plan_sha256')
    if sha(json.dumps(d,sort_keys=True,separators=(',',':')).encode()) != h:
        raise ValueError('Frozen qualification plan changed')
    if p['core_sha256'] != CORE_SHA or p['source_sha256'] != SOURCE_SHA or p['required_ledger'] != 694 or p['group_count'] != 83 or len(set(p['exact_groups'])) != 83:
        raise ValueError('Unknown source/ledger/D8 or exact83 scope required')
    return p


def stamp(value: str) -> datetime:
    if not isinstance(value,str) or not re.fullmatch(r'[0-9T:+.Z-]+',value):
        raise ValueError('Actual server timestamp required')
    d = datetime.fromisoformat(value.replace('Z','+00:00'))
    if d.tzinfo is None:
        raise ValueError('Actual zoned timestamp required')
    return d


def fresh(value: str) -> None:
    age = (datetime.now(timezone.utc)-stamp(value)).total_seconds()
    if age < -30 or age > 900:
        raise ValueError('Every actual capture must be no more than15minutes old')


def compose(meta: dict, catalog: dict, batches: list[dict], plan: dict) -> dict:
    for k in ('ledger694','unknown_migration_absent','coreD8_exact','b93_694_source_exact','all38_functions_owner_acl_exact','pair_check_absent'):
        if meta.get(k) is not True:
            raise ValueError('Actual metadata qualification failed: '+k)
    if not str(meta.get('server_version_num','')).startswith('17'):
        raise ValueError('Fresh metadata must still be qualified PostgreSQL17')
    check4 = "CHECK (trusted_anchor_rule = ANY (ARRAY['a1'::text, 'energy-xlsx'::text, 'b1-1'::text, 'b9-3'::text]))"
    if meta.get('check4_definition') != check4:
        raise ValueError('Fresh actual CHECK4 changed')
    if meta.get('core38_count') != 38 or not re.fullmatch('[a-f0-9]{32}',meta.get('core38_catalog_md5','')):
        raise ValueError('Atomic qualified core38 fingerprint missing')
    if meta['official_date_column'] != {'type':'date','notnull':True,'dropped':False}:
        raise ValueError('Known-date column preimage changed')
    if set(meta.get('bridge_counts',{})) != {'organization_services','course_configs','source_evidence','binding_revisions','course_heads','assignment_links'}:
        raise ValueError('All six live bridge counts required')
    actual_groups = sorted(x['schema']+'.'+x['name'] for x in meta['tables'])
    if actual_groups != plan['exact_groups'] or len(actual_groups) != 83:
        raise ValueError('Fresh actual83 inventory changed')
    for part in [meta,catalog,*batches]:
        if part.get('current_user') != 'postgres' or part.get('isolation') != 'read committed' or part.get('qualification_plan_sha256') != plan['plan_sha256']:
            raise ValueError('Actual part authority/plan changed')
        fresh(part['captured_at'])
    if meta.get('hash_representation') != plan['hash_representation']:
        raise ValueError('Actual hash representation changed')
    snapshot = catalog['snapshot']
    if set(snapshot) != set(plan['catalog_keys']):
        raise ValueError('Complete normalized protected catalog required')
    expected = {x['number']:x for x in plan['batches']}
    seen = set();rows = []
    for batch in batches:
        n = batch['batch_number']
        if type(n) is not int or n in seen or n not in expected:
            raise ValueError('Unexpected/duplicate batch')
        seen.add(n);groups = batch['groups']
        names = [x['group_name'] for x in groups]
        if len(names) != len(set(names)) or set(names) != set(expected[n]['groups']):
            raise ValueError('Exact per-batch groups required')
        for row in groups:
            if set(row) != {'group_name','row_count','full_rows_md5'} or type(row['row_count']) is not int or row['row_count'] < 0 or not re.fullmatch('[a-f0-9]{32}',row['full_rows_md5']):
                raise ValueError('Invalid full-row digest')
        rows.extend(groups)
    if seen != set(expected) or sorted(x['group_name'] for x in rows) != plan['exact_groups']:
        raise ValueError('All11 actual batches/exact83 groups required')
    by_name = {x['group_name']:x['row_count'] for x in rows}
    if any(by_name['managed_rtn_course_private.'+k] != v for k,v in meta['bridge_counts'].items()):
        raise ValueError('Live bridge counts changed between parts')
    if snapshot['ledger_old']['count'] != 694:
        raise ValueError('Full old ledger694 required')
    times = [x['captured_at'] for x in [meta,catalog,*batches]]
    oldest = min(times,key=stamp);latest = max(times,key=stamp)
    result = {'captured_at':oldest,'capture_window':{'first':oldest,'last':latest},'core38_catalog_md5':meta['core38_catalog_md5'],'metadata':meta,'snapshot':{**snapshot,'rows':sorted(rows,key=lambda x:x['group_name'])},'plan_sha256':plan['plan_sha256']}
    return result


def prepare(args) -> None:
    if not args.metadata or not args.catalog or not args.batch:
        raise ValueError('--prepare needs actual --metadata --catalog and11 --batch files')
    plan = load_plan()
    meta = unwrap(args.metadata,'managed_unknown_694_inventory')
    catalog = unwrap(args.catalog,'managed_unknown_catalog')
    batches = [unwrap(p,'managed_unknown_rows_batch')for p in args.batch]
    q = compose(meta,catalog,batches,plan)
    q['capture_file_sha256'] = {str(p):sha(p.read_bytes())for p in [args.metadata,args.catalog,*args.batch]}
    actual = HERE/'ACTUAL_COMPOSED_UNKNOWN_QUALIFICATION.json'
    actual.write_text(json.dumps({'managed_unknown_qualification':q},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    payload = json.dumps(q['snapshot'],ensure_ascii=False,separators=(',',':'))
    if '$unknown_actual_snapshot$' in payload:
        raise ValueError('Dollar delimiter collision')
    request = f"""-- READ ONLY. Server canonicalization of ALREADY actual captured JSON; not a new source/data check and not a new freshness date.
WITH v AS(SELECT $unknown_actual_snapshot${payload}$unknown_actual_snapshot$::text AS actual_payload)
SELECT jsonb_build_object('captured_at',clock_timestamp(),'current_user',current_user,'qualification_file_sha256','{sha(actual.read_bytes())}','snapshot_input_sha256',encode(sha256(convert_to(actual_payload,'UTF8')),'hex'),'expected_snapshot_md5',md5(actual_payload::jsonb::text))AS managed_unknown_server_fingerprint FROM v;
"""
    (HERE/'SERVER_CANONICAL_FINGERPRINT_REQUEST.sql').write_text(request,encoding='utf-8')
    print(json.dumps({'status':'PREPARED_ACTUAL_NOT_EXECUTED','qualification_sha256':sha(actual.read_bytes()),'oldest':q['captured_at'],'groups':83,'next':'Root executes server-canonical SELECT and saves its actual response; freshness remains oldest13part capture'}))


def bind(args) -> None:
    actual = HERE/'ACTUAL_COMPOSED_UNKNOWN_QUALIFICATION.json'
    q = unwrap(actual,'managed_unknown_qualification')
    fresh(q['captured_at'])
    proof = unwrap(args.server_proof,'managed_unknown_server_fingerprint')
    if proof.get('current_user') != 'postgres' or proof.get('qualification_file_sha256') != sha(actual.read_bytes()) or not re.fullmatch('[a-f0-9]{32}',proof.get('expected_snapshot_md5','')):
        raise ValueError('Real server-canonical proof must refer to this exact qualification')
    request = (HERE/'SERVER_CANONICAL_FINGERPRINT_REQUEST.sql').read_text(encoding='utf-8')
    payload = request.split('$unknown_actual_snapshot$')[1]
    if json.loads(payload) != q['snapshot'] or sha(payload.encode()) != proof.get('snapshot_input_sha256'):
        raise ValueError('Server-canonical actual payload changed')
    # Do not edit/re-date any actual capture. All input files remain hashed and must exist.
    for path,h in q['capture_file_sha256'].items():
        if sha(Path(path).read_bytes()) != h:
            raise ValueError('Actual capture file changed')
    plan = load_plan()
    if q['plan_sha256'] != plan['plan_sha256']:
        raise ValueError('Qualification plan changed')
    template = (HERE/'UNKNOWN_SHORT_TRACKED_TEMPLATE.sql').read_text(encoding='utf-8')
    manifest = json.loads((HERE/'GENERATED_UNKNOWN_GATE_MANIFEST.json').read_text(encoding='utf-8'))
    if sha(template.encode()) != manifest['wrapper_template_sha256'] or manifest['source_sha256'] != SOURCE_SHA:
        raise ValueError('Frozen short template changed')
    values = {'__ACTUAL_NORMALIZED_SNAPSHOT_MD5__':proof['expected_snapshot_md5'],'__ACTUAL_ATOMIC_CORE38_MD5__':q['core38_catalog_md5'],'__ACTUAL_OLDEST_CAPTURE__':q['captured_at']}
    if not re.fullmatch('[a-f0-9]{32}',values['__ACTUAL_ATOMIC_CORE38_MD5__']):
        raise ValueError('Atomic38 fingerprint changed')
    bound = template
    for token,value in values.items():
        if bound.count(token) != 1:
            raise ValueError('Three exact single placeholders required')
        bound = bound.replace(token,value)
    if '__ACTUAL_' in bound or len(bound.encode()) > 35000:
        raise ValueError('Invalid/oversized bound wrapper')
    (HERE/'BOUND_ONLY_UNKNOWN_SHORT_TRACKED_WRAPPER.sql').write_bytes(bound.encode())
    (HERE/'BOUND_UNKNOWN_GATE_RECEIPT.json').write_text(json.dumps({'status':'BOUND_PREPARED_ONLY_NOT_EXECUTED','wrapper_sha256':sha(bound.encode()),'bytes':len(bound.encode()),'source_sha256':SOURCE_SHA,'source_bytes':17064,'qualification_file_sha256':sha(actual.read_bytes()),'server_fingerprint_proof_sha256':sha(args.server_proof.read_bytes()),'oldest_capture':q['captured_at'],'snapshot_server_md5':proof['expected_snapshot_md5'],'core38_atomic_md5':q['core38_catalog_md5'],'protected_tables':83,'full_snapshot_checks':3,'only_allowed_delta':'3exactprosrc +oneNOTNULL +dateCHECKpair; allrows/restcatalog unchanged','sql_db_http_git_cua_install_execution':0},indent=2)+'\n')
    print(json.dumps({'status':'BOUND_NOT_EXECUTED','sha256':sha(bound.encode()),'bytes':len(bound.encode()),'oldest':q['captured_at']}))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    modes = p.add_mutually_exclusive_group(required=True)
    modes.add_argument('--prepare',action='store_true');modes.add_argument('--bind',action='store_true')
    p.add_argument('--metadata',type=Path);p.add_argument('--catalog',type=Path);p.add_argument('--batch',type=Path,nargs='+');p.add_argument('--server-proof',type=Path)
    a = p.parse_args()
    if a.prepare:prepare(a)
    elif not a.server_proof:p.error('--bind needs actual --server-proof')
    else:bind(a)
