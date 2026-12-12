"""Fixture-only bounded PostgreSQL v3 simple protocol. No credentials/TLS/auth fallback.
Only the root-fenced local Docker PG17 published loopback port and synthetic DBs are accepted.
Not a production interface. Errors are backend fields, not simulated psql stderr.
"""
import socket,struct,json,subprocess,time
class WireError(RuntimeError):pass
class OwnedWire:
 def __init__(self,port,db,allowed,timeout=40):
  if type(port)is not int or not 1024<=port<=65535 or db not in allowed:raise WireError('OWNED_WIRE_ENDPOINT_FENCE')
  if not 0<timeout<=180:raise WireError('OWNED_WIRE_TIMEOUT_BOUND')
  self.deadline=time.monotonic()+timeout
  self.s=socket.create_connection(('127.0.0.1',port),timeout=min(5,self.remaining()))
  if self.s.getpeername()[:2]!=('127.0.0.1',port):self.s.close();raise WireError('OWNED_WIRE_PEER_FENCE')
  self.port=port;self.status=None;self.notices=[];self.parameters={};self.backend_pid=None
  try:self.startup(db)
  except BaseException:self.close();raise
 def remaining(self):
  remain=self.deadline-time.monotonic()
  if remain<=0:raise WireError('WIRE_ABSOLUTE_DEADLINE_EXPIRED')
  return remain
 def startup(self,db):
  self.s.settimeout(self.remaining())
  payload=struct.pack('!I',196608)+b'user\0postgres\0database\0'+db.encode()+b'\0client_encoding\0UTF8\0application_name\0owned_v3_native_wire\0\0'
  self.s.sendall(struct.pack('!I',len(payload)+4)+payload);authenticated=False
  for i in range(200):
   typ,b=self.recv()
   if typ==b'R':
    if len(b)!=4 or struct.unpack('!I',b)[0]!=0:self.close();raise WireError('OWNED_WIRE_AUTH_FALLBACK_FORBIDDEN')
    authenticated=True
   elif typ==b'S':
    fields=b.rstrip(b'\0').split(b'\0');assert len(fields)==2;self.parameters[fields[0].decode()]=fields[1].decode()
   elif typ==b'K':
    if len(b)!=8:raise WireError('BAD_BACKEND_KEY_LENGTH')
    self.backend_pid=struct.unpack('!II',b)[0]
   elif typ==b'N':self.notices.append(self.error_fields(b))
   elif typ==b'E':err=self.error_fields(b);self.close();raise WireError('OWNED_WIRE_STARTUP_BACKEND_ERROR:'+json.dumps(err))
   elif typ==b'Z':
    self.ready(b)
    if not authenticated or self.status!='I'or self.parameters.get('client_encoding')!='UTF8':raise WireError('OWNED_WIRE_STARTUP_STATE')
    break
   else:raise WireError('UNEXPECTED_STARTUP_MESSAGE:'+repr(typ))
  else:raise WireError('STARTUP_MESSAGE_LIMIT')
 def exact(self,n):
  if not 0<=n<=8388608:raise WireError('WIRE_MESSAGE_LENGTH_LIMIT')
  b=b''
  while len(b)<n:
   self.s.settimeout(self.remaining())
   x=self.s.recv(n-len(b))
   if not x:raise WireError('WIRE_UNEXPECTED_EOF')
   b+=x
  return b
 def recv(self):
  t=self.exact(1);n=struct.unpack('!I',self.exact(4))[0]
  if not 4<=n<=8388608:raise WireError('WIRE_INVALID_MESSAGE_LENGTH')
  return t,self.exact(n-4)
 def ready(self,b):
  if b not in(b'I',b'T',b'E'):raise WireError('WIRE_INVALID_TRANSACTION_STATUS')
  self.status=b.decode()
 @staticmethod
 def error_fields(b):
  result={};i=0
  while i<len(b)and b[i]:
   code=chr(b[i]);end=b.find(b'\0',i+1)
   if end<0 or code in result:raise WireError('WIRE_MALFORMED_ERROR_FIELDS')
   result[code]=b[i+1:end].decode('utf-8');i=end+1
  if i!=len(b)-1:raise WireError('WIRE_ERROR_FIELDS_TRAILING_BYTES')
  return result
 def query(self,sql):
  try:return self._query(sql)
  except BaseException:self.close();raise
 def _query(self,sql):
  raw=sql.encode('utf-8')
  if b'\0'in raw or len(raw)>1048576:raise WireError('WIRE_SQL_INPUT_BOUND')
  self.s.settimeout(self.remaining())
  self.s.sendall(b'Q'+struct.pack('!I',len(raw)+5)+raw+b'\0')
  outputs=[];errors=[];commands=[];columns=None;notices=[];total=0
  for i in range(10000):
   typ,b=self.recv();total+=len(b)
   if total>16777216:raise WireError('WIRE_RESPONSE_TOTAL_BOUND')
   if typ==b'T':
    if len(b)<2:raise WireError('WIRE_BAD_ROW_DESCRIPTION')
    columns=struct.unpack('!H',b[:2])[0];at=2
    for _ in range(columns):
     end=b.find(b'\0',at)
     if end<0 or end+19>len(b):raise WireError('WIRE_BAD_COLUMN_DESCRIPTION')
     at=end+19
    if at!=len(b):raise WireError('WIRE_ROW_DESCRIPTION_TRAILING_BYTES')
   elif typ==b'D':
    if len(b)<2:raise WireError('WIRE_BAD_ROW')
    n=struct.unpack('!H',b[:2])[0];at=2;row=[]
    if columns is None or n!=columns:raise WireError('WIRE_COLUMN_COUNT_CHANGED')
    for _ in range(n):
     if at+4>len(b):raise WireError('WIRE_SHORT_FIELD_LENGTH')
     size=struct.unpack('!i',b[at:at+4])[0];at+=4
     if size==-1:row.append('');continue
     if size<0 or at+size>len(b):raise WireError('WIRE_INVALID_FIELD_LENGTH')
     row.append(b[at:at+size].decode('utf-8'));at+=size
    if at!=len(b):raise WireError('WIRE_ROW_TRAILING_BYTES')
    outputs.append('|'.join(row))
   elif typ==b'C':
    if not b.endswith(b'\0'):raise WireError('WIRE_BAD_COMMAND_COMPLETE')
    commands.append(b[:-1].decode('utf-8'));columns=None
   elif typ==b'E':errors.append(self.error_fields(b));columns=None
   elif typ==b'N':notices.append(self.error_fields(b))
   elif typ==b'S':pass
   elif typ==b'I':
    if b:raise WireError('WIRE_BAD_EMPTY_QUERY_RESPONSE')
   elif typ==b'Z':
    self.ready(b);break
   else:raise WireError('UNSUPPORTED_QUERY_BACKEND_MESSAGE:'+repr(typ))
  else:raise WireError('QUERY_MESSAGE_LIMIT')
  stderr='\n'.join('BACKEND '+json.dumps(e,ensure_ascii=False)for e in errors)
  r=subprocess.CompletedProcess(['OWNED_LINUX_WIRE','127.0.0.1:'+str(self.port)],1 if errors else 0,('\n'.join(outputs)+'\n'if outputs else'').encode(),stderr.encode())
  r.backend_errors=errors;r.backend_notices=notices;r.transaction_status=self.status;r.commands=commands;r.backend_pid=self.backend_pid
  return r
 def close(self):
  if getattr(self,'s',None):
   try:self.s.sendall(b'X'+struct.pack('!I',4))
   except OSError:pass
   self.s.close();self.s=None
