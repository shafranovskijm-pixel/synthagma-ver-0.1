import {act, cleanup, renderHook, waitFor} from "@testing-library/react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {restoreDrill, type Workbook} from "../practiceWorkbook";
import {usePracticeSync, type PracticeSyncScope} from "../usePracticeSync";

const m = vi.hoisted(() => ({
  session: vi.fn(), user: vi.fn(), enrollment: vi.fn(), from: vi.fn(),
  bucket: vi.fn(), download: vi.fn(), upload: vi.fn(), list: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {auth: {getSession: m.session, getUser: m.user}, from: m.from, storage: {from: m.bucket}},
}));

const scope: PracticeSyncScope = {
  userId: "11111111-1111-4111-8111-111111111111", organizationId: "22222222-2222-4222-8222-222222222222",
  courseId: "33333333-3333-4333-8333-333333333333", enrollmentId: "44444444-4444-4444-8444-444444444444",
  epoch: "3", sha256: "a".repeat(64),
};
const exercise = {number:1, page:1, prompt:"private-question", context:null, choices:["private-option"], solution:[0], why:"private-feedback", sources:[]};
const book: Workbook = {schema:1, revision:"a", code:"Б.9.3", source:"", sourceHash:"", observedAt:"", reviewDue:"", expires:"",
  cards:[exercise, {...exercise, number:2}, {number:3, page:1, prompt:"read-only"}]};
const enrollment = {id: scope.enrollmentId, user_id: scope.userId, course_id: scope.courseId,
  courses: {organization_id: scope.organizationId}, status:"active", expires_at:null, learning_progress_epoch:3};
const missing = {data:null, error:{status:404}};
const blob = (body:string) => ({data:{size:body.length, text:async () => body},error:null});
const empty = () => ({v:1, current:[0, "", 1], results:{}, saved:{}});
const remoteMarks = (ts:number) => JSON.stringify({v:1, current:[ts,"1234567890abcdef",2],
  saved:{1:[ts,"1234567890abcdef",false],3:[ts,"1234567890abcdef",true]},results:{1:[ts,"1234567890abcdef",true]}});
