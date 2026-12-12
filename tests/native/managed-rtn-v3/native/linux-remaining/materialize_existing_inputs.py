"""Offline CI source-pin verification only. No SQL, copy, transform or old cases."""
from pathlib import Path
import json,hashlib
H=Path(__file__).resolve().parent;N=H.parent;ROOT=H.parents[4]
sha=lambda b:hashlib.sha256(b).hexdigest()
def main():
 freeze=json.loads((H/'FROZEN_LINUX_REMAINING_ADAPTER.json').read_text())
 for name,meta in freeze['adapter_files'].items():
  p=H/name
  if sha(p.read_bytes())!=meta['sha256']or p.stat().st_size!=meta['bytes']:raise RuntimeError('CI_FROZEN_ADAPTER_CHANGED:'+name)
 for name,pin in freeze['unchanged_inputs'].items():
  if sha((ROOT/name).read_bytes())!=pin:raise RuntimeError('CI_FROZEN_INPUT_CHANGED:'+name)
 profile=json.loads((N/'CI_SOURCE_PROFILE.json').read_text());records=[]
 for f in profile['setup_inputs']:
  p=(ROOT/f['source']).resolve()
  if not p.is_relative_to(ROOT)or not p.is_file()or f['target']!=f['source']:raise RuntimeError('CI_EXISTING_SOURCE_PATH_FENCE')
  raw=p.read_bytes()
  if sha(raw)!=f['sha256']or len(raw)!=f['bytes']:raise RuntimeError('CI_SETUP_SOURCE_PIN_CHANGED:'+f['source'])
  records.append({'path':f['source'],'bytes':len(raw),'sha256':sha(raw),'transport':'EXACT_EXISTING_SOURCE_BYTES_NO_NORMALIZATION','sql_executed':False})
 receipt={'status':'OFFLINE_EXISTING_SOURCE_VERIFICATION_ONLY_NO_SQL','original_setup_sources':records,'source_copies_or_transformations':0,'old_suites_run':0,'runtime_connections':0,'production_readbacks_uploaded':False,'client_corpus_uploaded':False,'host_packages_installed':0}
 (H/'CI_INPUT_MATERIALIZATION_RECEIPT.json').write_text(json.dumps(receipt,indent=2),encoding='utf-8')
 print(json.dumps({'status':receipt['status'],'source_count':len(records),'old_suites_run':0}),flush=True)
if __name__=='__main__':main()
