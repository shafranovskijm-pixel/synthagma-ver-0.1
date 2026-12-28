"""Offline comparison only. Does not query/install/modify PostgreSQL."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import re
import sys
from prepare_unknown_gate_v2 import HERE, sha, unwrap
from bind_unknown_gate_v2 import load_plan


def pair_check_semantics(definition: str) -> bool:
    # Existing privately installed pinned PG17 parser; no install/network/server.
    parser_dir = HERE.parents[2]/'technoservice-latest-banks-and-methodics-20261203/unknown-date-author-dec4/v2/python-parser'
    if not parser_dir.exists():
        raise ValueError('Existing pinned pglast parser path missing; do not guess CHECK semantics')
    sys.path.insert(0,str(parser_dir))
    import pglast
    from pglast import ast
    def sem(n):
        if isinstance(n,ast.TypeCast):
            if [x.sval for x in n.typeName.names] not in (['text'],['pg_catalog','text']):
                raise ValueError('Unexpected CHECK cast')
            return sem(n.arg)
        if isinstance(n,ast.ColumnRef):
            names=[x.sval for x in n.fields]
            if names not in (['official_date_kind'],['official_edition_on']):
                raise ValueError('Unexpected CHECK column')
            return ('column',*names)
        if isinstance(n,ast.A_Const) and isinstance(n.val,ast.String):
            return ('string',n.val.sval)
        if isinstance(n,ast.A_ArrayExpr):
            return tuple(sem(x)for x in n.elements)
        if isinstance(n,ast.NullTest):
            if n.argisrow:
                raise ValueError('Unexpected row NULL test')
            return (n.nulltesttype.name,sem(n.arg))
        if isinstance(n,ast.A_Expr):
            if [x.sval for x in n.name] != ['=']:
                raise ValueError('Unexpected CHECK operator')
            if n.kind.name == 'AEXPR_IN':
                return ('in',sem(n.lexpr),tuple(sorted(sem(x)for x in n.rexpr)))
            if n.kind.name == 'AEXPR_OP_ANY':
                return ('in',sem(n.lexpr),tuple(sorted(sem(n.rexpr))))
            if n.kind.name == 'AEXPR_OP':
                return ('equals',sem(n.lexpr),sem(n.rexpr))
        if isinstance(n,ast.BoolExpr) and n.boolop.name in ('AND_EXPR','OR_EXPR'):
            return (n.boolop.name,tuple(sorted((sem(x)for x in n.args),key=repr)))
        raise ValueError('Unexpected CHECK AST node '+type(n).__name__)
    if not isinstance(definition,str) or not definition.startswith('CHECK'):
        return False
    actual = pglast.parse_sql('CREATE TABLE checked(official_date_kind text,official_edition_on date,CONSTRAINT checked_pair '+definition+');')
    if len(actual) != 1:
        return False
    actual_expr = [x for x in actual[0].stmt.tableElts if isinstance(x,ast.Constraint)][0].raw_expr
    expected_expr = None
    for statement in pglast.parse_sql((HERE/'EXACT_UNKNOWN_DATE_MIGRATION.sql').read_text(encoding='utf-8')):
        if isinstance(statement.stmt,ast.AlterTableStmt):
            for cmd in statement.stmt.cmds:
                constraint = cmd.def_ if hasattr(cmd,'def_') else getattr(cmd,'def',None)
                if isinstance(constraint,ast.Constraint) and constraint.conname == 'managed_source_official_date_pair_check':
                    expected_expr = constraint.raw_expr
    if expected_expr is None:
        raise ValueError('Canonical paired CHECK not found')
    return sem(actual_expr) == sem(expected_expr)


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--before',type=Path,required=True);ap.add_argument('--metadata',type=Path,required=True);ap.add_argument('--catalog',type=Path,required=True);ap.add_argument('--batch',type=Path,nargs='+',required=True);ap.add_argument('--receipt',type=Path,required=True)
    a=ap.parse_args();before=unwrap(a.before,'managed_unknown_qualification');meta=unwrap(a.metadata,'managed_unknown_695_metadata');cat=unwrap(a.catalog,'managed_unknown_catalog');batches=[unwrap(p,'managed_unknown_rows_batch')for p in a.batch];plan=load_plan();rows=[];numbers=[]
    for b in batches:
        numbers.append(b['batch_number']);rows.extend(b['groups'])
    snapshot={**cat['snapshot'],'rows':sorted(rows,key=lambda x:x['group_name'])}
    expected_batches={x['number']:set(x['groups'])for x in plan['batches']}
    checks={k:meta.get(k)is True for k in ['ledger695','unknown_migration_source_exact','coreD8_exact','b93_694_source_exact','all38_after_owner_acl_exact','pair_check_present']}
    checks.update({
        'actual_actor_context':all(x.get('current_user')=='postgres'and x.get('isolation')=='read committed'for x in [meta,cat,*batches]),
        'actual_same_plan':all(x.get('qualification_plan_sha256')==plan['plan_sha256']for x in [meta,cat,*batches]),
        'all11_exact_batches':len(numbers)==len(set(numbers))==11 and set(numbers)=={x['number']for x in plan['batches']},
        'each_batch_exact_groups':all(set(x['group_name']for x in b['groups'])==expected_batches.get(b['batch_number']) for b in batches),
        'all_full_row_digest_shapes':all(set(x)=={'group_name','row_count','full_rows_md5'}and type(x['row_count'])is int and x['row_count']>=0 and re.fullmatch('[a-f0-9]{32}',x['full_rows_md5'])for x in rows),
        'all83_exact_groups':len(rows)==83 and sorted(x['group_name']for x in rows)==plan['exact_groups'],
        'all_full_rows_and_normalized_catalog_exact':snapshot==before['snapshot'],
        'core38_after_count_exact':meta.get('core38_count')==38,
        'all_six_live_bridge_counts_exact':meta.get('bridge_counts')==before['metadata']['bridge_counts'],
        'only_official_date_nullability_changed':meta.get('official_date_column')=={'type':'date','notnull':False,'dropped':False},
        'old_kind_constraint_absent':meta.get('date_kind_check')is None,
        'pair_check_exact_canonical_semantics':pair_check_semantics(meta.get('pair_check_definition')),
        'source_CHECK4_exact':meta.get('check4_definition')==before['metadata']['check4_definition'],
    })
    old_groups={x['group_name']:x for x in before['snapshot']['rows']}
    changed_groups=[x['group_name']for x in rows if old_groups.get(x['group_name'])!=x]
    changed_catalog=[k for k in plan['catalog_keys']if snapshot.get(k)!=before['snapshot'].get(k)]
    out={'status':'PASS'if all(checks.values())else'FAIL','checks':checks,'changed_groups':changed_groups,'changed_catalog_keys':changed_catalog,'before_sha256':sha(a.before.read_bytes()),'after_input_sha256':{str(p):sha(p.read_bytes())for p in[a.metadata,a.catalog,*a.batch]},'actual_after_captured_at':meta['captured_at'],'limitations':'Schema acceptance only. Source registration/import/review/release/activation and real learner/staff pilot remain separate working-site gates. Changed hashes alone do not prove corruption and must never be restored over later legitimate client activity.','DB_HTTP_Git_CUA_executions':0}
    a.receipt.write_text(json.dumps(out,indent=2)+'\n',encoding='utf-8');print(json.dumps({'status':out['status'],'checks':checks}))
    if out['status']!='PASS':raise SystemExit(1)


if __name__=='__main__':main()
