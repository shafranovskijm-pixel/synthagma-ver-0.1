import {cleanup,renderHook,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {releaseIndex} from "@/lib/practiceReleaseIndex";
import {useStudentPracticeLinks} from "../useStudentPracticeLinks";

const api=vi.hoisted(()=>({from:vi.fn(),select:vi.fn(),request:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:api.from}}));

const edition=releaseIndex.find(r=>r.code==="Б.9.3")!;
const candidate={
  id:edition.course, title:"Требования промышленной безопасности к подъёмным сооружениям", source_course_id:null,
  learningEnrollmentId:"enrollment", learningProgressEpoch:"4",status:"in_progress" as const,skip_video_identification:true,
};
const doc={course_id:candidate.id,id:edition.document,name:edition.label,type:"practice_workbook_v1",file_url:null,
  visible_to_students:true,library_category:null,library_document_id:null};
const course={id:candidate.id,title:candidate.title,organization_id:"org",source_course_id:null,is_published:true,
  skip_video_identification:true,practice:[doc]};
const assigned={user_id:"actor",course_id:course.id,id:candidate.learningEnrollmentId,status:"active",expires_at:null,
  learning_progress_epoch:4,courses:course};

beforeEach(()=>{
  vi.resetAllMocks();
  vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-14T04:00:00Z"));
  const query={select:api.select,eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),abortSignal:api.request};
  api.select.mockReturnValue(query);
  api.from.mockReturnValue(query);
  api.request.mockResolvedValue({data:[assigned]});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

it("shows only assignments with their own local documents and does not read question bodies",async()=>{
  const clone={...candidate,id:"copy",source_course_id:course.id,title:candidate.title+" (копия)",learningEnrollmentId:"another"};
  const row={...assigned,id:clone.learningEnrollmentId,course_id:clone.id,courses:{...course,...clone,practice:[{...doc,id:"local",course_id:clone.id}]}};
  api.request.mockResolvedValue({data:[assigned,row]});
  const h=renderHook(()=>useStudentPracticeLinks("actor","org",[candidate,clone]));
  await waitFor(()=>expect(h.result.current?.size).toBe(2));
  expect(h.result.current?.get("copy")).toEqual([{code:"Б.9.3",kind:"official"}]);
  expect(h.result.current?.get(course.id)).toEqual([{code:"Б.9.3",kind:"official"}]);
  expect(api.from).toHaveBeenCalledWith("enrollments");
  expect(api.select.mock.calls[0][0]).not.toContain("description");
  h.rerender();
  expect(api.request).toHaveBeenCalledTimes(1);
});
it.each([
  {...assigned,user_id:"other"},{...assigned,id:"another"},{...assigned,learning_progress_epoch:5},
  {...assigned,status:"cancelled"},{...assigned,expires_at:"2026-01-01"},
  {...assigned,courses:{...course,is_published:false}},{...assigned,courses:{...course,organization_id:"other"}},
  {...assigned,courses:{...course,practice:[{...doc,visible_to_students:false}]}},
  {...assigned,courses:{...course,practice:[{...doc,course_id:"other"}]}},
  {...assigned,courses:{...course,practice:[{...doc,library_category:"other"}]}},
  {...assigned,courses:{...course,practice:[{...doc,file_url:"file.pdf"}]}},
  {...assigned,courses:{...course,title:"Изменена программа"}},
])("omits mismatched or unavailable materials %#",async row=>{
  api.request.mockResolvedValue({data:[row]});
  const h=renderHook(()=>useStudentPracticeLinks("actor","org",[candidate]));
  await waitFor(()=>expect(h.result.current?.size).toBe(0));
});
it("cancels the previous identity, clearing links immediately",async()=>{
  const h=renderHook((id:string|undefined)=>useStudentPracticeLinks(id,"org",[candidate]),{initialProps:"actor"});
  await waitFor(()=>expect(h.result.current?.size).toBe(1));
  h.rerender(undefined);
  expect(h.result.current).toBeUndefined();
  expect(api.request.mock.calls[0][0].aborted).toBe(true);
});
it("does not request headers for locked courses",()=>{
  renderHook(()=>useStudentPracticeLinks("actor","org",[{...candidate,status:"locked"}]));
  expect(api.from).not.toHaveBeenCalled();
});
