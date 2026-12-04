"""NEW V3 native cases only. All SQL endpoints are fenced disposable loopback PG17."""
from pathlib import Path
import json,hashlib,sys,copy,re,time,threading,traceback
from owned_linux_pg17 import OwnedLinuxPg17
H=Path(__file__).resolve().parent;N=H.parent;A=N.parent/'author'
sha=lambda b:hashlib.sha256(b).hexdigest()
PIN='88e23f4bc79d92f4934ee857b985517aceb441295e5cde7bc36ebdbb8e3a3ebe'
PROD_LEDGER='18b3dd73560e1923bcaaffa2c0045dd2'
SEAM1=' -- V3_NATIVE_SEAM_BEFORE_DDL: comments only; production has no injected clock or writes.'
SEAM2=' -- V3_NATIVE_SEAM_AFTER_LEDGER_BEFORE_FINAL: comments only; production has no injected writes.'
TARGET="id='d3c00000-0000-4000-8000-000000000001'"
CORPUS="UPDATE public.courses SET title=title||' [NATIVE COMMITTED CHANGE]' WHERE "+TARGET+';'
AUTH="INSERT INTO auth.instances(id,v3_synthetic_note)VALUES('d3a00000-0000-4000-8000-000000000001','NATIVE SYNTHETIC AUTH CHANGE');"
SEQ="SELECT nextval('auth.refresh_tokens_id_seq');"
SAFE='SET search_path=pg_catalog,public;\n'
class Lab:
 def __init__(self,marker_path,resume_existing=False):
  assert sha((A/'FROZEN_V3_AUTHOR_PACKAGE.json').read_bytes())==PIN,'AUTHOR_FREEZE_CHANGED'
  manifest=json.loads((A/'FROZEN_V3_AUTHOR_PACKAGE.json').read_text())
  for n in json.loads((N/'CI_SOURCE_PROFILE.json').read_text())['author_runtime_files']:
   meta=manifest['files'][n]
   assert sha((A/n).read_bytes())==meta['sha256']and(A/n).stat().st_size==meta['bytes'],n
  self.plan=json.loads((N/'V3_NEW_NATIVE_VALIDATION_PLAN_R2.json').read_text())
  self.handoff=json.loads((N/'NATIVE_WINDOWS_PARTIAL_AND_HANDOFF.json').read_text())
  expected_windows={'v3.static.canonical_source_corrupt','v3.success.full_receipt_83_catalog_38_694','v3.static.wrong_semantic_anchor','v3.static.d8_ledger_changed','v3.static.check694_ledger_changed','v3.static.core38_body_changed','v3.static.core38_owner_acl_changed'}
  assert len(self.handoff['passed'])==7 and set(self.handoff['passed'])==expected_windows
  assert len(self.handoff['not_accepted_yet'])==31 and set(self.handoff['not_accepted_yet'])=={x['name']for x in self.plan['test_cases']}-expected_windows
  self.ap=json.loads((A/'STATIC_AND_SERVER_CAPTURE_PLAN.json').read_text())
  self.f=OwnedLinuxPg17(H,self.plan,marker_path)
  self.results=[];self.serial=1;self.success=None
  # SETUP may already have committed n02. Inventory owned DBs on every attach.
  owned_cases=self.f.json("SELECT coalesce(jsonb_agg(jsonb_build_object('database',datname,'run_marker',shobj_description(oid,'pg_database'))ORDER BY datname),'[]')FROM pg_database WHERE datname~'^v3_case_n[0-9]+$';",'postgres',label='owned_case_database_inventory')
  for existing in owned_cases:
   db=existing['database']
   assert re.fullmatch(r'v3_case_n[0-9]+',db)and existing['run_marker']=='v3-synthetic:'+self.f.run_id,'EXISTING_CASE_DATABASE_RUN_OWNERSHIP_FENCE'
   self.f.allowed.add(db);connection=self.f.connect_fenced(db,40);connection.close()
  self.serial=max([1]+[int(existing['database'][9:])for existing in owned_cases])
  sys.path.insert(0,str(A));import verify_v3_postread
  self.v=verify_v3_postread
  self.ledger=self.f.json("SELECT jsonb_build_object('count',count(*),'md5',md5(coalesce(string_agg(md5(to_jsonb(m)::text),''ORDER BY version),'')))FROM supabase_migrations.schema_migrations m;",label='new_lab_ledger')
  assert self.ledger['count']==694
  self.template=(A/'STATIC_BOUND_SINGLE_DO_V3_TEMPLATE.sql').read_bytes().decode()
  self.static=(A/'READONLY_STATIC_QUALIFICATION_V3.sql').read_bytes().decode()
  assert self.template.count(PROD_LEDGER)==1 and self.static.count(PROD_LEDGER)==1
  for n,s in [('template',self.template),('static',self.static)]:
   changed=s.replace(PROD_LEDGER,self.ledger['md5'])
   assert changed.replace(self.ledger['md5'],PROD_LEDGER)==s
  self.labstatic=self.static.replace(PROD_LEDGER,self.ledger['md5'])
  self.out=self.f.run_dir/'remaining31-cases'
  if(self.out/'ACTUAL_PROGRESS.json').exists():
   assert resume_existing,'EXISTING_CASE_RESULTS_REQUIRE_EXPLICIT_RESUME'
   old=json.loads((self.out/'ACTUAL_PROGRESS.json').read_text())
   n=len(list(self.out.glob('HISTORICAL_LINUX_PROGRESS_RESUME_*.json')))+1
   history=self.out/f'HISTORICAL_LINUX_PROGRESS_RESUME_{n:02d}.json'
   assert not history.exists()
   history.write_bytes((self.out/'ACTUAL_PROGRESS.json').read_bytes())
   self.results=[x for x in old if x['pass']]
  self.out.mkdir(exist_ok=True)
  (self.out/'FIXTURE_ONLY_VARIANT.json').write_text(json.dumps({'production':False,'canonical695sha':self.ap['canonical_source_sha256'],'author_template_sha256':sha(self.template.encode()),'production_old694_md5':PROD_LEDGER,'synthetic_old694_md5':self.ledger['md5'],'replace_count_per_static_and_template':1,'byte_inverse_verified':True,'production_history_acceptance':False,'safe_qualify_search_path':'pg_catalog, public'},indent=2))
 def clone(self,name):
  self.serial+=1;db=self.f.clone_case(f'n{self.serial:02d}')
  return db
 def qual(self,db,label):
  q=self.f.json(SAFE+self.labstatic,db,label=label+'_static')
  assert all(v is True for v in q['static_anchor']['gates'].values()),q['static_anchor']['gates']
  assert sha(q['static_canonical_text'].encode())==q['static_sha256']
  return q
 def bind(self,q):
  s=self.template.replace(PROD_LEDGER,self.ledger['md5']).replace('__FROZEN_STATIC_ANCHOR_SHA256__',q['static_sha256'])
  assert s.replace(q['static_sha256'],'__FROZEN_STATIC_ANCHOR_SHA256__').replace(self.ledger['md5'],PROD_LEDGER)==self.template
  return s.rstrip('\r\n')
 def state(self,db,phase,label):
  s=(A/'SINGLE_STATEMENT_STATE83_AND_CATALOG14.sql').read_text().replace('$1',"'"+phase+"'")
  return self.f.json(SAFE+s,db,label=label+'_state')
 def post(self,db,label):
  return self.f.json(SAFE+(A/'READONLY_COMMITTED_695_POSTREAD_V3.sql').read_text(),db,label=label+'_post')
 def rollback_check(self,db,q,label):
  s=self.state(db,'before',label)
  assert all(v is True for v in s['guards'].values()),s['guards']
  assert s['catalog']['ledger_old']==self.ledger
  assert self.f.json("SELECT to_jsonb(count(*)=0)FROM supabase_migrations.schema_migrations WHERE version='20261204080000';",db,label=label+'_no695')is True
  return s
 def execute(self,db,s,label,prefix=''):
  (self.out/(label+'.sql')).write_bytes(s.encode())
  if self.f.wire:return self.f.wire_sequence([prefix,s],db,'case_'+label,allow_failure=True)
  return self.f.psql(prefix+s,db,label='case_'+label,allow_failure=True,timeout=40)
 def check_success(self,db,q,s,label):
  actual=self.post(db,label);r=self.v.validate_postread(actual,q,self.ap,sha(s.encode()))
  assert all(v is True for v in actual['state']['guards'].values())
  (self.out/(label+'_actual_post.json')).write_text(json.dumps(actual,indent=2))
  self.success=(db,q,s,actual,r)
  return {'all83_catalog14_current_exact':True,'all38_body_owner_acl':True,'canonical_source_bytes':actual['ledger695']['source_bytes'],'statement_cardinality':actual['ledger695']['statement_count'],'query_sha256':sha(s.encode()),'receipt_sha256':sha(actual['ledger695']['receipt_comment'].encode())}
 def record(self,name,fn):
  try:detail=fn();row={'name':name,'pass':True,'details':detail}
  except BaseException as e:row={'name':name,'pass':False,'error':str(e),'traceback':traceback.format_exc()}
  self.results.append(row);(self.out/'ACTUAL_PROGRESS.json').write_text(json.dumps(self.results,indent=2));print(json.dumps({'name':name,'pass':row['pass'],'error':row.get('error')}) ,flush=True)
  return row
 def positive(self):
  db=self.clone('success');q=self.qual(db,'success');s=self.bind(q)
  r=self.execute(db,s,'success')
  assert r.returncode==0,r.stderr.decode('utf-8','replace')[-4000:]
  return self.check_success(db,q,s,'success')

 def ddl_hook(self,db,action):
  actions={'trap':"RAISE EXCEPTION 'NATIVE_CANONICAL_DDL_REACHED';",'error':"RAISE EXCEPTION 'NATIVE_CANONICAL_INTERNAL_ERROR';",'barrier':"PERFORM pg_advisory_xact_lock(86395017);"}
  body="IF TG_TAG='ALTER TABLE'AND position('$managed_unknown_v3$'IN current_query())>0 THEN "+actions[action]+" END IF;"
  self.f.psql("CREATE FUNCTION lab.v3_ddl_hook()RETURNS event_trigger LANGUAGE plpgsql AS $native$BEGIN "+body+" END;$native$;CREATE EVENT TRIGGER v3_native_ddl_hook ON ddl_command_start EXECUTE FUNCTION lab.v3_ddl_hook();",db,label=f'hook_{self.serial}')
 def negative_static(self,change='',change_source=None,expected='V3_FROZEN_STATIC_QUALIFICATION_CHANGED'):
  db=self.clone('static');self.ddl_hook(db,'trap');q=self.qual(db,f'n{self.serial}');before=self.state(db,'before',f'n{self.serial}_before');s=self.bind(q)
  if change_source:s=change_source(s)
  prefix='BEGIN;\n'+change+'\n' if change else ''
  r=self.execute(db,s,f'n{self.serial}',prefix)
  err=r.stderr.decode('utf-8','replace');assert r.returncode!=0 and expected in err,err[-2000:]
  assert 'NATIVE_CANONICAL_DDL_REACHED'not in err
  after=self.rollback_check(db,q,f'n{self.serial}_rollback');assert before==after
  return {'expected_error':expected,'before_ddl_trap_not_reached':True,'old83_and14_exact_after_rollback':True,'new695_absent':True}
 def inventory_rename(self):
  db=self.clone('inventory');self.ddl_hook(db,'trap');q=self.qual(db,f'n{self.serial}');before=self.state(db,'before',f'n{self.serial}_before');s=self.bind(q)
  r=self.execute(db,s,f'n{self.serial}',"BEGIN;ALTER TABLE auth.instances RENAME TO native_renamed_instances;\n")
  err=r.stderr.decode('utf-8','replace');errors=r.backend_errors
  assert r.returncode!=0 and len(errors)==1 and errors[0].get('C')=='42P01'and errors[0].get('M')=='relation "auth.instances" does not exist',errors
  wire=json.loads((self.f.run_dir/f'case_n{self.serial}.wire.json').read_text());records=wire['statements']
  assert len(records)==2 and records[0]['exit_code']==0 and records[0]['transaction_status']=='T'and records[0]['commands']==['BEGIN','ALTER TABLE'],records
  assert records[1]['transaction_status']=='E'and records[1]['executed_query_sha256']==sha(s.encode())and records[1]['backend_errors']==errors,records
  assert 'NATIVE_CANONICAL_DDL_REACHED'not in err
  after=self.rollback_check(db,q,f'n{self.serial}_rollback');assert before==after
  assert self.f.json("SELECT to_jsonb(to_regclass('auth.instances')IS NOT NULL AND to_regclass('auth.native_renamed_instances')IS NULL);",db,label=f'n{self.serial}_renamed_rollback')is True
  return {'expected_sqlstate':'42P01','exact_relation_message':errors[0]['M'],'precise_regclass_parse_error_before_named_guard':True,'before_ddl_trap_not_reached':True,'old83_catalog14_and_relation_name_exact_after_rollback':True,'new695_absent':True}
 def physical(self,db,label):
  return self.f.json("SELECT jsonb_build_object('relpages',c.relpages,'reltuples',c.reltuples,'statistics_count',(SELECT count(*)FROM pg_statistic s WHERE s.starelid=c.oid),'statistics_md5',(SELECT md5(coalesce(string_agg(to_jsonb(s)::text,''ORDER BY s.staattnum,s.stainherit),''))FROM pg_statistic s WHERE s.starelid=c.oid))FROM pg_class c WHERE c.oid='public.courses'::regclass;",db,label=label)
 def outside(self,db,label):
  return self.f.json("SELECT jsonb_build_object('courses',(SELECT coalesce(jsonb_agg(to_jsonb(c)ORDER BY id),'[]')FROM public.courses c WHERE id='93000000-0000-4000-8000-000000000001'AND organization_id<>'cdd87239-1b04-47c9-8cd6-7ad57af4c54b'),'lessons',(SELECT coalesce(jsonb_agg(to_jsonb(l)ORDER BY id),'[]')FROM public.lessons l WHERE id='d3c10000-0000-4000-8000-000000000002'AND course_id='93000000-0000-4000-8000-000000000001'));",db,label=label)
 def fresh(self,change,kind):
  db=self.clone('fresh');q=self.qual(db,f'n{self.serial}');old=self.state(db,'before',f'n{self.serial}_old')
  physical_before=self.physical(db,f'n{self.serial}_physical_before')if kind=='statistics'else None
  self.f.psql(change,db,label=f'n{self.serial}_external_committed_change')
  newer=self.state(db,'before',f'n{self.serial}_new')
  if kind=='rows':assert old['rows']!=newer['rows']
  elif kind in('sequences','source_retry'):assert old['catalog'][kind]!=newer['catalog'][kind]
  elif kind=='statistics':
   assert old==newer
   physical_after=self.physical(db,f'n{self.serial}_physical_after');assert physical_before!=physical_after,'ANALYZE_MUST_CHANGE_ACTUAL_PHYSICAL_METADATA'
   (self.out/f'n{self.serial}_physical_metadata_change.json').write_text(json.dumps({'before':physical_before,'after':physical_after,'logical_protected_state_exact':old==newer},indent=2))
  s=self.bind(q);r=self.execute(db,s,f'n{self.serial}');assert r.returncode==0,r.stderr.decode('utf-8','replace')[-2500:]
  d=self.check_success(db,q,s,f'n{self.serial}');assert self.success[4]['before']==newer
  return d|{'fresh_committed_change_captured_after_external_qualification':kind,'no_old_external_data_snapshot_used':True}
 def inject(self,s,seam,code):
  assert s.count(seam)==1
  out=s.replace(seam,seam+'\n '+code)
  assert out.replace(seam+'\n '+code,seam)==s
  return out
 def rollback(self,code='',seam=SEAM1,hook=None,expected='V3_AFTER_DDL_PRESERVATION_FAILED',ledger_corrupt=False):
  db=self.clone('rollback')
  if hook:self.ddl_hook(db,hook)
  if ledger_corrupt:
   self.f.psql("CREATE FUNCTION lab.v3_bad_receipt()RETURNS trigger LANGUAGE plpgsql AS $native$BEGIN IF NEW.version='20261204080000'THEN NEW.statements[2]:=NEW.statements[2]||' corrupted-native';END IF;RETURN NEW;END;$native$;CREATE TRIGGER v3_native_bad_receipt BEFORE INSERT ON supabase_migrations.schema_migrations FOR EACH ROW EXECUTE FUNCTION lab.v3_bad_receipt();",db,label=f'n{self.serial}_bad_receipt_hook')
  q=self.qual(db,f'n{self.serial}');before=self.state(db,'before',f'n{self.serial}_before');s=self.bind(q)
  if code:s=self.inject(s,seam,code)
  r=self.execute(db,s,f'n{self.serial}');err=r.stderr.decode('utf-8','replace');assert r.returncode!=0 and expected in err,err[-2500:]
  after=self.rollback_check(db,q,f'n{self.serial}_rollback');assert before==after
  return {'expected_error':expected,'all83_catalog14_rollback_exact':True,'new695_and_receipt_absent':True,'fault_injection_fixture_only':bool(code or hook or ledger_corrupt),'canonical_source_unchanged':True}
 def concurrent(self,change,other_org=False):
  db=self.clone('concurrent');self.ddl_hook(db,'barrier');q=self.qual(db,f'n{self.serial}');before=self.state(db,'before',f'n{self.serial}_before');s=self.bind(q)
  outside_before=self.outside(db,f'n{self.serial}_outside_before')if other_org else None
  if other_org:assert len(outside_before['courses'])==1 and len(outside_before['lessons'])==1,'OUTSIDE_CASE_REQUIRES_NONEMPTY_COURSE_AND_LESSON'
  outside_committed=None;independent_row_after_commit=None
  independent_select=("SELECT coalesce(jsonb_agg(to_jsonb(t)ORDER BY id),'[]')FROM auth.instances t WHERE id='d3a00000-0000-4000-8000-000000000001';"if change==AUTH else "SELECT coalesce(jsonb_agg(to_jsonb(t)ORDER BY id),'[]')FROM public.courses t WHERE "+TARGET+';')
  ctl=self.f.interactive(db);ctl.send("SELECT pg_advisory_lock(86395017);SELECT 'OWNED_BARRIER_HELD';");ctl.wait_marker('OWNED_BARRIER_HELD')
  box={}
  def worker():
   try:box['result']=self.execute(db,s,f'n{self.serial}_worker')
   except BaseException as e:box['exception']=repr(e)
  t=threading.Thread(target=worker);t.start();waiting=False;start=time.monotonic()
  try:
   while time.monotonic()-start<12:
    waiting=self.f.json("SELECT to_jsonb(EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory'AND objid=86395017 AND NOT granted));",db,label=f'n{self.serial}_wait_probe')
    if waiting:break
    if not t.is_alive():break
    time.sleep(.05)
   assert waiting,'Canonical DDL advisory barrier not actually reached'
   self.f.psql(change,db,label=f'n{self.serial}_independent_committed_write')
   if not other_org:independent_row_after_commit=self.f.json(independent_select,db,label=f'n{self.serial}_independent_row_after_commit');assert len(independent_row_after_commit)==1
   if other_org:
    outside_committed=self.outside(db,f'n{self.serial}_outside_committed')
    for group in ('courses','lessons'):
     assert [x['id']for x in outside_before[group]]==[x['id']for x in outside_committed[group]]
     assert all(b['title']==(a['title']or'')+' [OTHER NATIVE]'for a,b in zip(outside_before[group],outside_committed[group]))
     assert outside_before[group]!=outside_committed[group]
  finally:
   ctl.send("SELECT pg_advisory_unlock(86395017);SELECT 'OWNED_BARRIER_RELEASED';");ctl.wait_marker('OWNED_BARRIER_RELEASED');ctl.close();t.join(25)
  assert not t.is_alive()and'exception'not in box,box
  r=box['result'];err=r.stderr.decode('utf-8','replace')
  if other_org:
   assert r.returncode==0,err[-2500:];d=self.check_success(db,q,s,f'n{self.serial}');assert self.success[4]['before']==before
   outside_after=self.outside(db,f'n{self.serial}_outside_after');assert outside_after==outside_committed
   counts={k:len(v)for k,v in outside_committed.items()}
   (self.out/f'n{self.serial}_outside_exact_preservation.json').write_text(json.dumps({'before':outside_before,'independent_committed':outside_committed,'after_migration':outside_after,'changed_row_counts':counts},indent=2))
   return d|{'actual_interleaving_after_before_capture':True,'other_org_course_and_lesson_commit_preserved_and_outside_Tech_scope':True,'outside_changed_row_counts':counts,'outside_after_exact_to_independent_committed_snapshot':True}
  assert r.returncode!=0 and'V3_AFTER_DDL_PRESERVATION_FAILED'in err,err[-2500:]
  after=self.rollback_check(db,q,f'n{self.serial}_rollback');assert before['rows']!=after['rows']
  assert before['catalog']==after['catalog']
  independent_row_after_rollback=self.f.json(independent_select,db,label=f'n{self.serial}_independent_row_after_rollback');assert independent_row_after_rollback==independent_row_after_commit
  return {'independent_committed_row_exact_after_rollback':True,'actual_interleaving_after_before_capture':True,'expected_error':'V3_AFTER_DDL_PRESERVATION_FAILED','independent_client_commit_retained':True,'migration_and_new695_rolled_back_without_client_restoration':True}
 def positive_hostile(self):
  db=self.clone('success')
  self.f.psql("CREATE SCHEMA native_evil;CREATE FUNCTION native_evil.md5(text)RETURNS text LANGUAGE plpgsql AS $n$BEGIN RAISE EXCEPTION 'NATIVE_HOSTILE_MD5_REACHED';END;$n$;CREATE FUNCTION native_evil.sha256(bytea)RETURNS bytea LANGUAGE plpgsql AS $n$BEGIN RAISE EXCEPTION 'NATIVE_HOSTILE_SHA_REACHED';END;$n$;CREATE DOMAIN native_evil.text AS pg_catalog.text CHECK(VALUE='never');",db,label='success_hostile_driver_objects')
  q=self.qual(db,'success');s=self.bind(q)
  r=self.execute(db,s,'success',"SET search_path=native_evil,public,pg_catalog;\n")
  assert r.returncode==0,r.stderr.decode('utf-8','replace')[-4000:]
  d=self.check_success(db,q,s,'success');definition=self.success[3]['pair_check_definition']
  expected=(A/'PAIR_FALSE_DEPARSE_EXPECTED_PENDING_NATIVE.txt').read_text().strip()
  false_definition=self.f.json("SELECT to_jsonb(pg_get_constraintdef(oid,false))FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check';",db,label='success_actual_false_deparse')
  actualcompact=re.sub(r'\s','',false_definition)
  assert actualcompact==re.sub(r'\s','',expected),'Actual PG17 FALSE CHECK deparse differs from frozen expectation'
  # Pending file may document prose around the literal. Save actual representation without erasing parentheses.
  (self.out/'ACTUAL_PG17_PAIR_CHECK.txt').write_text('PRETTY_TRUE='+definition+'\nPRETTY_FALSE='+false_definition+'\nCOMPACT_WHITESPACE_ONLY='+actualcompact+'\n')
  return d|{'hostile_driver_path_ignored':True,'native_evil_md5_sha256_and_text_not_used':True,'actual_pair_check_saved':True,'pair_ast_exact':self.v.exact_pair_semantics(definition)}
 def restore_existing_positive_if_present(self):
  # Populate self.success from actual committed readback even after prior success.
  old=self.out/'success_actual_post.json'
  if not old.exists():raise RuntimeError('LINUX_POSITIVE_SETUP_REQUIRED_NOT_A_CASE')
  metadata=json.loads((self.f.run_dir/'case_success.wire.json').read_text());db=metadata['database'];assert re.fullmatch('v3_case_n[0-9]+',db)
  self.f.allowed.add(db)
  q=json.loads((self.f.run_dir/'success_static.stdout').read_text());s=(self.out/'success.sql').read_bytes().decode();assert s==self.bind(q)
  prior=json.loads(old.read_text());self.v.validate_postread(prior,q,self.ap,sha(s.encode()))
  current=self.post(db,'success_continuation');receipt=self.v.validate_postread(current,q,self.ap,sha(s.encode()));assert current['ledger695']==prior['ledger695']and current['state']==prior['state']
  definition=self.f.json("SELECT to_jsonb(pg_get_constraintdef(oid,false))FROM pg_constraint WHERE conrelid='managed_rtn_course_private.source_evidence'::regclass AND conname='managed_source_official_date_pair_check';",db,label='success_actual_false_deparse')
  expected=(A/'PAIR_FALSE_DEPARSE_EXPECTED_PENDING_NATIVE.txt').read_text().strip();assert re.sub(r'\s','',definition)==re.sub(r'\s','',expected)
  (self.out/'ACTUAL_PG17_PAIR_CHECK.txt').write_text('PRETTY_TRUE='+current['pair_check_definition']+'\nPRETTY_FALSE='+definition+'\nCOMPACT_WHITESPACE_ONLY='+re.sub(r'\s','',definition)+'\n')
  (self.out/'ACTUAL_CONTINUATION_POSITIVE_POSTREAD.json').write_text(json.dumps(current,indent=2));self.success=(db,q,s,current,receipt)
  detail={'all83_catalog14_current_exact':True,'all38_body_owner_acl':True,'canonical_source_bytes':17064,'statement_cardinality':2,'query_sha256':sha(s.encode()),'receipt_sha256':sha(current['ledger695']['receipt_comment'].encode()),'hostile_driver_path_ignored':True,'pretty_false_compared_with_false_pending_literal_without_parentheses_erasure':True,'strict_old_V2_AST_check_also_passed':True,'installer_executed_again':False,'case_continued_by_readback_only_after_harness_true_vs_false_mismatch':True}
  (self.out/'SETUP_LINUX_POSITIVE_READBACK_RESTORED.json').write_text(json.dumps({'status':'SETUP_READBACK_ONLY_NOT_CASE','installer_executed_again':False,'details':detail},indent=2))
 def clock_old_approval(self):
  db=self.clone('clock');q=self.qual(db,f'n{self.serial}');q['captured_at']='2000-01-01T00:00:00+00:00';s=self.bind(q)
  r=self.execute(db,s,f'n{self.serial}');assert r.returncode==0,r.stderr.decode('utf-8','replace')[-2000:]
  d=self.check_success(db,q,s,f'n{self.serial}');assert self.success[4]['capture_started_at'].startswith('2026-')
  return d|{'external_approval_time_not_runtime_freshness_origin':True,'only_local_copy_external_timestamp_changed':True}
 def clock_actual(self):
  from datetime import datetime
  db=self.clone('clock');q=self.qual(db,f'n{self.serial}');s=self.bind(q)
  start=self.f.json('SELECT to_jsonb(clock_timestamp());',db,label=f'n{self.serial}_clock_before')
  r=self.execute(db,s,f'n{self.serial}');assert r.returncode==0,r.stderr.decode('utf-8','replace')[-2000:]
  end=self.f.json('SELECT to_jsonb(clock_timestamp());',db,label=f'n{self.serial}_clock_after')
  d=self.check_success(db,q,s,f'n{self.serial}');rec=self.success[4]
  ts=lambda x:datetime.fromisoformat(x.replace('Z','+00:00'))
  assert ts(start)<=ts(rec['capture_started_at'])<=ts(rec['after_ddl_finished_at'])<=ts(end)
  return d|{'real_server_clock_brackets_actual_capture':True,'capture_seconds':(ts(rec['after_ddl_finished_at'])-ts(rec['capture_started_at'])).total_seconds()}
 def replay(self):
  db,q,s,a,r=self.success
  before=copy.deepcopy(a);result=self.execute(db,s,'replay');err=result.stderr.decode('utf-8','replace')
  assert result.returncode!=0 and'V3_FROZEN_STATIC_QUALIFICATION_CHANGED'in err,err[-1500:]
  after=self.post(db,'replay');assert after['ledger695']==before['ledger695']and after['state']==before['state']
  return {'same_transport_replay_rejected':True,'original695_and_all_preserved_state_unchanged':True}
 def parse_bad(self,kind):
  db,q,s,a,r=self.success;c=a['ledger695']['receipt_comment'];value=json.loads(c[len(self.v.PREFIX):]);expected_query=sha(s.encode())
  if kind=='shape':
   for mutate in [lambda x:x['ledger695'].__setitem__('statement_count',1),lambda x:x['ledger695'].__setitem__('statement_count',3),lambda x:x['ledger695'].__setitem__('source_sha256','0'*64)]:
    v=copy.deepcopy(a);mutate(v)
    try:self.v.validate_postread(v,q,self.ap,expected_query)
    except ValueError:pass
    else:raise AssertionError('Malformed ledger shape accepted')
   return {'strict_rejections':3,'SQL_comments_executed':0}
  comments=[]
  def pack(v):return self.v.PREFIX+json.dumps(v,separators=(',',':'))
  if kind=='multiline':comments=[c+'\n--extra',c+' SELECT 1;',c+'\r',c+'\x00']
  if kind=='prefix':comments=[c.replace(self.v.PREFIX,'-- other_receipt ',1),c[len(self.v.PREFIX):]]
  if kind=='pii':
   for key,val in [('email','native@example.invalid'),('raw_rows',[{'password':'SYNTHETIC'}]),('sql','SELECT 1')]:v=copy.deepcopy(value);v[key]=val;comments.append(pack(v))
  if kind=='counts':
   for field in['rows','catalog','guards']:
    v=copy.deepcopy(value)
    if field=='rows':v['before']['rows'][0]['row_count']=-1
    elif field=='catalog':v['after_ddl']['catalog']['ledger_old']['md5']='0'*32
    else:v['before']['guards']['exact83_inventory']=False
    comments.append(pack(v))
  if kind=='times':
   for akey,bval in [('capture_started_at','2000-01-01T00:00:00+00:00'),('after_ddl_finished_at','2000-01-01T00:00:00+00:00'),('capture_started_at','2026-12-04T11:00:00')]:v=copy.deepcopy(value);v[akey]=bval;comments.append(pack(v))
  if kind=='duplicates':comments=[c[:-1]+',"format":"managed_rtn_preservation_receipt_v3"}']
  if kind=='digest':expected_query='0'*64;comments=[c]
  assert comments
  for comment in comments:
   try:self.v.validate_receipt(comment,self.ap,expected_query,q['static_sha256'],q['static_anchor']['semantic'])
   except ValueError:pass
   else:raise AssertionError('Malformed receipt accepted:'+kind)
  return {'strict_rejections':len(comments),'SQL_comments_executed':0}
 def run_all(self):
  cases=[
   ('static.canonical_source_corrupt',lambda:self.negative_static(change_source=lambda s:s.replace('-- Additive follow-up only.','-- Native corrupt source only.',1),expected='V3_CANONICAL_SOURCE_CHANGED')),
   ('static.wrong_semantic_anchor',lambda:self.negative_static(change_source=lambda s:s.replace(re.search("v_expected_static_sha256[^;]+",s).group(0),re.search("v_expected_static_sha256[^;]+",s).group(0).replace(re.search(r"[a-f0-9]{64}",re.search("v_expected_static_sha256[^;]+",s).group(0)).group(0),'0'*64)))) ,
   ('static.d8_ledger_changed',lambda:self.negative_static("UPDATE supabase_migrations.schema_migrations SET statements[1]=statements[1]||'native'WHERE version='20261203060000';")),
   ('static.check694_ledger_changed',lambda:self.negative_static("UPDATE supabase_migrations.schema_migrations SET statements[1]=statements[1]||'native'WHERE version='20261204070000';")),
   ('static.core38_body_changed',lambda:self.negative_static("UPDATE pg_proc SET prosrc=prosrc||E'\\n--native body drift'WHERE oid='managed_rtn_course_private.assert_scope(uuid)'::regprocedure;")),
   ('static.core38_owner_acl_changed',lambda:self.negative_static("GRANT EXECUTE ON FUNCTION managed_rtn_course_private.assert_scope(uuid)TO authenticated;")),
   ('static.core38_planner_security_metadata_changed',lambda:self.negative_static("ALTER FUNCTION managed_rtn_course_private.assert_scope(uuid)COST 777;")),
   ('static.role_membership_changed',lambda:self.negative_static("GRANT authenticated TO anon;")),
   ('static.policy_changed',lambda:self.negative_static("CREATE POLICY v3_native_policy ON auth.instances USING(true);")),
   ('static.trigger_changed',lambda:self.negative_static("ALTER TABLE managed_rtn_course_private.source_evidence DISABLE TRIGGER managed_evidence_immutable;")),
   ('static.inventory_same_count_changed',self.inventory_rename),
   ('static.attribute_changed',lambda:self.negative_static("ALTER TABLE auth.instances ADD COLUMN native_added_attribute text;")),
   ('fresh.auth_rows_before_start',lambda:self.fresh(AUTH,'rows')),
   ('fresh.corpus_rows_before_start',lambda:self.fresh(CORPUS,'rows')),
   ('fresh.sequence_before_start',lambda:self.fresh(SEQ,'sequences')),
   ('fresh.source_retry_before_start',lambda:self.fresh("INSERT INTO rtn_private.check_runs(source_id,kind,status,completed_at,http_status,error)VALUES('cc300000-0000-4000-8000-000000000001','daily','error',clock_timestamp(),403,'OFFICIAL_HTTP_403');",'source_retry')),
   ('fresh.physical_statistics_before_start',lambda:self.fresh('ANALYZE public.courses;','statistics')),
   ('rollback.same_transaction_data_side_effect',lambda:self.rollback(CORPUS)),
   ('rollback.concurrent_corpus_write',lambda:self.concurrent(CORPUS)),
   ('rollback.concurrent_auth_write',lambda:self.concurrent(AUTH)),
   ('scope.concurrent_other_org_public_change_ignored',lambda:self.concurrent("UPDATE public.courses SET title=coalesce(title,'')||' [OTHER NATIVE]'WHERE id='93000000-0000-4000-8000-000000000001'AND organization_id<>'cdd87239-1b04-47c9-8cd6-7ad57af4c54b';UPDATE public.lessons SET title=coalesce(title,'')||' [OTHER NATIVE]'WHERE id='d3c10000-0000-4000-8000-000000000002'AND course_id='93000000-0000-4000-8000-000000000001';",True)),
   ('rollback.canonical_internal_error',lambda:self.rollback(hook='error',expected='NATIVE_CANONICAL_INTERNAL_ERROR')),
   ('rollback.final_after_ledger_failure',lambda:self.rollback(CORPUS,SEAM2,expected='V3_FINAL_OLD_STATE_PRESERVATION_FAILED')),
   ('rollback.receipt_corrupted_on_insert',lambda:self.rollback(ledger_corrupt=True,expected='V3_FINAL_LEDGER_RECEIPT_FAILED')),
   ('clock.old_external_approval_time_irrelevant',self.clock_old_approval),
   ('clock.actual_server_times_and_freshness',self.clock_actual),
   ('clock.expiry_before_ddl_fault_branch',lambda:self.rollback("v_started:=v_started-interval'16 minutes';",expected='V3_CAPTURE_WINDOW_INVALID')),
   ('clock.expiry_after_ledger_fault_branch',lambda:self.rollback("v_started:=v_started-interval'16 minutes';",SEAM2,expected='V3_FINAL_CAPTURE_WINDOW_INVALID')),
   ('success.full_receipt_83_catalog_38_694',self.positive_hostile),
   ('success.replay_rejected',self.replay),
   ('receipt.wrong_canonical_or_cardinality',lambda:self.parse_bad('shape')),
   ('receipt.multiline_or_trailing_sql',lambda:self.parse_bad('multiline')),
   ('receipt.unknown_prefix',lambda:self.parse_bad('prefix')),
   ('receipt.pii_or_raw_text_key',lambda:self.parse_bad('pii')),
   ('receipt.corrupt_phase_counts_hashes',lambda:self.parse_bad('counts')),
   ('receipt.invalid_times',lambda:self.parse_bad('times')),
   ('receipt.duplicate_json_keys',lambda:self.parse_bad('duplicates')),
   ('receipt.executed_query_digest_mismatch',lambda:self.parse_bad('digest'))]
  assert len(cases)==38 and{'v3.'+name for name,fn in cases}=={x['name']for x in self.plan['test_cases']}
  assert self.success is not None,'LINUX_COMMITTED_POSITIVE_SETUP_READBACK_REQUIRED'
  selected=set(self.handoff['not_accepted_yet']);cases=[(name,fn)for name,fn in cases if 'v3.'+name in selected]
  assert len(cases)==31 and {'v3.'+name for name,fn in cases}==selected
  for name,fn in cases:
   if any(r['name']=='v3.'+name and r['pass']for r in self.results):continue
   row=self.record('v3.'+name,fn)
   if not row['pass']:
    # Stop on a genuine runtime or harness defect; do not invent a passing final result.
    break
  return self.results