const start = (key="marks", s:PracticeSyncScope|undefined=scope) => renderHook(()=>usePracticeSync(book,key,{...s}));
const flush = async (r:ReturnType<typeof start>) => act(async()=>{ await r.result.current.flush(); });
const edit = (r:ReturnType<typeof start>) => act(()=>r.result.current.setState({current:3,results:{1:false},saved:[1]}));
beforeEach(()=>{
  vi.resetAllMocks();
  m.session.mockResolvedValue({data:{session:{user:{id:scope.userId},access_token:"test-session"}},error:null});
  m.user.mockResolvedValue({data:{user:{id:scope.userId}},error:null});
  const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    setHeader:vi.fn().mockReturnThis(),maybeSingle:m.enrollment};
  m.from.mockReturnValue(query);
  m.enrollment.mockResolvedValue({data:enrollment,error:null});
  m.list.mockResolvedValue({data:[],error:null});
  m.bucket.mockReturnValue({download:m.download,upload:m.upload,list:m.list});
  m.download.mockResolvedValue(missing);
  m.upload.mockResolvedValue({error:null});
});
afterEach(async()=>{
  cleanup();
  await Promise.resolve();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const replicaFolder=[scope.userId,"practice-v1",scope.organizationId,scope.courseId,scope.enrollmentId,
  scope.epoch,scope.sha256+"-devices"].join("/");
const replica={name:replicaFolder+"/"+"b".repeat(32)+".json",updated_at:new Date(1700000000000).toISOString()};
const singlePage={objects:[replica],folders:[],hasNext:false};
function mockListV2(response:unknown) {
  const listV2=vi.fn().mockResolvedValue(response);
  m.bucket.mockReturnValue({download:m.download,upload:m.upload,list:m.list,listV2});
  return listV2;
}

it("merges a complete V2 listing with the base and keeps fresh reads separate from versioned edits",async()=>{
  const listV2=mockListV2({data:singlePage,error:null});
  const base=blob(JSON.stringify({...empty(),results:{2:[90,"1234567890abcdef",false]}}));
  m.download.mockImplementation(async(path:string)=>path.split("?")[0]===replica.name ? blob(remoteMarks(100)) : base);
  const r=start(); await flush(r);
  expect(listV2).toHaveBeenCalledWith({prefix:replicaFolder+"/",limit:100,with_delimiter:true,
    sortBy:{column:"name",order:"asc"}});
  expect(r.result.current.state).toEqual({current:2,results:{1:true,2:false},saved:[3]});
  expect(r.result.current.readBack).toBe(true);
  const first=m.download.mock.calls[1][0] as string;
  expect(first).toMatch(/\.json\?cacheNonce=read-[a-f0-9]{16}$/);
  await flush(r);
  expect(m.download.mock.calls[3][0]).toMatch(/\.json\?cacheNonce=read-[a-f0-9]{16}$/);
  expect(m.download.mock.calls[3][0]).not.toBe(first);
  expect(m.upload).not.toHaveBeenCalled();
  act(()=>r.result.current.recordResult(2,true));
  await flush(r);
  expect(m.download).toHaveBeenLastCalledWith(replica.name+"?cacheNonce=1700000000000");
  expect(m.upload).toHaveBeenCalledTimes(1);
  expect(listV2).toHaveBeenCalledTimes(3);
  expect(m.list).not.toHaveBeenCalled();
});

it.each([
  {reason:"disabled feature",response:{data:null,error:{code:"FeatureNotEnabled"}}},
  {reason:"missing route",response:{data:null,error:{status:404}}},
  {reason:"another page",response:{data:{...singlePage,hasNext:true,nextCursor:"next"},error:null}},
])("uses the complete V1 listing when V2 reports $reason",async({response})=>{
  const listV2=mockListV2(response);
  const name="c".repeat(32)+".json";
  m.list.mockResolvedValue({data:[{name}],error:null});
  m.download.mockImplementation(async(path:string)=>path.split("?")[0]===replicaFolder+"/"+name
    ? blob(remoteMarks(100)) : missing);
  const r=start(); await flush(r);
  expect(listV2).toHaveBeenCalledTimes(1);
  expect(m.list).toHaveBeenCalledWith(replicaFolder,expect.objectContaining({limit:100,offset:0}));
  expect(m.download).toHaveBeenCalledTimes(2);
  expect(r.result.current.state).toEqual({current:2,results:{1:true},saved:[3]});
  expect(r.result.current.readBack).toBe(true);
  expect(m.upload).not.toHaveBeenCalled();
});

it.each([
  {reason:"denied",response:{data:null,error:{status:403}}},
  {reason:"rate limited",response:{data:null,error:{status:429}}},
  {reason:"foreign path",response:{data:{...singlePage,objects:[{name:"other/"+replica.name}]},error:null}},
  {reason:"duplicate",response:{data:{...singlePage,objects:[replica,replica]},error:null}},
  {reason:"invalid name",response:{data:{...singlePage,objects:[{name:replica.name+"?extra"}]},error:null}},
  {reason:"nested folder",response:{data:{...singlePage,folders:[{name:replicaFolder+"/other"}]},error:null}},
])("keeps local edits without falling back or writing after a V2 failure ($reason)",async({response})=>{
  const listV2=mockListV2(response);
  localStorage.setItem("marks",JSON.stringify({current:3,results:{1:false},saved:[1]}));
  const r=start(); await flush(r);
  expect(r.result.current.status).toBe("offline");
  expect(r.result.current.state).toEqual({current:3,results:{1:false},saved:[1]});
  expect(listV2).toHaveBeenCalledTimes(1);
  expect(m.list).not.toHaveBeenCalled();
  expect(m.download).toHaveBeenCalledTimes(1);
  expect(m.upload).not.toHaveBeenCalled();
});

it("rechecks only a missing acknowledged slot before confirming the other device can read it",async()=>{
  const base=blob(remoteMarks(100));
  m.download.mockResolvedValue(base);
  const r=start(); await flush(r);
  edit(r); await flush(r);
  const [path,body]=m.upload.mock.calls[0];
  const name=path.split("/").pop();
  m.list.mockResolvedValueOnce({data:[],error:null}).mockResolvedValue({data:[{name}],error:null});
  m.download.mockImplementation(async(p:string)=>p.split("?")[0]===path?blob(body):base);
  await flush(r);
  expect(m.list).toHaveBeenLastCalledWith(path.slice(0,path.lastIndexOf("/")),expect.objectContaining({search:name,limit:1}));
  expect(m.upload).toHaveBeenCalledTimes(1);
  expect(r.result.current.readBack).toBe(true);
});

it("a new answer during delayed visibility cannot overwrite an unread slot",async()=>{
  m.download.mockResolvedValue(blob(remoteMarks(100)));
  const r=start(); await flush(r);
  edit(r); await flush(r);
  const [path]=m.upload.mock.calls[0];
  m.list.mockResolvedValueOnce({data:[],error:null}).mockResolvedValue({data:[{name:path.split("/").pop()}],error:null});
  m.download.mockImplementation(async(p:string)=>{
    if (p.split("?")[0]!==path) return blob(remoteMarks(100));
    r.result.current.recordResult(1,true);
    return missing;
  });
  await flush(r);
  expect(r.result.current.state.results[1]).toBe(true);
  expect(m.upload.mock.calls[1][2].upsert).toBe(false);
});

it("confirmed base remains local if a read lags, and a new edit still writes",async()=>{
  const r=start(); await flush(r);
  edit(r); await flush(r);
  const [,body]=m.upload.mock.calls[0];
  await flush(r);
  expect(r.result.current.readBack).not.toBe(true);
  expect(m.upload).toHaveBeenCalledTimes(1);
  expect(r.result.current.state.saved).toEqual([1]);
  m.download.mockResolvedValue(blob(body));
  act(()=>r.result.current.recordResult(1,true));
  await flush(r);
  expect(m.upload).toHaveBeenCalledTimes(2);
  expect(JSON.parse(m.upload.mock.calls[1][1]).results[1][2]).toBe(true);
});

it.each([1700000000000, null])("uses one fresh read per known replica on entry and demand even for a lagging LIST (%s)",async version=>{
  const name="b".repeat(32)+".json";
  const updated_at=version ? new Date(version).toISOString() : null;
  m.list.mockResolvedValue({data:[{name,updated_at}],error:null});
  let now=100;
  m.download.mockImplementation(async(p:string)=>p.includes("-devices/")
    ? blob(/\?cacheNonce=read-[a-f0-9]{16}$/.test(p) ? remoteMarks(now) : JSON.stringify(empty()))
    : blob(JSON.stringify(empty())));
  const r=start(); await flush(r);
  expect(r.result.current.state.saved).toEqual([3]);
  const first=m.download.mock.calls[1][0] as string;
  expect(first).toMatch(/-devices\/b{32}\.json\?cacheNonce=read-[a-f0-9]{16}$/);
  now=210;
  await flush(r);
  const next=m.download.mock.calls[3][0] as string;
  expect(next.split("?")[0]).toBe(first.split("?")[0]);
  expect(next).not.toBe(first);
  expect(JSON.parse(localStorage.getItem("marks")!)._marks.saved[3][0]).toBe(210);
  expect(m.list).toHaveBeenCalledTimes(2);
  expect(m.download).toHaveBeenCalledTimes(4);
  expect(m.upload).not.toHaveBeenCalled();
  expect(r.result.current.readBack).toBe(true);
});

it.each(["focus","visibilitychange","online"])("refreshes a stale replica on %s without a manual click",async event=>{
  const name="b".repeat(32)+".json";
  const updated_at=event==="online" ? null : new Date(1700000000000).toISOString();
  m.list.mockResolvedValue({data:[{name,updated_at}],error:null});
  const initial=JSON.stringify({v:1,current:[100,"1234567890abcdef",1],
    saved:{1:[100,"1234567890abcdef",true]},results:{1:[100,"1234567890abcdef",false]}});
  let phone=initial;
  const cache=new Map<string,string>();
  m.download.mockImplementation(async(p:string)=>{
    if(!p.includes("-devices/")) return blob(JSON.stringify(empty()));
    if(!cache.has(p)) cache.set(p,phone);
    return blob(cache.get(p)!);
  });
  const r=start(); await flush(r);
  const resume=async()=>act(async()=>{
    if(event==="visibilitychange"){
      document.dispatchEvent(new Event(event));
      window.dispatchEvent(new Event("focus"));
    } else window.dispatchEvent(new Event(event));
  });
  await resume();
  expect(r.result.current.state).toEqual({current:1,results:{1:false},saved:[1]});
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  phone=remoteMarks(200);
  await resume();
  expect(m.list).toHaveBeenCalledTimes(2);
  visibility.mockReturnValue("visible");
  await resume();
  expect(r.result.current.state).toEqual({current:2,results:{1:true},saved:[3]});
  expect(r.result.current.readBack).toBe(true);
  expect(m.list).toHaveBeenCalledTimes(3);
  expect(m.download).toHaveBeenCalledTimes(6);
  expect(m.upload).not.toHaveBeenCalled();
});

it.each([true,false])("merges a phone correction with a local edit on return (read started=%s)",async started=>{
  const name="c".repeat(32)+".json";
  m.list.mockResolvedValue({data:[{name}],error:null});
  const base=blob(JSON.stringify(empty()));
  m.download.mockResolvedValue(base);
  const r=start(); await flush(r);
  let release!:(res:ReturnType<typeof blob>)=>void;
  const lagging=new Promise(resolve=>{release=resolve;});
  // The phone also answered #2 earlier, but its clock is one minute ahead.
  const phone=JSON.parse(remoteMarks(200));
  phone.results[2]=[Date.now()+60_000,"1234567890abcdef",true];
  m.download.mockImplementation(async(p:string)=>!p.includes("-devices/") ? base
    : p.includes("?cacheNonce=read-") ? blob(JSON.stringify(phone)) : lagging);
  act(()=>r.result.current.recordResult(2,false));
  let saving:Promise<void>|undefined;
  if(started){
    act(()=>{saving=r.result.current.flush();});
    await waitFor(()=>expect(m.download).toHaveBeenCalledTimes(4));
  }
  await act(async()=>{
    window.dispatchEvent(new Event("focus"));
    release(base);
    await saving;
  });
  expect(r.result.current.state).toEqual({current:2,results:{1:true,2:false},saved:[3]});
  expect(m.list).toHaveBeenCalledTimes(started?3:2);
  expect(m.upload).toHaveBeenCalledTimes(1);
  const sent=JSON.parse(m.upload.mock.calls[0][1]);
  expect(sent.results[1]).toEqual(phone.results[1]);
  expect(sent.saved[3]).toEqual(phone.saved[3]);
  expect(sent.results[2][2]).toBe(false);
  expect(sent.results[2][0]).toBeGreaterThan(phone.results[2][0]);
  expect(m.download.mock.calls.some(([p])=>p.endsWith(name))).toBe(started);
});

it("keeps the listed version on routine edits without changing the stored path",async()=>{
  const name="b".repeat(32)+".json";
  const version=1700000000000;
  m.list.mockResolvedValue({data:[{name,updated_at:new Date(version).toISOString()}],error:null});
  m.download.mockResolvedValue(blob(remoteMarks(100)));
  const r=start(); await flush(r);
  edit(r); await flush(r);
  expect(m.download.mock.calls[3][0]).toMatch(/-devices\/b{32}\.json\?cacheNonce=1700000000000$/);
  expect(m.upload).toHaveBeenCalledTimes(1);
  expect(m.upload.mock.calls[0][0]).not.toContain("?");
});
it("never forwards untrusted listing text to a download URL",async()=>{
  const slot="a".repeat(32)+".json";
  m.list.mockResolvedValue({data:[{name:slot,updated_at:"not-a-date&path=other"}],error:null});
  m.download.mockResolvedValue(blob(JSON.stringify(empty())));
  const r=start(); await flush(r);
  expect(m.download.mock.calls[1][0]).toMatch(/-devices\/a{32}\.json\?cacheNonce=read-[a-f0-9]{16}$/);
  expect(m.upload).not.toHaveBeenCalled();
});
it("reads an archive without creating slots, migrating or mutating old marks",async()=>{
  const old = JSON.stringify({current:1,results:{2:false},saved:[2]});
  localStorage.setItem("archive",old);
  m.download.mockResolvedValue(blob(remoteMarks(Date.now())));
  const r=renderHook(()=>usePracticeSync(book,"archive",scope,true));
  await flush(r);
  const expected = {current:2,results:{1:true,2:false},saved:[2,3]};
  expect(r.result.current.state).toEqual(expected);
  act(()=>{r.result.current.recordResult(2,true);r.result.current.setState({current:1,results:{},saved:[]});});
  await flush(r);
  expect(r.result.current.state).toEqual(expected);
  expect(m.download).toHaveBeenCalled();
  expect(m.upload).not.toHaveBeenCalled();
  r.unmount();
  expect(localStorage.getItem("archive")).toEqual(old);
});

it("preview and malformed scopes make zero network calls",async()=>{
  const a=renderHook(()=>usePracticeSync(book));
  act(()=>a.result.current.setState({current:2,results:{},saved:[2]}));
  await act(async()=>{await a.result.current.flush();});
  expect(localStorage.length).toBe(0);
  expect(a.result.current.status).toBe("local");
  const b=start("marks",{...scope,epoch:"../other"});
  edit(b); await flush(b);
  expect(m.session).not.toHaveBeenCalled();
  expect(m.from).not.toHaveBeenCalled();
  expect(m.bucket).not.toHaveBeenCalled();
});
it("writes no empty workbook and migrates legacy state on a confirmed missing object",async()=>{
  const first=start(); await flush(first);
  expect(first.result.current.status).toBe("synced");
  expect(m.upload).not.toHaveBeenCalled();
  first.unmount();
  localStorage.setItem("marks",JSON.stringify({current:3,results:{1:false,3:true,4:true},saved:[2]}));
  m.download.mockResolvedValueOnce({data:null,error:{originalError:{status:400,clone:()=>({json:async()=>({statusCode:"404"})})}}});
  const r=start(); await flush(r);
  const path=[scope.userId,"practice-v1",scope.organizationId,scope.courseId,scope.enrollmentId,"3",scope.sha256+".json"].join("/");
  expect(m.user).toHaveBeenCalledWith("test-session");
  expect(m.from).toHaveBeenCalledWith("enrollments");
  expect(m.bucket).toHaveBeenCalledWith("student-documents");
  expect(m.download).toHaveBeenCalledWith(path);
  expect(m.upload).toHaveBeenCalledWith(path,expect.any(String),expect.objectContaining({upsert:false,cacheControl:"0"}));
  const body=m.upload.mock.calls[0][1];
  expect(body).not.toMatch(/private|test-session|read-only|11111111|solution|choices/);
  expect(JSON.parse(body)).toEqual({v:1,current:[0,"",3],results:{1:[0,"",false]},saved:{2:[0,"",true]}});
  expect(restoreDrill(book,"marks")).toEqual({current:3,results:{1:false},saved:[2]});
});
it("takes the latest dated marks per field and does not resurrect removed bookmarks",async()=>{
  localStorage.setItem("marks",JSON.stringify({current:1,results:{1:false,2:true},saved:[1,2]}));
  m.download.mockResolvedValue(blob(remoteMarks(Date.now())));
  const r=start(); await flush(r);
  expect(r.result.current.state).toEqual({current:2,results:{1:true,2:true},saved:[2,3]});
  expect(m.upload.mock.calls[0][0]).toMatch(/-devices\/[a-f0-9]{32}\.json$/);
  expect(m.upload.mock.calls[0][2].upsert).toBe(false);
  expect(JSON.parse(m.upload.mock.calls[0][1]).saved[1][2]).toBe(false);
  const cloud=m.upload.mock.calls[0][1];
  r.unmount();
  m.download.mockResolvedValue(blob(cloud));
  const other=start("another-device"); await flush(other);
  expect(other.result.current.state).toEqual({current:2,results:{1:true,2:true},saved:[2,3]});
  expect(m.upload).toHaveBeenCalledTimes(1);
});
it("merges a delayed response into a newer local edit without accepting old position, answer or bookmark",async()=>{
  let deliver:(value:ReturnType<typeof blob>)=>void;
  m.download.mockReturnValueOnce(new Promise(resolve=>{deliver=resolve;}));
  const r=start();
  await waitFor(()=>expect(m.download).toHaveBeenCalledTimes(1));
  edit(r);
  deliver(blob(remoteMarks(100)));
  await flush(r);
  expect(r.result.current.state).toEqual({current:3,results:{1:false},saved:[1,3]});
  expect(m.upload).toHaveBeenCalledTimes(1);
  const merged=JSON.parse(m.upload.mock.calls[0][1]);
  expect(merged.saved[1][2]).toBe(true);
  expect(merged.results[1][2]).toBe(false);
});
it("flushes edits made while a previous upload is in flight",async()=>{
  const r=start(); await flush(r);
  let deliver:(value:{error:null})=>void;
  m.upload.mockReturnValueOnce(new Promise(resolve=>{deliver=resolve;}));
  edit(r);
  let inFlight: Promise<void>;
  act(()=>{ inFlight = r.result.current.flush(); });
  await waitFor(()=>expect(m.upload).toHaveBeenCalledTimes(1));
  act(()=>r.result.current.setState(old=>({...old,results:{1:true},saved:[]})));
  m.download.mockResolvedValue(blob(m.upload.mock.calls[0][1]));
  deliver({error:null});
  await act(async()=>{await inFlight;});
  expect(m.upload).toHaveBeenCalledTimes(2);
  const last=JSON.parse(m.upload.mock.calls[1][1]);
  expect(last.saved[1][2]).toBe(false);
  expect(last.results[1][2]).toBe(true);
  expect(r.result.current.status).toBe("synced");
});
it.each([false,true])("skips a consumed navigation timer after an overlapping sync (edit during upload=%s)",async later=>{
  let deliver!:(value:ReturnType<typeof blob>)=>void;
  const base=blob(remoteMarks(100));
  m.download.mockReturnValueOnce(new Promise(resolve=>{deliver=resolve;}));
  const r=start();
  await waitFor(()=>expect(m.download).toHaveBeenCalledTimes(1));
  // Capture the opening exchange before navigating. A manual flush after the
  // clicks would itself cancel the timer, hiding a redundant follow-up read.
  const opening=r.result.current.flush();
  vi.useFakeTimers();
  m.upload.mockImplementation(async(path:string,payload:string)=>{
    m.list.mockResolvedValue({data:[{name:path.split("/").pop()}],error:null});
    m.download.mockImplementation(async(p:string)=>p.split("?")[0]===path ? blob(payload) : base);
    if(later && m.upload.mock.calls.length===1) r.result.current.recordPosition(2);
    return {error:null};
  });
  await act(async()=>{
    for(const n of [2,1,3]) r.result.current.recordPosition(n);
    deliver(base);
    await opening;
  });
  const exchanges=later ? 2 : 1;
  expect(m.upload).toHaveBeenCalledTimes(exchanges);
  expect(JSON.parse(m.upload.mock.calls[exchanges-1][1]).current[2]).toBe(later ? 2 : 3);
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  expect(m.user).toHaveBeenCalledTimes(exchanges);
  expect(m.list).toHaveBeenCalledTimes(exchanges);
  await flush(r);
  expect(m.list).toHaveBeenCalledTimes(exchanges+1);
  expect(m.upload).toHaveBeenCalledTimes(exchanges);
  expect(r.result.current.readBack).toBe(true);
  expect(r.result.current.state).toEqual({current:later ? 2 : 3,results:{1:true},saved:[3]});
});
it("coalesces clicks, flushes on hide and persists synchronously for reload",async()=>{
  const r=start(); await flush(r);
  vi.useFakeTimers();
  edit(r);
  act(()=>r.result.current.setState(s=>({...s,current:2})));
  expect(restoreDrill(book,"marks")).toEqual({current:2,results:{1:false},saved:[1]});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1100);});
  expect(m.upload).not.toHaveBeenCalled();
  await act(async()=>{await vi.advanceTimersByTimeAsync(200);});
  expect(m.upload).toHaveBeenCalledTimes(1);
  act(()=>r.result.current.setState(s=>({...s,current:1})));
  await act(async()=>{window.dispatchEvent(new Event("pagehide")); await vi.advanceTimersByTimeAsync(0);});
  expect(m.upload).toHaveBeenCalledTimes(2);
  expect(JSON.parse(m.upload.mock.calls[1][1]).current[2]).toBe(1);
});
it.each(["session","actor","enrollment","epoch","organization","cancelled","expired"])("rejects mismatched %s",async cause=>{
  if(cause==="session")m.session.mockResolvedValue({data:{session:null}});
  if(cause==="actor")m.user.mockResolvedValue({data:{user:{id:"other"}}});
  const row={...enrollment};
  if(cause==="enrollment")row.id="other";
  if(cause==="epoch")row.learning_progress_epoch=4;
  if(cause==="organization")row.courses={organization_id:"other"};
  if(cause==="cancelled")row.status="cancelled";
  if(cause==="expired")row.expires_at="2020-01-01";
  m.enrollment.mockResolvedValue({data:row});
  const r=start(); await flush(r);
  expect(r.result.current.status).toBe("offline");
  expect(m.bucket).not.toHaveBeenCalled();
});
it("rejects a late response after another actor signs in",async()=>{
  m.download.mockImplementation(async()=>{
    m.session.mockResolvedValue({data:{session:null}});
    return blob(remoteMarks(200));
  });
  const r=start(); await flush(r);
  expect(r.result.current.status).toBe("offline");
  expect(r.result.current.state.results).toEqual({});
  expect(m.upload).not.toHaveBeenCalled();
});
it.each([{error:{status:403}},{error:{status:503}},blob("broken"),blob(JSON.stringify({...empty(),results:{3:[0,"",true]}}))])
  ("does not overwrite an inaccessible or invalid remote file",async failed=>{
    m.download.mockResolvedValue(failed);
    const r=start(); await flush(r);
    expect(r.result.current.status).toBe("offline");
    edit(r); await flush(r);
    expect(m.upload).not.toHaveBeenCalled();
    expect(restoreDrill(book,"marks").saved).toEqual([1]);
    m.download.mockResolvedValue(missing);
    await act(async()=>{window.dispatchEvent(new Event("online")); await r.result.current.flush();});
    expect(r.result.current.status).toBe("synced");
    expect(m.upload).toHaveBeenCalledTimes(1);
  });
