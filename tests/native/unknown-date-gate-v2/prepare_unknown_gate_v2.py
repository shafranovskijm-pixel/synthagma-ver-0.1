"""Offline preparation only; never opens DB/HTTP/Git or installs SQL."""
from __future__ import annotations

import hashlib
import json
import argparse
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
TASK = HERE.parent
CORE_SHA = 'd8cf376c563465f8ae283916f88460f55aacff9a67f4c277ada5db62bd926165'
B93_SHA = 'ac7817887ed4718d683c5ee1c9efaca49ca6c261e8b8bd95efccd4e35256f0d8'
SOURCE_SHA = '84d3526ebfe519e5a246a2f82c6c264c6b64f6504fab43eafafe1376b24b0462'
VERSION = '20261204080000'
ORG = 'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'
PUBLIC = ('courses','lessons','course_modules','test_questions','enrollments','lesson_progress','test_attempts','test_attempt_sessions','homework_submissions','profiles','user_roles','organizations')
BRIDGE = ('organization_services','course_configs','source_evidence','binding_revisions','course_heads','assignment_links')
TARGETS = (
 'public.admin_record_managed_rtn_source_evidence(uuid,uuid,text,date,text,text,text,boolean)',
 'managed_rtn_course_private.release_passport(uuid,text,uuid,uuid)',
 'managed_rtn_course_private.source_current(uuid)',
)


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def literal(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def write(name: str, s: str) -> None:
    (HERE/name).write_bytes(s.encode('utf-8'))


def source_bytes() -> bytes:
    p = TASK/'stage-2-unknown-date/candidate/supabase/migrations/20261204080000_managed_rtn_unknown_official_date.sql'
    b = p.read_bytes()
    if len(b) != 17064 or sha(b) != SOURCE_SHA or b'\r' in b:
        raise ValueError('Only exact canonical LF17064/84d3526 source is accepted')
    return b


def initial_inventory_sql() -> str:
    accepted_metadata = TASK/'b93-check-gate/short-v2/READONLY_COMPACT_METADATA.sql'
    metadata = accepted_metadata.read_text(encoding='utf-8')
    if sha(accepted_metadata.read_bytes()) != 'ef08077457413948f64e0e900b4a8fd24d6ede540a3d73f68bb9298d6cc30a34':
        raise ValueError('Reviewed D8 core38 predicate source changed')
    start = metadata.index("'all38_functions_owner_acl_exact',") + len("'all38_functions_owner_acl_exact',")
    end = metadata.index(",'old3_sources',", start)
    core38 = metadata[start:end]
    expected = json.loads((TASK/'b93-check-gate/EXPECTED_CORE38_FUNCTIONS.json').read_text(encoding='utf-8'))
    if len(expected) != 38 or len({x['signature'] for x in expected}) != 38:
        raise ValueError('Exact D8 core38 metadata inventory required')
    ids = 'ARRAY[' + ','.join(literal(x['signature'])+'::regprocedure' for x in expected) + ']::oid[]'
    public = ','.join(literal(x) for x in PUBLIC)
    scope = f"(n.nspname IN('rtn_private','managed_rtn_course_private','auth') OR(n.nspname='cron'AND c.relname='job') OR(n.nspname='public'AND c.relname IN({public})))"
    bridge_counts = 'jsonb_build_object('+','.join(literal(x)+f',(SELECT count(*)FROM managed_rtn_course_private.{x})' for x in BRIDGE)+')'
    return f"""-- SELECT only. Run AFTER root independently accepts CHECK694, never before presumed success.
-- Minimal response: flags, schema metadata, table/sequence names, aggregate counts/fingerprints; no learner/auth/source body output.
WITH tables AS(SELECT n.nspname AS schema,c.relname AS name,c.relkind::text AS kind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND {scope}),
sequences AS(SELECT DISTINCT n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S'AND(n.nspname IN('rtn_private','managed_rtn_course_private','auth')OR EXISTS(SELECT 1 FROM pg_depend d JOIN pg_class t ON t.oid=d.refobjid JOIN pg_namespace tn ON tn.oid=t.relnamespace JOIN tables z ON z.schema=tn.nspname AND z.name=t.relname WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.refclassid='pg_class'::regclass)))
SELECT jsonb_build_object(
 'captured_at',clock_timestamp(),'current_user',current_user,'server_version_num',current_setting('server_version_num'),'isolation',current_setting('transaction_isolation'),
 'ledger694',(SELECT count(*)=694 AND max(version)='20261204070000'AND count(*)FILTER(WHERE version='{VERSION}')=0 FROM supabase_migrations.schema_migrations),
 'unknown_migration_absent',NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='{VERSION}'),
 'coreD8_exact',EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261203060000'AND name='managed_rtn_ordinary_course_bridge'AND cardinality(statements)=1 AND octet_length(statements[1])=95272 AND encode(sha256(convert_to(statements[1],'UTF8')),'hex')='{CORE_SHA}'),
 'b93_694_source_exact',EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261204070000'AND name='rtn_b93_manual_source_rule'AND cardinality(statements)=1 AND octet_length(statements[1])=8832 AND encode(sha256(convert_to(statements[1],'UTF8')),'hex')='{B93_SHA}'),
 'check4_definition',(SELECT pg_get_constraintdef(oid,true)FROM pg_constraint WHERE conrelid='rtn_private.sources'::regclass AND conname='sources_trusted_anchor_rule_check'),
 'all38_functions_owner_acl_exact',{core38},
 'core38_count',(SELECT count(*)FROM pg_proc p WHERE p.oid=ANY({ids})),
 'core38_catalog_md5',(SELECT md5(coalesce(string_agg(md5(jsonb_build_object('catalog',to_jsonb(p),'definition',pg_get_functiondef(p.oid))::text),'' ORDER BY p.oid),''))FROM pg_proc p WHERE p.oid=ANY({ids})),
 'bridge_counts',{bridge_counts},
 'official_date_column',(SELECT jsonb_build_object('type',atttypid::regtype::text,'notnull',attnotnull,'dropped',attisdropped)FROM pg_attribute WHERE attrelid='managed_rtn_course_private.source_evidence'::regclass AND attname='official_edition_on'),
 'date_kind_check',(SELECT pg_get_constraintdef(oid,true)FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='source_evidence_official_date_kind_check'),
 'pair_check_absent',NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check'),
 'tables',(SELECT jsonb_agg(to_jsonb(t)ORDER BY schema COLLATE "C",name COLLATE "C")FROM tables t),
 'sequences',(SELECT coalesce(jsonb_agg(to_jsonb(s)ORDER BY schema COLLATE "C",name COLLATE "C"),'[]')FROM sequences s)
)AS managed_unknown_694_inventory;
"""


def initial() -> None:
    b = source_bytes()
    write('EXACT_UNKNOWN_DATE_MIGRATION.sql', b.decode())
    write('READONLY_INITIAL_694_INVENTORY.sql', initial_inventory_sql())
    write('LOCAL_INITIAL_FILES_MANIFEST.json', json.dumps({
        'status':'LOCAL_PREPARED_NO_ACTUAL694_ASSUMED_NO_EXECUTIONS',
        'source_sha256':SOURCE_SHA,'source_bytes':17064,
        'required_before':'Root accepts actual CHECK694 readback; ledger693 is never accepted here',
        'initial_inventory_sha256':sha((HERE/'READONLY_INITIAL_694_INVENTORY.sql').read_bytes()),
        'sourceframe':'Full BEGIN/COMMIT canonical source will be stored unchanged. Only exact top-level transaction framing may be omitted for execution inside the official outer atomic transaction.',
        'allowed_schema_body_deltas_only':[
            'official_edition_on attnotnull true -> false',
            'replace date_kind CHECK with paired explicit-known/non-null or unknown/null CHECK',
            'the exact three function body replacements from source84d3526; all other function/owner/ACL metadata preserved'],
        'old_data_auth_roles_prices_limits_schedules_backoffs_preserved':True,
        'DB_Git_HTTP_CUA_installer_executions':0
    },indent=2)+'\n')


def unwrap(path: Path, key: str) -> dict:
    o = json.loads(path.read_text(encoding='utf-8-sig'))
    if key in o:
        return o[key]
    if 'structuredContent' in o:
        o = o['structuredContent']
    if isinstance(o.get('rows'),list) and len(o['rows']) == 1 and key in o['rows'][0]:
        return o['rows'][0][key]
    raise ValueError('Expected exactly one actual SELECT cell '+key)


def generate(inventory_path: Path) -> None:
    inv = unwrap(inventory_path,'managed_unknown_694_inventory')
    for k in ('ledger694','unknown_migration_absent','coreD8_exact','b93_694_source_exact','all38_functions_owner_acl_exact','pair_check_absent'):
        if inv.get(k) is not True:
            raise ValueError('Actual694 qualification failed: '+k)
    if inv['current_user'] != 'postgres' or inv['isolation'] != 'read committed' or not str(inv['server_version_num']).startswith('17'):
        raise ValueError('Actual PostgreSQL17/postgres/read committed required')
    if inv['core38_count'] != 38 or not re.fullmatch('[a-f0-9]{32}',inv['core38_catalog_md5']):
        raise ValueError('Actual atomic core38 fingerprint required')
    if inv['official_date_column'] != {'type':'date','notnull':True,'dropped':False}:
        raise ValueError('Known-date column preimage changed')
    check4 = "CHECK (trusted_anchor_rule = ANY (ARRAY['a1'::text, 'energy-xlsx'::text, 'b1-1'::text, 'b9-3'::text]))"
    if inv['check4_definition'] != check4:
        raise ValueError('B93 CHECK4 not installed/changed')
    tables = sorted((x['schema'],x['name']) for x in inv['tables'])
    if len(tables) != len(set(tables)) or len(tables) != 83:
        raise ValueError('Exact83 protected table inventory required')
    old_plan = json.loads((TASK/'b93-check-gate/short-v2/QUALIFICATION_SPLIT_PLAN.json').read_text(encoding='utf-8'))
    if [s+'.'+t for s,t in tables] != old_plan['exact_groups']:
        raise ValueError('Protected83 scope differs from independently accepted inventory')
    source = source_bytes().decode()
    if source.count('\nBEGIN;\n') != 1 or not source.endswith('\nCOMMIT;\n'):
        raise ValueError('Only reviewed top-level transaction framing can be removed')
    inner = source.replace('\nBEGIN;\n','\n',1)[:-len('COMMIT;\n')]
    write('EXACT_INNER_13_STATEMENTS_NOT_EXECUTED.sql',inner)
    after_bodies = {}
    for m in re.finditer(r'CREATE OR REPLACE FUNCTION\s+([\w.]+)\(.*?\bAS \$f\$(.*?)\$f\$;',source,re.S):
        after_bodies[m.group(1)] = hashlib.md5(m.group(2).encode()).hexdigest()
    if set(after_bodies) != {x.split('(')[0] for x in TARGETS}:
        raise ValueError('Exact three replacement bodies required')
    write('EXPECTED_THREE_AFTER_BODY_MD5.json',json.dumps(after_bodies,indent=2)+'\n')
    old = TASK/'b93-check-gate/short-v2'
    coreids = (old/'CORE38_IDS.fragment.sql').read_text(encoding='utf-8').strip()
    changed_ids = 'ARRAY['+','.join(literal(x)+'::regprocedure' for x in TARGETS)+']::oid[]'
    catalog = (old/'CATALOG_SELECT.fragment.sql').read_text(encoding='utf-8')
    # All pg_attribute fields remain protected except the one expressly changed NOT NULL bit.
    catalog = catalog.replace("md5(to_jsonb(a)::text),'' ORDER BY attrelid,attnum)",
        "md5((CASE WHEN a.attrelid='managed_rtn_course_private.source_evidence'::regclass AND a.attname='official_edition_on' THEN to_jsonb(a)-'attnotnull' ELSE to_jsonb(a) END)::text),'' ORDER BY attrelid,attnum)")
    # The old kind CHECK is replaced by the explicitly paired known/unknown CHECK.
    catalog = catalog.replace("'constraints_except_target'","'constraints_except_unknown_pair'")
    catalog = catalog.replace("NOT(conrelid='rtn_private.sources'::regclass AND conname='sources_trusted_anchor_rule_check')",
        "NOT(conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname IN('source_evidence_official_date_kind_check','managed_source_official_date_pair_check'))")
    # For only the three replaced functions, protect all catalog fields except prosrc.
    # pg_get_functiondef is generated from those catalog fields/prosrc, so omit its
    # body-bearing rendering for these three only; exact new prosrc hashes are checked separately.
    old_function = "jsonb_build_object('catalog',to_jsonb(p),'definition',pg_get_functiondef(p.oid))"
    new_function = "jsonb_build_object('catalog',CASE WHEN p.oid=ANY(v_changed_ids)THEN to_jsonb(p)-'prosrc'ELSE to_jsonb(p)END,'definition',CASE WHEN p.oid=ANY(v_changed_ids)THEN NULL::text ELSE pg_get_functiondef(p.oid)END)"
    if catalog.count(old_function) != 1:
        raise ValueError('Single protected function projection anchor required')
    catalog = catalog.replace(old_function,new_function).replace("version<>'20261204070000'", "version<>'20261204080000'")
    if "THEN to_jsonb(a)-'attnotnull'" not in catalog:
        raise ValueError('Single known-date NOT NULL projection anchor not applied')
    write('CATALOG_NORMALIZED_ALLOWED_DELTAS.fragment.sql',catalog)
    b93_file = old/'SHORT_FROZEN_GRAMMAR_ONLY_EXPIRED.sql'
    if sha(b93_file.read_bytes()) != '2d91e82c7050d539fda4d99818518eb152ca52d2a561b530b08ba081c10c3ee4':
        raise ValueError('Reviewed B93 audit-loop grammar source changed')
    b93 = b93_file.read_text(encoding='utf-8')
    start = b93.index(' FOR v_phase IN 1..3 LOOP')
    end = b93.index(" IF(SELECT count(*)FROM supabase_migrations.schema_migrations)<>694",start)
    loop = b93[start:end]
    original_catalog = (old/'CATALOG_SELECT.fragment.sql').read_text(encoding='utf-8').strip()
    if loop.count(original_catalog) != 1:
        raise ValueError('Expected exact accepted B93 audit catalog fragment')
    loop = loop.replace(original_catalog,catalog.strip())
    loop = loop.replace('EXECUTE v_source;','EXECUTE v_execute;')
    loop = loop.replace("VALUES('20261204070000','rtn_b93_manual_source_rule',ARRAY[v_source])", "VALUES('20261204080000','managed_rtn_unknown_official_date',ARRAY[v_source])")
    loop = loop.replace('B93_INSTALL_','UNKNOWN_INSTALL_')
    after_guard = '\n'.join(" IF(SELECT md5(replace(prosrc,E'\\r\\n',E'\\n'))FROM pg_proc WHERE oid="+literal(sig)+"::regprocedure)IS DISTINCT FROM "+literal(after_bodies[sig.split('(')[0]])+" THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_NEW_BODY_CHANGED';END IF;" for sig in TARGETS)
    head = f"""-- PREPARED ONLY: official tracked tool owns the outer atomic transaction.
-- Canonical source17,064B remains unchanged in ledger; only verified top-level BEGIN/COMMIT framing is omitted for inner execution.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $unknown_short_install$
DECLARE
 v_source text := $unknown_exact_source${source}$unknown_exact_source$;
 v_expected text := '__ACTUAL_NORMALIZED_SNAPSHOT_MD5__';
 v_expected_core38 text := '__ACTUAL_ATOMIC_CORE38_MD5__';
 v_captured timestamptz := '__ACTUAL_OLDEST_CAPTURE__';
 v_core_ids oid[] := {coreids};
 v_changed_ids oid[] := {changed_ids};
 v_oids oid[];v_rel record;v_phase integer;v_count bigint;v_row_md5 text;
 v_rows jsonb;v_snapshot jsonb;v_sql text;v_join text;v_execute text;
BEGIN
 IF current_user<>'postgres'OR current_setting('transaction_isolation')<>'read committed'OR current_setting('server_version_num')::integer/10000<>17 THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_CONTEXT_CHANGED';END IF;
 IF clock_timestamp()>v_captured+interval'15 minutes'OR v_captured>clock_timestamp()+interval'30 seconds'THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_QUALIFICATION_EXPIRED';END IF;
 v_source:=replace(v_source,E'\\r\\n',E'\\n');
 IF octet_length(v_source)<>17064 OR encode(sha256(convert_to(v_source,'UTF8')),'hex')<>'{SOURCE_SHA}'THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_SOURCE_CHANGED';END IF;
 IF(length(v_source)-length(replace(v_source,E'\\nBEGIN;\\n','')))/length(E'\\nBEGIN;\\n')<>1 OR right(v_source,length(E'\\nCOMMIT;\\n'))<>E'\\nCOMMIT;\\n'THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_TRANSACTION_FRAME_CHANGED';END IF;
 v_execute:=replace(v_source,E'\\nBEGIN;\\n',E'\\n');v_execute:=left(v_execute,length(v_execute)-length(E'COMMIT;\\n'));
 IF encode(sha256(convert_to(v_execute,'UTF8')),'hex')<>'{sha(inner.encode())}'THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_INNER_SOURCE_CHANGED';END IF;
 LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE;
 LOCK TABLE managed_rtn_course_private.organization_services,managed_rtn_course_private.course_configs,managed_rtn_course_private.source_evidence,managed_rtn_course_private.binding_revisions,managed_rtn_course_private.course_heads,managed_rtn_course_private.assignment_links IN ACCESS EXCLUSIVE MODE;
 IF(SELECT count(*)FROM supabase_migrations.schema_migrations)<>694 OR(SELECT max(version)FROM supabase_migrations.schema_migrations)<>'20261204070000'OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='{VERSION}')THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_LEDGER_PREIMAGE_CHANGED';END IF;
 IF NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261203060000'AND cardinality(statements)=1 AND octet_length(statements[1])=95272 AND encode(sha256(convert_to(statements[1],'UTF8')),'hex')='{CORE_SHA}')OR NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261204070000'AND cardinality(statements)=1 AND octet_length(statements[1])=8832 AND encode(sha256(convert_to(statements[1],'UTF8')),'hex')='{B93_SHA}')THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_OLD_MIGRATION_SOURCE_CHANGED';END IF;
 IF(SELECT pg_get_constraintdef(oid,true)FROM pg_constraint WHERE conrelid='rtn_private.sources'::regclass AND conname='sources_trusted_anchor_rule_check')IS DISTINCT FROM {literal(check4)}THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_CHECK4_CHANGED';END IF;
 IF(SELECT count(*)FROM pg_proc WHERE oid=ANY(v_core_ids))<>38 OR(SELECT md5(coalesce(string_agg(md5(jsonb_build_object('catalog',to_jsonb(p),'definition',pg_get_functiondef(p.oid))::text),''ORDER BY p.oid),''))FROM pg_proc p WHERE p.oid=ANY(v_core_ids))IS DISTINCT FROM v_expected_core38 THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_LIVE_CORE38_CHANGED';END IF;
"""
    tail = f"""{after_guard}
 IF(SELECT count(*)FROM supabase_migrations.schema_migrations)<>695 OR(SELECT max(version)FROM supabase_migrations.schema_migrations)<>'{VERSION}'OR NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='{VERSION}'AND name='managed_rtn_unknown_official_date'AND cardinality(statements)=1 AND statements[1]=v_source)THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_LEDGER_POSTIMAGE_CHANGED';END IF;
 IF EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='managed_rtn_course_private.source_evidence'::regclass AND attname='official_edition_on'AND attnotnull)OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check'AND convalidated)THEN RAISE EXCEPTION 'UNKNOWN_INSTALL_PAIR_POSTIMAGE_CHANGED';END IF;
END;$unknown_short_install$;
"""
    template = head+loop+tail
    if len(template.encode()) > 35000:
        raise ValueError('Short unknown-date wrapper exceeds35KB')
    write('UNKNOWN_SHORT_TRACKED_TEMPLATE.sql',template)
    grammar = template.replace('__ACTUAL_NORMALIZED_SNAPSHOT_MD5__','0'*32).replace('__ACTUAL_ATOMIC_CORE38_MD5__','0'*32).replace('__ACTUAL_OLDEST_CAPTURE__','2000-01-01T00:00:00Z')
    write('UNKNOWN_GRAMMAR_ONLY_EXPIRED_NEVER_EXECUTE.sql',grammar)
    # Bounded fresh query plan. Same full-row digests as the independently accepted83 table checks.
    old_batch_plan = json.loads((old/'QUALIFICATION_SPLIT_PLAN.json').read_text(encoding='utf-8'))
    plan = {'kind':'UNKNOWN_DATE_NORMALIZED_THREE_BODIES_ONE_NULLABILITY_ONE_CHECK_PAIR','source_sha256':SOURCE_SHA,'core_sha256':CORE_SHA,'required_ledger':694,'group_count':83,'exact_groups':[s+'.'+t for s,t in tables],'batches':old_batch_plan['batches'],'catalog_keys':['sequences','source_retry','ledger_old','roles','role_memberships','namespaces','relations','attributes','defaults','constraints_except_unknown_pair','indexes','triggers','policies','functions'],'hash_representation':'fullrow-md5-v1__narrow-unknown-date-catalog-normalization-v1'}
    plan_sha = sha(json.dumps(plan,sort_keys=True,separators=(',',':')).encode());plan['plan_sha256']=plan_sha
    write('QUALIFICATION_SPLIT_PLAN.json',json.dumps(plan,indent=2)+'\n')
    metadata_sql = initial_inventory_sql().replace(")AS managed_unknown_694_inventory;",f",'qualification_plan_sha256','{plan_sha}','hash_representation',{literal(plan['hash_representation'])})AS managed_unknown_694_inventory;")
    write('READONLY_FRESH_METADATA.sql',metadata_sql)
    post = metadata_sql.replace("'ledger694',(SELECT count(*)=694 AND max(version)='20261204070000'AND count(*)FILTER(WHERE version='20261204080000')=0", "'ledger695',(SELECT count(*)=695 AND max(version)='20261204080000'AND count(*)FILTER(WHERE version='20261204080000')=1")
    post = post.replace("'unknown_migration_absent',NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261204080000')", "'unknown_migration_source_exact',EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261204080000'AND name='managed_rtn_unknown_official_date'AND cardinality(statements)=1 AND octet_length(statements[1])=17064 AND encode(sha256(convert_to(statements[1],'UTF8')),'hex')='"+SOURCE_SHA+"')")
    post = post.replace("'all38_functions_owner_acl_exact'","'all38_after_owner_acl_exact'")
    before_functions = json.loads((TASK/'b93-check-gate/EXPECTED_CORE38_FUNCTIONS.json').read_text(encoding='utf-8'))
    for f in before_functions:
        name = f['signature'].split('(')[0]
        if name in after_bodies:
            anchor = '"body_md5":"'+f['body_md5']+'"'
            if post.count(anchor) != 1:
                raise ValueError('Postread exact3 body substitution anchor changed')
            post = post.replace(anchor,'"body_md5":"'+after_bodies[name]+'"')
    old_pair = "'pair_check_absent',NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check')"
    new_pair = "'pair_check_present',EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check'AND convalidated),'pair_check_definition',(SELECT pg_get_constraintdef(oid,true)FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check')"
    if post.count(old_pair) != 1:
        raise ValueError('Postread date-pair exact anchor changed')
    post = post.replace(old_pair,new_pair).replace('AS managed_unknown_694_inventory','AS managed_unknown_695_metadata')
    write('READONLY_POSTINSTALL_695_METADATA.sql',post)
    oids = 'ARRAY['+','.join(literal(s+'.'+t)+'::regclass' for s,t in tables)+']::oid[]'
    actual_cat = catalog.replace('v_oids','ctx.protected_oids').replace('v_changed_ids','ctx.changed_oids')
    write('READONLY_NORMALIZED_PROTECTED_CATALOG.sql',f"-- SELECT only. Only the reviewed allowed3body/oneNOTNULL/pairCHECK schema deltas are normalized.\nWITH ctx AS(SELECT {oids}AS protected_oids,{changed_ids}AS changed_oids)SELECT jsonb_build_object('captured_at',clock_timestamp(),'current_user',current_user,'isolation',current_setting('transaction_isolation'),'qualification_plan_sha256','{plan_sha}','snapshot',({actual_cat}))AS managed_unknown_catalog FROM ctx;\n")
    for batch in plan['batches']:
        text = (old/batch['path']).read_text(encoding='utf-8')
        text = text.replace(old_batch_plan['plan_sha256'],plan_sha).replace('AS b93_rows_batch','AS managed_unknown_rows_batch')
        write(batch['path'],text)
    files = [{'path':x.name,'bytes':x.stat().st_size,'sha256':sha(x.read_bytes())}for x in sorted(HERE.iterdir())if x.is_file() and x.suffix in('.sql','.py','.json')and x.name!='GENERATED_UNKNOWN_GATE_MANIFEST.json']
    write('GENERATED_UNKNOWN_GATE_MANIFEST.json',json.dumps({'status':'LOCAL_UNBOUND_REQUIRES_FRESH_ROOT_ACTUAL13_SERVER_CANONICAL_PROOF_AND_PEER','inventory_file_sha256':sha(inventory_path.read_bytes()),'source_sha256':SOURCE_SHA,'source_bytes':17064,'inner_sha256':sha(inner.encode()),'inner_bytes':len(inner.encode()),'wrapper_template_sha256':sha(template.encode()),'wrapper_bytes':len(template.encode()),'files':files,'DB_HTTP_Git_CUA_installer_executions':0},indent=2)+'\n')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--inventory',type=Path)
    args = ap.parse_args()
    initial()
    if args.inventory:
        generate(args.inventory)
