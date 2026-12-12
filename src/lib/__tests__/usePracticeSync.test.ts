import {act, cleanup, renderHook, waitFor} from "@testing-library/react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {restoreDrill, type Workbook} from "../practiceWorkbook";
import {usePracticeSync, type PracticeSyncScope} from "../usePracticeSync";

const m = vi.hoisted(() => ({
  session: vi.fn(), user: vi.fn(), enrollment: vi.fn(), from: vi.fn(),
  bucket: vi.fn(), download: vi.fn(), upload: vi.fn(),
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
  m.bucket.mockReturnValue({download:m.download,upload:m.upload});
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
  expect(m.upload.mock.calls[0][2].upsert).toBe(true);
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
  expect(m.upload.mock.calls[1][2].upsert).toBe(true);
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