it("reads the other browser's new object before retrying a create conflict", async()=>{
  const r=start(); await flush(r);
  m.download.mockResolvedValueOnce(missing).mockResolvedValue(blob(remoteMarks(200)));
  m.upload.mockResolvedValueOnce({error:{statusCode:"409"}});
  edit(r); await flush(r);
  expect(m.upload).toHaveBeenCalledTimes(2);
  expect(m.upload.mock.calls[0][2].upsert).toBe(false);
  expect(m.upload.mock.calls[1][0]).not.toBe(m.upload.mock.calls[0][0]);
  expect(m.upload.mock.calls[1][2].upsert).toBe(false);
  expect(r.result.current.state.saved).toEqual([1,3]);
  expect(r.result.current.status).toBe("synced");
});
it("stops after a second create conflict and keeps local edits",async()=>{
  const r=start(); await flush(r);
  m.upload.mockResolvedValue({error:{status:409}});
  edit(r); await flush(r);
  expect(m.upload).toHaveBeenCalledTimes(2);
  expect(r.result.current.status).toBe("offline");
  expect(restoreDrill(book,"marks").saved).toEqual([1]);
});
it("keeps a valid cloud state when browser storage is unavailable",async()=>{
  vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error("blocked");});
  m.download.mockResolvedValue(blob(remoteMarks(200)));
  const r=start(); await flush(r);
  expect(r.result.current.volatile).toBe(true);
  expect(r.result.current.status).toBe("synced");
  expect(r.result.current.state.saved).toEqual([3]);
  expect(m.upload).not.toHaveBeenCalled();
});
it("recovers from a transient read and never overwrites an unread server state", async()=>{
  m.download.mockResolvedValueOnce({error:{message:"Failed to fetch"}}).mockResolvedValue(blob(remoteMarks(300)));
  const r=start(); await flush(r);
  expect(m.download).toHaveBeenCalledTimes(2);
  expect(m.upload).not.toHaveBeenCalled();
  expect(r.result.current.state.saved).toEqual([3]);
  expect(r.result.current.status).toBe("synced");
});

