"""ROOT-APPROVED CI lifecycle only: one synthetic local Docker PostgreSQL17.11.
The case adapter only attaches. This script alone starts/stops its exact container.
No import-time commands, host packages, production credentials, HTTP client or Git.
"""
from pathlib import Path
import argparse,datetime,hashlib,importlib.metadata,ipaddress,json,os,re,shutil,subprocess,sys,time,uuid

H=Path(__file__).resolve().parent
REPO=H.parents[4]
IMAGE='postgres:17.11-bookworm'
HOST_PORT=54793
CONTEXT='default'
ENDPOINT='unix:///var/run/docker.sock'
READY='READY_ROOT_ACTUAL_PG17_11'
KIND='ROOT_CREATED_SYNTHETIC_LOCAL_DOCKER_PG17'
DATA='/var/lib/postgresql/data'

def sha(raw):return hashlib.sha256(raw).hexdigest()
def save(path,value):path.write_text(json.dumps(value,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')

def verify_layout():
 if sys.platform!='linux' or H.name!='linux-remaining' or H.parent.name!='native' or H.parent.parent.name!='managed-rtn-v3' or REPO.name in ('','/'):
  raise RuntimeError('ROOT_CI_LINUX_REPOSITORY_LAYOUT_REQUIRED')

def verify_freeze():
 freeze=H/'FROZEN_LINUX_REMAINING_ADAPTER.json';value=json.loads(freeze.read_text())
 for name,meta in value['adapter_files'].items():
  path=(H/name).resolve()
  if not path.is_relative_to(H) or not path.is_file() or path.stat().st_size!=meta['bytes'] or sha(path.read_bytes())!=meta['sha256']:
   raise RuntimeError('ROOT_CI_ADAPTER_FREEZE_CHANGED:'+name)
 for name,pin in value['unchanged_inputs'].items():
  path=(REPO/name).resolve()
  if not path.is_relative_to(REPO) or not path.is_file() or sha(path.read_bytes())!=pin:
   raise RuntimeError('ROOT_CI_SOURCE_FREEZE_CHANGED:'+name)
 return sha(freeze.read_bytes())

class Engine:
 def __init__(self,run_dir,executable=None,expected_sha=None):
  self.run_dir=run_dir
  candidate=executable or shutil.which('docker')
  if not candidate:raise RuntimeError('ROOT_CI_EXISTING_DOCKER_REQUIRED')
  self.exe=Path(candidate).resolve()
  if not self.exe.is_file():raise RuntimeError('ROOT_CI_DOCKER_EXECUTABLE_REQUIRED')
  self.exe_sha=sha(self.exe.read_bytes())
  if expected_sha is not None and self.exe_sha!=expected_sha:raise RuntimeError('ROOT_CI_DOCKER_EXECUTABLE_CHANGED')
  # No inherited token, secret, Docker host/context/TLS setting or package credential.
  docker_home=self.run_dir/'docker-home';docker_home.mkdir(exist_ok=True);docker_config=docker_home/'.docker';docker_config.mkdir(exist_ok=True)
  self.env={'PATH':'/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin','LANG':'C.UTF-8','LC_ALL':'C.UTF-8','DOCKER_CONFIG':str(docker_config),**{k:os.environ[k]for k in ['HOME']if k in os.environ}}
  self.serial=max([0]+[int(match.group(1))for path in self.run_dir.glob('root_*.json')if(match:=re.match(r'root_([0-9]+)_',path.name))])
 def run(self,args,label,timeout=30,allow_failure=False):
  self.serial+=1;prefix=self.run_dir/f'root_{self.serial:03d}_{label}'
  command=[str(self.exe),'--context',CONTEXT]+[str(x)for x in args]
  result=subprocess.run(command,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=self.env,timeout=timeout)
  prefix.with_suffix('.stdout').write_bytes(result.stdout);prefix.with_suffix('.stderr').write_bytes(result.stderr)
  save(prefix.with_suffix('.json'),{'command':command,'exit_code':result.returncode,'stdout_bytes':len(result.stdout),'stderr_bytes':len(result.stderr),'child_environment_keys':sorted(self.env)})
  if result.returncode and not allow_failure:raise RuntimeError('ROOT_CI_'+label+':'+result.stderr.decode('utf-8','replace')[-2000:])
  return result
 def json(self,args,label):return json.loads(self.run(args,label).stdout)
 def local_context(self):
  contexts=self.json(['context','inspect',CONTEXT],'context')
  if len(contexts)!=1 or contexts[0].get('Name')!=CONTEXT or contexts[0]['Endpoints']['docker']['Host']!=ENDPOINT:
   raise RuntimeError('ROOT_CI_EXACT_LOCAL_DOCKER_CONTEXT_REQUIRED')
 def inspect(self,cid,label='inspect'):
  values=self.json(['inspect','--type','container',cid],label)
  if len(values)!=1 or values[0]['Id']!=cid:raise RuntimeError('ROOT_CI_CONTAINER_IDENTITY_CHANGED')
  return values[0]

def exact_container(actual,marker,require_running):
 expected=[{'HostIp':'127.0.0.1','HostPort':str(HOST_PORT)}]
 if actual['Id']!=marker['container_id'] or actual['Image']!=marker['image_id'] or actual['Config'].get('Labels',{}).get('sintagma.v3.run_id')!=marker['run_id']:
  raise RuntimeError('ROOT_CI_OWN_CONTAINER_FENCE')
 mounts=actual['Mounts']
 if marker['container_mounts']is None:
  if len(mounts)!=1 or mounts[0].get('Type')!='tmpfs'or mounts[0].get('Destination')!=DATA or mounts[0].get('RW')is not True:raise RuntimeError('ROOT_CI_PROVISIONAL_OWN_TMPFS_FENCE')
 elif mounts!=marker['container_mounts']:raise RuntimeError('ROOT_CI_OWN_EXACT_MOUNTS_FENCE')
 if actual['HostConfig']['PortBindings']!={'5432/tcp':expected}:
  raise RuntimeError('ROOT_CI_OWN_PORT_OR_MOUNTS_FENCE')
 if require_running and actual['State']['Running']is not True:raise RuntimeError('ROOT_CI_OWN_CONTAINER_NOT_RUNNING')
 if actual['State']['Running']and actual['NetworkSettings']['Ports']!={'5432/tcp':expected}:
  raise RuntimeError('ROOT_CI_EXACT_PUBLISHED_LOOPBACK_FENCE')

def parser_inventory():
 target=REPO/'technoservice-latest-banks-and-methodics-20261203/unknown-date-author-dec4/v2/python-parser'
 distributions=list(importlib.metadata.distributions(path=[str(target)]))
 pglast=[item for item in distributions if item.metadata.get('Name','').lower()=='pglast']
 if len(pglast)!=1 or pglast[0].version!='7.25':raise RuntimeError('ROOT_CI_PINNED_PGLAST_7_25_REQUIRED')
 binaries=sorted((target/'pglast').glob('*.so'))
 if not binaries:raise RuntimeError('ROOT_CI_LINUX_PGLAST_EXTENSION_REQUIRED')
 return {'dependency':'pglast','version':pglast[0].version,'target':str(target.relative_to(REPO)),'host_packages_installed':0,'ephemeral_ci_dependencies':1,'linux_binary_files':[{'path':str(path.relative_to(REPO)),'bytes':path.stat().st_size,'sha256':sha(path.read_bytes())}for path in binaries]}

def emit_marker(path):
 output=os.environ.get('GITHUB_OUTPUT')
 if output:
  if '\n'in str(path)or'\r'in str(path):raise RuntimeError('ROOT_CI_MARKER_OUTPUT_PATH')
  with Path(output).open('a',encoding='utf-8')as stream:stream.write('marker='+str(path)+'\n')

def start():
 verify_layout();freeze_sha=verify_freeze();parser=parser_inventory()
 run_id=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'_'+uuid.uuid4().hex[:12]
 run_dir=H/'runs'/run_id;run_dir.mkdir(parents=True,exist_ok=False)
 engine=Engine(run_dir);marker_path=run_dir/'ROOT_CONTAINER.json';marker=None
 try:
  engine.local_context()
  save(run_dir/'ROOT_PREFLIGHT.json',{'status':'ROOT_CI_FROZEN_SOURCE_PREFLIGHT_PASS','freeze_sha256':freeze_sha,'parser_inventory':parser,'production':0,'paid_lovable_calls':0,'host_package_installs':0})
  # Exactly one pull. No retries, registry replacement, TLS overrides or auth login.
  engine.run(['pull',IMAGE],'official_pg17_11_pull_once',timeout=180)
  images=engine.json(['image','inspect',IMAGE],'image_identity')
  if len(images)!=1 or not re.fullmatch(r'sha256:[a-f0-9]{64}',images[0]['Id']):raise RuntimeError('ROOT_CI_IMAGE_ID_FENCE')
  image=images[0];digests=image.get('RepoDigests')or[]
  if not digests or not all(re.fullmatch(r'(?:docker.io/library/)?postgres@sha256:[a-f0-9]{64}',value)for value in digests):raise RuntimeError('ROOT_CI_OFFICIAL_IMAGE_DIGEST_REQUIRED')
  save(run_dir/'ROOT_ACTUAL_IMAGE.json',{'requested_official_tag':IMAGE,'image_id':image['Id'],'repo_digests':digests,'actual_pull_attempts':1})
  command=['run','--pull=never','--detach','--name','v3-ci-'+run_id.lower(),'--label','sintagma.v3.run_id='+run_id,'--publish','127.0.0.1:'+str(HOST_PORT)+':5432/tcp','--network','bridge','--mount','type=tmpfs,destination='+DATA+',tmpfs-size=1073741824,tmpfs-mode=0700','--env','POSTGRES_HOST_AUTH_METHOD=trust','--env','POSTGRES_USER=postgres','--env','POSTGRES_DB=postgres','--env','PGDATA='+DATA,image['Id'],'postgres','-c','timezone=UTC','-c','logging_collector=off','-c','autovacuum=off']
  result=engine.run(command,'start_owned_container',timeout=40);cid=result.stdout.decode().strip()
  if not re.fullmatch('[a-f0-9]{64}',cid):raise RuntimeError('ROOT_CI_FULL_CONTAINER_ID_REQUIRED')
  marker={'kind':KIND,'status':'NOT_READY_ROOT_CONTAINER_CREATED_ONLY','run_id':run_id,'docker_executable':str(engine.exe),'docker_executable_sha256':engine.exe_sha,'docker_context':CONTEXT,'docker_endpoint':ENDPOINT,'container_id':cid,'image_id':image['Id'],'image_repo_digests':digests,'requested_image_tag':IMAGE,'host_port':HOST_PORT,'container_port':5432,'container_mounts':None,'server_identity':None,'synthetic_only':True,'root_lifecycle_owner':True}
  # Persist exact creation identity before inspect so always-stop can fence/clean our CID.
  save(marker_path,marker);emit_marker(marker_path)
  actual=engine.inspect(cid,'started_identity');exact_container(actual,marker,True)
  marker['container_mounts']=actual['Mounts'];save(marker_path,marker)
  deadline=time.monotonic()+40;ready=False
  while time.monotonic()<deadline:
   probe=engine.run(['exec','--user','postgres',cid,'pg_isready','-h','127.0.0.1','-p','5432','-U','postgres','-d','postgres'],'readiness_probe',timeout=min(5,max(1,deadline-time.monotonic())),allow_failure=True)
   if probe.returncode==0:ready=True;break
   time.sleep(min(.5,max(0,deadline-time.monotonic())))
  if not ready:raise RuntimeError('ROOT_CI_PG_READINESS_40_SECOND_DEADLINE')
  actual=engine.inspect(cid,'before_published_wire_identity');exact_container(actual,marker,True)
  networks=actual['NetworkSettings']['Networks']
  if set(networks)!={'bridge'}:raise RuntimeError('ROOT_CI_EXACT_SYNTHETIC_BRIDGE_REQUIRED')
  expected_host=networks['bridge']['IPAddress'];ipaddress.ip_address(expected_host)
  from owned_linux_wire import OwnedWire
  connection=OwnedWire(HOST_PORT,'postgres',{'postgres'},timeout=15)
  try:
   query="SELECT jsonb_build_object('db',current_database(),'user',current_user,'host',host(inet_server_addr()),'port',inet_server_port(),'version',current_setting('server_version_num'),'data_directory',current_setting('data_directory'),'listen',current_setting('listen_addresses'),'system_identifier',(SELECT system_identifier::text FROM pg_control_system()));"
   response=connection.query(query)
   if response.returncode:raise RuntimeError('ROOT_CI_ACTUAL_PG_IDENTITY_QUERY_FAILED')
   identity=json.loads(response.stdout.decode().strip())
   if not(identity['db']=='postgres'and identity['user']=='postgres'and identity['host']==expected_host and identity['port']==5432 and int(identity['version'])==170011 and identity['data_directory']==DATA and identity['listen']=='*'and re.fullmatch('[0-9]{16,20}',identity['system_identifier'])):
    raise RuntimeError('ROOT_CI_ACTUAL_PG17_11_IDENTITY_FENCE')
   response=connection.query("COMMENT ON DATABASE postgres IS 'v3-synthetic:"+run_id+"';")
   if response.returncode:raise RuntimeError('ROOT_CI_POSTGRES_RUN_MARKER_FAILED')
   response=connection.query("SELECT to_jsonb(shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database'));")
   if response.returncode or json.loads(response.stdout.decode().strip())!='v3-synthetic:'+run_id:raise RuntimeError('ROOT_CI_POSTGRES_RUN_MARKER_READBACK_FAILED')
  finally:connection.close()
  actual=engine.inspect(cid,'after_published_wire_identity');exact_container(actual,marker,True)
  marker['server_identity']=identity;marker['status']=READY;marker['parser_inventory']=parser;marker['freeze_sha256']=freeze_sha
  save(marker_path,marker)
  save(run_dir/'ROOT_ACTUAL_RUNTIME_READY.json',{'status':READY,'container_id':cid,'image_id':image['Id'],'repo_digests':digests,'server_identity':identity,'postgres_comment_actual':'v3-synthetic:'+run_id,'loopback_host_port':HOST_PORT,'root_marker_sha256':sha(marker_path.read_bytes()),'root_runtime_start_count':1,'production':0,'host_package_installs':0,'ephemeral_ci_pglast_dependencies':1})
  print(json.dumps({'status':READY,'marker':str(marker_path),'container_id':cid,'image_id':image['Id']}),flush=True)
 except BaseException as error:
  save(run_dir/'ROOT_START_FAILURE.json',{'status':'FAILED_NOT_RUNTIME_READY','error_type':type(error).__name__,'error':str(error),'root_marker_available':marker_path.is_file(),'cleanup_required_by_root_stop':marker_path.is_file()})
  raise

def stop(marker_arg):
 verify_layout();path=Path(marker_arg).resolve()
 if path.name!='ROOT_CONTAINER.json'or not path.parent.is_relative_to(H/'runs')or not re.fullmatch('[A-Za-z0-9_]{12,80}',path.parent.name):raise RuntimeError('ROOT_CI_STOP_MARKER_PATH_FENCE')
 raw=path.read_bytes();marker=json.loads(raw)
 if marker['kind']!=KIND or marker['run_id']!=path.parent.name or marker['docker_context']!=CONTEXT or marker['docker_endpoint']!=ENDPOINT or marker['host_port']!=HOST_PORT or marker['container_port']!=5432 or not re.fullmatch('[a-f0-9]{64}',marker['container_id']):raise RuntimeError('ROOT_CI_STOP_ROOT_MARKER_FENCE')
 engine=Engine(path.parent,marker['docker_executable'],marker['docker_executable_sha256']);engine.local_context()
 actual=engine.inspect(marker['container_id'],'stop_owned_identity');exact_container(actual,marker,False)
 if path.read_bytes()!=raw:raise RuntimeError('ROOT_CI_STOP_MARKER_CHANGED')
 save(path.parent/'ROOT_STOP_EXACT_OWNER_FENCE.json',{'status':'PASS_EXACT_OWN_CONTAINER_ONLY','container_id':actual['Id'],'image_id':actual['Image'],'run_id':marker['run_id'],'mounts':actual['Mounts'],'host_port_bindings':actual['HostConfig']['PortBindings'],'marker_sha256':sha(raw)})
 engine.run(['rm','--force','--volumes',marker['container_id']],'remove_exact_owned_container',timeout=30)
 remaining=engine.run(['container','ls','--all','--quiet','--no-trunc','--filter','id='+marker['container_id']],'verify_owned_container_absent')
 if remaining.stdout.decode().strip():raise RuntimeError('ROOT_CI_OWN_CONTAINER_STILL_PRESENT')
 save(path.parent/'ROOT_ACTUAL_OWNED_CONTAINER_REMOVED.json',{'status':'OWN_CONTAINER_REMOVED_AFTER_EXACT_FENCE','container_id':marker['container_id'],'image_id':marker['image_id'],'run_id':marker['run_id'],'host_files_deleted':0,'other_containers_changed':0})
 print(json.dumps({'status':'OWN_CONTAINER_REMOVED','container_id':marker['container_id']}),flush=True)

def main():
 parser=argparse.ArgumentParser();sub=parser.add_subparsers(dest='operation',required=True);sub.add_parser('start');ending=sub.add_parser('stop');ending.add_argument('--marker',required=True);args=parser.parse_args()
 if args.operation=='start':start()
 else:stop(args.marker)

if __name__=='__main__':main()
