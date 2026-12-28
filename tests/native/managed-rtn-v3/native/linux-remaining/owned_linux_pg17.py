"""Attach-only standard-library adapter for root-created synthetic local Docker PG17.
No runtime startup/shutdown, package install, HTTP or production connection code.
"""
from pathlib import Path
import hashlib,json,os,re,subprocess,time,queue
from owned_linux_wire import OwnedWire

def sha(raw):return hashlib.sha256(raw).hexdigest()

class OwnedLinuxPg17:
 def __init__(self,native_root,plan,marker_path,setup_mode=False):
  self.native=Path(native_root).resolve();self.workspace=self.native.parents[4]
  if self.native.name!='linux-remaining' or self.native.parent.name!='native' or self.native.parent.parent.name!='managed-rtn-v3':raise RuntimeError('LINUX_NATIVE_PATH_FENCE')
  freeze=json.loads((self.native/'FROZEN_LINUX_REMAINING_ADAPTER.json').read_text())
  for name,meta in freeze['adapter_files'].items():
   p=self.native/name
   if sha(p.read_bytes())!=meta['sha256']or p.stat().st_size!=meta['bytes']:raise RuntimeError('LINUX_FROZEN_ADAPTER_CHANGED:'+name)
  for name,pin in freeze['unchanged_inputs'].items():
   if sha((self.workspace/name).read_bytes())!=pin:raise RuntimeError('LINUX_FROZEN_INPUT_CHANGED:'+name)
  self.plan=plan;self.marker_path=Path(marker_path).resolve();self.marker_raw=self.marker_path.read_bytes();self.marker=json.loads(self.marker_raw)
  m=self.marker
  if m.get('status')!='READY_ROOT_ACTUAL_PG17_11'or m['kind']!='ROOT_CREATED_SYNTHETIC_LOCAL_DOCKER_PG17' or not re.fullmatch(r'[A-Za-z0-9_]{12,80}',m['run_id']):raise RuntimeError('LINUX_ROOT_MARKER_FENCE')
  self.run_id=m['run_id'];self.run_dir=self.marker_path.parent
  if self.run_dir.name!=self.run_id or not self.run_dir.is_relative_to(self.native/'runs'):raise RuntimeError('LINUX_RUN_DIRECTORY_FENCE')
  self.port=m['host_port'];self.identity=m['server_identity'];self.allowed={'postgres','managed_bridge_ci'};self.setup_mode=setup_mode;self.wire=True;self.started=True;self.steps=[]
  if type(self.port)is not int or not 1024<=self.port<=65535 or m['container_port']!=5432 or not re.fullmatch('[a-f0-9]{64}',m['container_id']) or not re.fullmatch('sha256:[a-f0-9]{64}',m['image_id']):raise RuntimeError('LINUX_CONTAINER_PIN_FENCE')
  self.engine=Path(m['docker_executable']).resolve()
  if not self.engine.is_file() or sha(self.engine.read_bytes())!=m['docker_executable_sha256']:raise RuntimeError('LINUX_ENGINE_BINARY_FENCE')
  self.env={k:os.environ[k]for k in ['SystemRoot','WINDIR','COMSPEC','TEMP','TMP','USERPROFILE','HOMEDRIVE','HOMEPATH','APPDATA','LOCALAPPDATA','HOME']if k in os.environ}
  self.env['PATH']=str(self.engine.parent)+os.pathsep+str(Path(self.env.get('SystemRoot','C:/Windows'))/'System32')
  self.flags=subprocess.CREATE_NO_WINDOW if os.name=='nt'else 0
  for f in plan['setup_only_inputs']:
   p=(self.workspace/f['path']).resolve()
   if not p.is_relative_to(self.workspace) or not p.is_file() or sha(p.read_bytes())!=f['sha256']:raise RuntimeError('LINUX_SETUP_PIN_CHANGED:'+f['path'])
  self._inspect();conn=self.connect_fenced('postgres',40);conn.close()
 def _docker(self,args):
  r=subprocess.run([str(self.engine),'--context',self.marker['docker_context']]+args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=self.env,timeout=8,creationflags=self.flags)
  if r.returncode:raise RuntimeError('LINUX_READONLY_DOCKER_FENCE:'+r.stderr.decode('utf-8','replace')[-1000:])
  return json.loads(r.stdout.decode('utf-8'))
 def _inspect(self):
  if self.marker_path.read_bytes()!=self.marker_raw:raise RuntimeError('LINUX_ROOT_MARKER_CHANGED')
  m=self.marker;c=self._docker(['context','inspect',m['docker_context']])
  endpoint=c[0]['Endpoints']['docker']['Host']
  if len(c)!=1 or endpoint!=m['docker_endpoint'] or not(endpoint.startswith('npipe:////./pipe/')or endpoint.startswith('unix:///')):raise RuntimeError('LINUX_DOCKER_LOCAL_ENDPOINT_FENCE')
  a=self._docker(['inspect','--type','container',m['container_id']])
  if len(a)!=1:raise RuntimeError('LINUX_DOCKER_CONTAINER_COUNT_FENCE')
  a=a[0];ports=a['NetworkSettings']['Ports'];expected=[{'HostIp':'127.0.0.1','HostPort':str(self.port)}]
  if a['Id']!=m['container_id'] or a['Image']!=m['image_id'] or a['State']['Running']is not True or a['Config'].get('Labels',{}).get('sintagma.v3.run_id')!=self.run_id or ports!={'5432/tcp':expected} or a['Mounts']!=m['container_mounts']:raise RuntimeError('LINUX_DOCKER_INSPECT_FENCE')
  return a
 def connect_fenced(self,db,timeout=40):
  if db not in self.allowed:raise RuntimeError('LINUX_DATABASE_ALLOWLIST_FENCE')
  self._inspect();conn=OwnedWire(self.port,db,self.allowed,timeout)
  try:
   r=conn.query("SELECT jsonb_build_object('db',current_database(),'user',current_user,'host',host(inet_server_addr()),'port',inet_server_port(),'version',current_setting('server_version_num'),'data_directory',current_setting('data_directory'),'listen',current_setting('listen_addresses'),'system_identifier',(SELECT system_identifier::text FROM pg_control_system()),'database_marker',shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database'));" )
   if r.returncode:raise RuntimeError('LINUX_IDENTITY_BACKEND_ERROR')
   a=json.loads(r.stdout.decode().strip());i=self.identity
   if not(a['db']==db and a['user']=='postgres'and a['host']==i['host']and a['port']==5432 and int(a['version'])==170011 and a['version']==i['version'] and a['data_directory']==i['data_directory']and a['listen']==i['listen']and a['system_identifier']==i['system_identifier']and a['database_marker']=='v3-synthetic:'+self.run_id):raise RuntimeError('LINUX_ACTUAL_CONNECTION_IDENTITY_FENCE')
   if db!='postgres' and not(self.setup_mode and db=='managed_bridge_ci'):
    r=conn.query('SELECT to_jsonb(t)FROM lab.v3_owned_fixture t;')
    if r.returncode or json.loads(r.stdout.decode().strip())!={'run_id':self.run_id}:raise RuntimeError('LINUX_ACTUAL_CONNECTION_LAB_MARKER_FENCE')
   return conn
  except BaseException:conn.close();raise
 def wire_sequence(self,statements,db,label,allow_failure=False,identity_probe=False,timeout=40):
  conn=self.connect_fenced(db,timeout);records=[]
  try:
   for sql in statements:
    if not sql:continue
    raw=sql
    if any(line.startswith('\\')for line in sql.splitlines()):
     if not self.setup_mode or any(line!='\\set ON_ERROR_STOP on'for line in sql.splitlines()if line.startswith('\\')):raise RuntimeError('LINUX_PSQL_META_COMMAND_FORBIDDEN')
     sql='\n'.join(line for line in sql.splitlines()if line!='\\set ON_ERROR_STOP on')+'\n'
    r=conn.query(sql);records.append({'input_sha256':sha(raw.encode()),'executed_query_sha256':sha(sql.encode()),'exact_setup_meta_line_removed':raw!=sql,'exit_code':r.returncode,'backend_pid':r.backend_pid,'transaction_status':r.transaction_status,'commands':r.commands,'backend_errors':r.backend_errors})
    if r.returncode:break
   if not records:raise RuntimeError('LINUX_EMPTY_SEQUENCE')
   (self.run_dir/(label+'.stdout')).write_bytes(r.stdout);(self.run_dir/(label+'.stderr')).write_bytes(r.stderr)
   (self.run_dir/(label+'.wire.json')).write_text(json.dumps({'driver':'root-owned-local-docker-stdlib-wire','host':'127.0.0.1','host_port':self.port,'container_id':self.marker['container_id'],'system_identifier':self.identity['system_identifier'],'run_id':self.run_id,'database':db,'statements':records},indent=2),encoding='utf-8')
   self.steps.append({'label':label,'exit_code':r.returncode})
   if r.returncode and not allow_failure:raise RuntimeError(label+':'+r.stderr.decode())
   return r
  finally:conn.close()
 def psql(self,sql,db='managed_bridge_ci',label='sql',allow_failure=False,timeout=120,identity_probe=False):return self.wire_sequence([sql],db,label,allow_failure,identity_probe,timeout)
 def json(self,sql,db='managed_bridge_ci',label='json'):
  r=self.psql(sql,db,label=label);return json.loads(r.stdout.decode().strip().splitlines()[-1])
 def create_template(self):
  if not self.setup_mode:raise RuntimeError('LINUX_TEMPLATE_SETUP_ONLY')
  self.psql('CREATE DATABASE managed_bridge_ci TEMPLATE template0;','postgres',label='03_database')
  self.psql("COMMENT ON DATABASE managed_bridge_ci IS 'v3-synthetic:"+self.run_id+"';",'postgres',label='03_database_run_marker')
 def mark_template(self):
  if not self.setup_mode:raise RuntimeError('LINUX_TEMPLATE_MARKER_SETUP_ONLY')
  self.psql("CREATE TABLE lab.v3_owned_fixture(run_id text PRIMARY KEY); INSERT INTO lab.v3_owned_fixture VALUES('"+self.run_id+"');",label='04_fixture_marker')
  self.setup_mode=False
  conn=self.connect_fenced('managed_bridge_ci');conn.close()
 def clone_case(self,n):
  if not re.fullmatch(r'[a-z0-9_]{1,40}',n):raise RuntimeError('LINUX_CASE_NAME_FENCE')
  db='v3_case_'+n
  self.psql('CREATE DATABASE "'+db+'" TEMPLATE managed_bridge_ci;','postgres',label='clone_'+n)
  self.psql('COMMENT ON DATABASE "'+db+"\" IS 'v3-synthetic:"+self.run_id+"';",'postgres',label='clone_'+n+'_marker')
  self.allowed.add(db);c=self.connect_fenced(db);c.close();return db
 def interactive(self,db):return InteractiveWire(self,db)
 def stop(self):
  # Root owns actual runtime lifecycle; a case-runner never stops this container.
  (self.run_dir/'ADAPTER_CLOSED_NO_RUNTIME_ACTION.json').write_text(json.dumps({'run_id':self.run_id,'container_id':self.marker['container_id'],'runtime_start_or_stop_actions':0,'steps':self.steps},indent=2),encoding='utf-8')

class InteractiveWire:
 def __init__(self,fixture,db):self.conn=fixture.connect_fenced(db,40);self.q=queue.Queue()
 def send(self,sql):
  r=self.conn.query(sql)
  if r.returncode:raise RuntimeError('LINUX_BARRIER_BACKEND_ERROR:'+r.stderr.decode())
  for line in r.stdout.decode().splitlines():self.q.put(line)
 def wait_marker(self,marker,timeout=10):
  end=time.monotonic()+timeout
  while time.monotonic()<end:
   try:line=self.q.get(timeout=max(.01,end-time.monotonic()))
   except queue.Empty:break
   if line==marker:return
  raise RuntimeError('LINUX_BARRIER_MARKER_TIMEOUT')
 def close(self):self.conn.close()