// The Б.2.1 supplement appends reading slots. Losing access to the extra
// document temporarily does not change the base digest or renumber exercises.
const fullB21: Workbook = {...book, code:"Б.2.1", total:3, cards:[
  {...exercise, sourceNumber:1},
  {...exercise, number:2, sourceNumber:3},
  {number:3, sourceNumber:2, page:1, prompt:"additional reading"},
]};
const baseB21: Workbook = {...fullB21, cards:fullB21.cards.slice(0,2)};
const startB21 = (edition:Workbook, key="b21") => renderHook(()=>usePracticeSync(edition,key,scope));
const extraMarks = {
  v:1, current:[100,"1234567890abcdef",3],
  saved:{3:[101,"1234567890abcdef",true]}, results:{1:[102,"1234567890abcdef",true]},
};
const editBase = (r:ReturnType<typeof startB21>) => act(()=>r.result.current.setState(prev=>({
  ...prev, results:{1:false,2:true}, saved:[2],
})));

it("syncs both Б.2.1 exercises without overwriting a remote reading position or bookmark",async()=>{
  m.download.mockResolvedValue(blob(JSON.stringify(extraMarks)));
  const base=startB21(baseB21); await flush(base);
  expect(base.result.current.status).toBe("synced");
  expect([1,2]).toContain(base.result.current.state.current);
  expect(base.result.current.state.saved).toEqual([]);
  expect(base.result.current.state.results).toEqual({1:true});
  expect(m.upload).not.toHaveBeenCalled();
  editBase(base); await flush(base);
  expect(base.result.current.status).toBe("synced");
  expect(m.upload).toHaveBeenCalledTimes(1);
  const [path,payload]=m.upload.mock.calls[0];
  const merged=JSON.parse(payload);
  expect(merged.current).toEqual(extraMarks.current);
  expect(merged.saved[3]).toEqual(extraMarks.saved[3]);
  expect(merged.saved[2][2]).toBe(true);
  expect(merged.results[1][2]).toBe(false);
  expect(merged.results[2][2]).toBe(true);
  expect(merged.results[3]).toBeUndefined();
  base.unmount();
  m.list.mockResolvedValue({data:[{name:path.split('/').pop()}],error:null});
  m.download.mockImplementation(async (p:string)=>blob(p.split("?")[0]===path ? payload : JSON.stringify(extraMarks)));
  const full=startB21(fullB21,"b21-other-device"); await flush(full);
  expect(m.download.mock.calls[m.download.mock.calls.length-1][0].split("?")[0]).toBe(path);
  expect(full.result.current.state).toEqual({current:3,saved:[2,3],results:{1:false,2:true}});
  expect(m.upload).toHaveBeenCalledTimes(1);
});