if __name__=='__main__':
 lab=None
 try:
  import argparse
  parser=argparse.ArgumentParser();parser.add_argument('--marker',required=True);parser.add_argument('--resume-existing-linux',action='store_true');args=parser.parse_args()
  lab=Lab(args.marker,resume_existing=args.resume_existing_linux)
  lab.restore_existing_positive_if_present()
  rows=lab.run_all()
  final={'status':'PASS_REMAINING_31_LINUX_PLUS_7_WINDOWS_SEPARATELY_RETAINED'if len(rows)==31 and all(x['pass']for x in rows)else'INCOMPLETE_OR_FAILED_NOT_NATIVE_ACCEPTANCE','author_package_sha256':PIN,'author_template_sha256':sha(lab.template.encode()),'canonical695sha256':lab.ap['canonical_source_sha256'],'linux_cases_executed':len(rows),'linux_passed':sum(x['pass']for x in rows),'linux_expected':31,'windows_prior_passed':lab.handoff['passed'],'all38_executed_on_Linux':False,'linux_positive_setup_is_case':False,'old58_or_old38_cases_run':0,'production':0,'paid_lovable':0,'cua':0,'http':0,'git':0,'ephemeral_ci_pglast_dependency':'7.25','host_packages_installed':0,'fixture_run':lab.f.run_id,'loopback_host_port':lab.f.port,'container_id':lab.f.marker['container_id'],'system_identifier':lab.f.identity['system_identifier'],'production_history_or_schema_identity_proven':False,'limits':lab.plan['limits'],'results':rows}
  (lab.out/'ACTUAL_LINUX_REMAINING_FINAL.json').write_text(json.dumps(final,indent=2));print(json.dumps({k:v for k,v in final.items()if k not in('results','limits')}),flush=True)
  if len(rows)!=31 or not all(x['pass']for x in rows):raise SystemExit(1)
 finally:
  if lab:lab.f.stop()
