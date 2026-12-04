"""SETUP ONLY. Root must first create and qualify the synthetic Linux container.
No Windows fixture restart, old test-suite replay, runtime start/stop or packages.
"""
from pathlib import Path
import argparse,json,hashlib,sys
from owned_linux_pg17 import OwnedLinuxPg17
from bootstrap_v3_fixture import bootstrap

H=Path(__file__).resolve().parent;N=H.parent;A=N.parent/'author'
PIN='88e23f4bc79d92f4934ee857b985517aceb441295e5cde7bc36ebdbb8e3a3ebe'
sha=lambda b:hashlib.sha256(b).hexdigest()

def main():
 parser=argparse.ArgumentParser();parser.add_argument('--marker',required=True);args=parser.parse_args()
 assert sha((A/'FROZEN_V3_AUTHOR_PACKAGE.json').read_bytes())==PIN
 manifest=json.loads((A/'FROZEN_V3_AUTHOR_PACKAGE.json').read_text())
 for name in json.loads((N/'CI_SOURCE_PROFILE.json').read_text())['author_runtime_files']:
  meta=manifest['files'][name];assert sha((A/name).read_bytes())==meta['sha256']and(A/name).stat().st_size==meta['bytes'],name
 plan=json.loads((N/'V3_NEW_NATIVE_VALIDATION_PLAN_R2.json').read_text());ap=json.loads((A/'STATIC_AND_SERVER_CAPTURE_PLAN.json').read_text())
 f=OwnedLinuxPg17(H,plan,args.marker,setup_mode=True)
 if (f.run_dir/'ACTUAL_SETUP_ONLY_RECEIPT.json').exists():raise RuntimeError('LINUX_EXISTING_SETUP_MUST_NOT_BE_REPLAYED')
 try:
  bootstrap(f,plan,ap)
  # Pinned baseline has two outside courses but no lessons. Seed one disclosed
  # synthetic outside lesson for the existing fixture course: this is SETUP only.
  f.psql("INSERT INTO public.lessons(id,course_id,title)SELECT 'd3c10000-0000-4000-8000-000000000002',id,'SYNTHETIC V3 OUTSIDE LESSON'FROM public.courses WHERE id='93000000-0000-4000-8000-000000000001'AND organization_id<>'cdd87239-1b04-47c9-8cd6-7ad57af4c54b';",label='setup_disclosed_one_outside_lesson')
  assert f.json("SELECT to_jsonb(count(*)=1)FROM public.lessons WHERE id='d3c10000-0000-4000-8000-000000000002'AND course_id='93000000-0000-4000-8000-000000000001';",label='setup_disclosed_outside_lesson_exact')is True
  from new_v3_linux_remaining_cases import Lab
  lab=Lab(args.marker)
  if (lab.out/'success_actual_post.json').exists():raise RuntimeError('LINUX_POSITIVE_SETUP_MUST_NOT_BE_REPLAYED')
  detail=lab.positive_hostile()
  receipt={'status':'SETUP_LINUX_POSITIVE_COMMIT_AND_POSTREAD_NOT_CASE','linux_positive_setup_is_accepted_case':False,'windows_database_copied':False,'windows_seven_proofs_replaced':False,'original_positive_test_replayed_as_case':False,'installer_setup_commits':1,'disclosed_outside_lesson_seeded_for_nonvacuous_case':1,'container_id':f.marker['container_id'],'image_id':f.marker['image_id'],'run_id':f.run_id,'system_identifier':f.identity['system_identifier'],'detail':detail,'new_linux_case_records':0,'production':0,'paid_calls':0,'ephemeral_ci_pglast_dependency':'7.25','host_packages_installed':0,'runtime_start_or_stop_actions':0}
  (lab.out/'SETUP_LINUX_POSITIVE_RECEIPT.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8')
  print(json.dumps(receipt),flush=True)
 finally:f.stop()

if __name__=='__main__':main()