it("retains local Б.2.1 reading marks through a base-only session when the network is unavailable",async()=>{
  m.download.mockResolvedValueOnce(blob(JSON.stringify(extraMarks)))
    .mockResolvedValue({data:null,error:{message:"Failed to fetch"}});
  const full=startB21(fullB21); await flush(full);
  expect(full.result.current.state).toEqual({current:3,saved:[3],results:{1:true}});
  full.unmount();
  vi.useFakeTimers();
  const drain=async (r:ReturnType<typeof startB21>)=>act(async()=>{
    const done=r.result.current.flush();
    await vi.advanceTimersByTimeAsync(2500);
    await done;
  });
  const base=startB21(baseB21); await drain(base);
  expect(base.result.current.status).toBe("offline");
  expect([1,2]).toContain(base.result.current.state.current);
  expect(base.result.current.state.saved).toEqual([]);
  editBase(base); await drain(base);
  expect(base.result.current.state.results).toEqual({1:false,2:true});
  base.unmount();
  const restored=startB21(fullB21); await drain(restored);
  expect(restored.result.current.status).toBe("offline");
  expect(restored.result.current.state).toEqual({current:3,saved:[2,3],results:{1:false,2:true}});
  expect(m.upload).not.toHaveBeenCalled();
});

it.each([
  ["out-of-range position",{current:[100,"1234567890abcdef",4]}],
  ["out-of-range bookmark",{saved:{4:[101,"1234567890abcdef",true]}}],
  ["score for reading slot",{results:{3:[102,"1234567890abcdef",false]}}],
] as const)("rejects a Б.2.1 %s even with a missing supplement",async(_label,change)=>{
  m.download.mockResolvedValue(blob(JSON.stringify({...extraMarks,...change})));
  const base=startB21(baseB21); await flush(base);
  expect(base.result.current.status).toBe("offline");
  expect(base.result.current.state).toEqual({current:1,saved:[],results:{}});
  editBase(base); await flush(base);
  expect(base.result.current.status).toBe("offline");
  expect(m.upload).not.toHaveBeenCalled();
});

// Simulate another browser writing after the read but before this upload.
// A third, empty local profile must see both changes without relying on either tab.
it("does not replace a concurrent writer or the legacy save", async () => {
  const legacy = JSON.stringify({...empty(), results:{2:[2,"aaaaaaaaaaaaaaaa",true]}});
  const other = "b".repeat(32)+".json";
  const files = new Map<string,string>();
  m.list.mockImplementation(async()=>({data:[...files.keys()].map(name=>({name})),error:null}));
  m.download.mockImplementation(async (p:string)=>p.includes("-devices/")
    ? blob(files.get(p.split("?")[0].split("/").pop()!)!) : blob(legacy));
  m.upload.mockImplementation(async (p:string,data:string)=>{
    // This write was not visible in our snapshot when flush started.
    if(!files.size) files.set(other,JSON.stringify({...empty(),results:{1:[20,"bbbbbbbbbbbbbbbb",false]}}));
    files.set(p.split("/").pop()!,data);
    return {error:null};
  });
  const a=start(); await flush(a);
  act(()=>a.result.current.setState(s=>({...s,saved:[2]}))); await flush(a);
  expect(a.result.current.status).toBe("synced");
  expect(m.upload.mock.calls[0][0]).toMatch(/-devices\/[0-9a-f]{32}\.json$/);
  expect(files.size).toBe(2);
  a.unmount();
  localStorage.clear();
  const b=start("clean"); await flush(b);
  expect(b.result.current.state).toEqual({current:1,saved:[2],results:{1:false,2:true}});
  expect(m.upload).toHaveBeenCalledTimes(1);
  act(()=>b.result.current.recordResult(1,true)); await flush(b);
  expect(m.upload.mock.calls[1][0]).toBe(m.upload.mock.calls[0][0]);
  expect(m.upload.mock.calls[1][2].upsert).toBe(true);
  expect(JSON.parse(files.get(other)!).results[1][2]).toBe(false);
});

it("a repeated local mistake supersedes an earlier correction on a different browser",async()=>{
  const saved=JSON.stringify({...empty(),results:{1:[10,"aaaaaaaaaaaaaaaa",false]}});
  m.download.mockResolvedValueOnce(blob(saved)).mockResolvedValue(blob(remoteMarks(20)));
  const r=start(); await flush(r);
  act(()=>r.result.current.recordResult(1,false)); await flush(r);
  expect(r.result.current.state.results[1]).toBe(false);
  const mark=JSON.parse(m.upload.mock.calls[0][1]).results[1];
  expect(mark[0]).toBeGreaterThan(20);
  expect(mark[2]).toBe(false);
  act(()=>r.result.current.recordResult(3,true)); await flush(r);
  expect(r.result.current.state.results[3]).toBeUndefined();
});

it("does not show a cross-tab edit as saved until the server confirms it",async()=>{
  const r=start(); await flush(r);
  vi.useFakeTimers();
  const data=JSON.stringify({_marks:{...empty(),saved:{3:[50,"bbbbbbbbbbbbbbbb",true]}}});
  localStorage.setItem("marks",data);
  m.upload.mockResolvedValue({error:{status:403}});
  const change=()=>window.dispatchEvent(new StorageEvent("storage",{key:"marks",newValue:data}));
  act(()=>{change();});
  expect(r.result.current.state.saved).toEqual([3]);
  expect(r.result.current.status).toBe("syncing");
  await act(async()=>{await vi.advanceTimersByTimeAsync(1300);});
  expect(r.result.current.status).toBe("offline");
  act(()=>{change();});
  await act(async()=>{await vi.advanceTimersByTimeAsync(2500);});
  expect(m.upload).toHaveBeenCalledTimes(1);
});

it.each([["network",new TypeError("Failed to fetch"),2],["forbidden",{status:403},1],
  ["rate limit",{status:429},1]] as const)("coalesces reconnect during a failed write (%s)",async(_,error,writes)=>{
  const r=start(); await flush(r);
  let fail:(value:{error:unknown})=>void;
  m.upload.mockReturnValueOnce(new Promise(resolve=>{fail=resolve;}));
  edit(r);
  let pending:Promise<void>;
  act(()=>{pending=r.result.current.flush();});
  await waitFor(()=>expect(m.upload).toHaveBeenCalledTimes(1));
  act(()=>{
    r.result.current.setState(prev=>({...prev,saved:[1,2]}));
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
  });
  await act(async()=>{fail({error});await pending;});
  expect(m.upload).toHaveBeenCalledTimes(writes);
  expect(r.result.current.status).toBe(writes===1?"offline":"synced");
  expect(r.result.current.state.saved).toEqual([1,2]);
  if(writes===2)expect(JSON.parse(m.upload.mock.calls[1][1]).saved[2][2]).toBe(true);
});

it.each([{data:null,error:{status:403}},{data:[{name:"../x.json"}],error:null},
  {data:[{name:"c".repeat(32)+".json"}],error:null}])("keeps local edits on missing or unreadable replica",async listing=>{
  m.list.mockResolvedValue(listing);
  const r=start();await flush(r); edit(r);await flush(r);
  expect(r.result.current.status).toBe("offline");
  expect(restoreDrill(book,"marks").saved).toEqual([1]);
  expect(m.upload).not.toHaveBeenCalled();
  expect(m.download.mock.calls.flat().some(path=>String(path).includes("../"))).toBe(false);
});

it.each([true,false])("does not reuse the unconfirmed slot after a late write, locks=%s",async locked=>{
  const original=Object.getOwnPropertyDescriptor(navigator,"locks");
  Object.defineProperty(navigator,"locks",{configurable:true,value:locked
    ? {request:async (_key:string, action:()=>Promise<void>)=>action()} : undefined});
  try {
    const cloud=new Map<string,string>();
    m.download.mockImplementation(async(url:string)=>{
      const p=url.split("?")[0];
      return cloud.has(p)?blob(cloud.get(p)!):missing;
    });
    m.list.mockImplementation(async(folder:string)=>({data:[...cloud.keys()].filter(p=>p.startsWith(folder+"/"))
      .map(p=>({name:p.slice(folder.length+1)})),error:null}));
    let finishLate:()=>void;
    m.upload.mockImplementation(async(p:string,data:string,opts:{upsert:boolean})=>{
      if(m.upload.mock.calls.length===3){
        finishLate=()=>{cloud.set(p,data);};
        return {error:new TypeError("Failed to fetch")};
      }
      if(!opts.upsert && cloud.has(p)) return {error:{status:409}};
      cloud.set(p,data);
      return {error:null};
    });
    const a=start(); await flush(a);
    act(()=>a.result.current.recordResult(1,true)); await flush(a);
    act(()=>a.result.current.setState(s=>({...s,saved:[1]}))); await flush(a);
    act(()=>a.result.current.recordResult(2,false)); await flush(a);
    expect(m.upload.mock.calls[2][2].upsert).toBe(true);
    expect(a.result.current.status).toBe("offline");
    act(()=>{
      a.result.current.recordResult(2,true);
      a.result.current.setState(s=>({...s,saved:[3],current:1}));
    });
    await flush(a);
    expect(a.result.current.status).toBe("synced");
    const confirmed=a.result.current.state;
    expect(confirmed).toEqual({current:1,saved:[3],results:{1:true,2:true}});
    a.unmount();
    finishLate!();
    localStorage.clear();
    const other=start("clean-profile"); await flush(other);
    expect(other.result.current.state).toEqual(confirmed);
    expect(other.result.current.status).toBe("synced");
    expect(m.upload).toHaveBeenCalledTimes(4);
    expect(m.upload.mock.calls[3][0]).not.toBe(m.upload.mock.calls[2][0]);
    expect(m.upload.mock.calls[3][2].upsert).toBe(false);
  } finally {
    if(original) Object.defineProperty(navigator,"locks",original);
    else Reflect.deleteProperty(navigator,"locks");
  }
});

it("retains only the explicit edits when a second clock is one minute ahead",async()=>{
  const slow=start(); await flush(slow);
  const ts=Date.now()+60000;
  const tag="1111111111111111";
  const other={v:1,current:[ts,tag,2],results:{1:[ts,tag,false],2:[ts,tag,true]},
    saved:{1:[ts,tag,false],3:[ts,tag,true]}};
  m.download.mockResolvedValue(blob(JSON.stringify(other)));
  act(()=>{
    slow.result.current.recordResult(1,true);
    slow.result.current.setState(s=>({...s,saved:[1]}));
  });
  await flush(slow);
  expect(slow.result.current.status).toBe("synced");
  const target={current:1,results:{1:true,2:true},saved:[1,3]};
  expect(slow.result.current.state).toEqual(target);
  expect(m.upload).toHaveBeenCalledTimes(1);
  const payload=m.upload.mock.calls[0][1];
  const saved=JSON.parse(payload);
  expect(saved.results[2]).toEqual(other.results[2]);
  expect(saved.saved[3]).toEqual(other.saved[3]);
  expect(saved.results[1][0]).toBeGreaterThan(ts);
  slow.unmount();
  m.download.mockResolvedValue(blob(payload));
  const clean=start("empty-browser");await flush(clean);
  expect(clean.result.current.state).toEqual(target);
  expect(m.upload).toHaveBeenCalledTimes(1);
});

it("does not promote stale local data on a passive read after a failed sync",async()=>{
  const r=start();await flush(r);
  m.download.mockResolvedValue({data:null,error:{status:403}});
  edit(r);await flush(r);
  expect(r.result.current.status).toBe("offline");
  m.download.mockResolvedValue(blob(remoteMarks(Date.now()+60000)));
  await flush(r);
  expect(r.result.current.state).toEqual({current:2,saved:[3],results:{1:true}});
  expect(m.upload).not.toHaveBeenCalled();
});

it("retains offline corrections and bookmark removals after the local clock moves back",async()=>{
  const now=Date.now();
  const future=now+25*60*60*1000;
  const tag="1234567890abcdef";
  const prior={v:1,current:[now,tag,2],results:{1:[now,tag,false]},saved:{2:[now,tag,true]}};
  const local={v:1,current:[future,tag,3],results:{1:[future,tag,true]},saved:{2:[future,tag,false]}};
  const state={current:3,results:{1:true},saved:[]};
  localStorage.setItem("marks",JSON.stringify({...state,_marks:local}));
  m.download.mockResolvedValue(blob(JSON.stringify(prior)));
  const r=start(); await flush(r);
  expect(r.result.current.state).toEqual(state);
  expect(r.result.current.clockError).toBe(true);
  expect(r.result.current.readBack).not.toBe(true);
  expect(m.upload).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem("marks")!)._marks).toEqual(local);
  vi.spyOn(Date,"now").mockReturnValue(future+100);
  await flush(r);
  expect(r.result.current.status).toBe("synced");
  expect(JSON.parse(m.upload.mock.calls[0][1])).toEqual(local);
});

