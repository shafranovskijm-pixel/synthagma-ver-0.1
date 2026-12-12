import { beforeEach, describe, expect, it, vi } from 'vitest';
import { releaseIndex } from '@/lib/practiceReleaseIndex';
import { duplicateCourse } from '../courses';

const state = vi.hoisted(() => ({
  lesson: {} as Record<string, unknown>,
  original: {} as Record<string, unknown>,
  materials: [] as Record<string, unknown>[],
  inserted: {} as Record<string, unknown>,
  verify: vi.fn(),
  failBatch: false,
  writes: [] as Array<{ table: string; payload: Record<string, unknown> }>,
}));
vi.mock('@/lib/practiceWorkbook', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/practiceWorkbook')>(), readWorkbook: state.verify,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      let inserted = false;
      const result = () => {
        if (table === 'courses') return { data: inserted
          ? { id: 'course-copy', ...state.inserted }
          : state.original, error: null };
        if (table === 'course_documents') {
          return inserted ? {data: state.failBatch ? null : state.writes[state.writes.length-1]?.payload, error:state.failBatch ? {} : null}
                          : {data:state.materials,error:null};
        }
        if (table === 'lessons') return { data: inserted ? { id: 'lesson-copy' } : [state.lesson], error: null };
        return { data: [], error: null };
      };
      const builder = {
        select: () => builder,
        eq: () => builder,
        order: () => Promise.resolve(result()),
        insert: (payload: Record<string, unknown>) => {
          inserted = true;
          if (table === 'courses') state.inserted = payload;
          state.writes.push({ table, payload });
          return builder;
        },
        single: () => Promise.resolve(result()),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject),
      };
      return builder;
    },
  },
}));

beforeEach(() => {
  state.writes.length = 0;
  state.original = { id: 'course-original', organization_id: 'source-org', title: 'Охрана труда' };
  state.inserted = {}; state.materials = []; state.failBatch = false; state.verify.mockReset();
  state.lesson = {
    id: 'lesson-original', title: 'Итоговый тест', type: 'test', content: null, order_index: 0,
    test_questions_count: 12, test_questions_to_show: 8, test_passing_score: 75,
    test_max_attempts: 10, test_max_attempts_per_day: 3, test_show_answers: false, is_locked: false,
  };
});

describe('duplicateCourse test policy preservation', () => {
  it.each([
    { target: undefined, daily: 3, overall: 10, showAnswers: false },
    { target: 'destination-org', daily: 5, overall: 20, showAnswers: true },
    { target: 'destination-org', daily: null, overall: null, showAnswers: false },
  ])('preserves test policy when copying or transferring ($daily daily)', async ({ target, daily, overall, showAnswers }) => {
    Object.assign(state.lesson, {
      test_max_attempts_per_day: daily, test_max_attempts: overall, test_show_answers: showAnswers,
    });
    expect(await duplicateCourse('course-original', target)).toMatchObject({ id: 'course-copy' });
    const copiedLesson = state.writes.find(write => write.table === 'lessons')?.payload;
    expect(copiedLesson).toMatchObject({
      course_id: 'course-copy', test_passing_score: 75,
      test_questions_count: 12, test_questions_to_show: 8,
      test_max_attempts: overall, test_max_attempts_per_day: daily, test_show_answers: showAnswers,
    });
    expect(state.writes.find(write => write.table === 'courses')?.payload).toMatchObject({
      organization_id: target ?? 'source-org', is_published: false,
    });
  });
});

const tech = 'cdd87239-1b04-47c9-8cd6-7ad57af4c54b';
const source = '288b7e15-c73f-4ec4-9575-7597ba41963d';
const title = 'Требования промышленной безопасности в нефтяной и газовой промышленности';
function readySource() {
  state.original = {id:source, title, organization_id:tech, source_course_id:null, source_order_id:null};
  const doc = {course_id:source, type:'practice_workbook_v1', file_url:null, module_id:null,
    library_document_id:null, library_category:null, allow_download:false, visible_to_students:true, sort_order:1};
  state.materials = [
    {...doc, id:'e39d8d36-9025-504e-814a-9e875929515e', name:'Б.2.1 · Нефтяная и газовая промышленность · Самоподготовка', description:'example-pack'},
    {...doc, id:'08c1237a-9b54-4a5b-8ecb-11e135594172', name:'Б.2.1 · Дополнение к перечню для чтения', description:'example-supplement'},
    {...doc, id:'other', name:'Not a release', description:'unrelated'},
  ];
}
describe("practice inside local drafts",()=>{
  beforeEach(readySource);
  it("checks both payloads before copying to the new draft in one batch without identities or results",async()=>{
    const copy=await duplicateCourse(source);
    expect(copy).toMatchObject({source_course_id:source,organization_id:tech,is_published:false});
    expect(state.verify).toHaveBeenCalledWith('example-pack',expect.objectContaining({code:'Б.2.1'}),'example-supplement');
    const writes=state.writes.filter(w=>w.table==="course_documents");
    expect(writes).toHaveLength(1);
    expect(writes[0].payload).toEqual(state.materials.slice(0,2).map(d=>({
      course_id:'course-copy',name:d.name,description:d.description,sort_order:1,
      type:'practice_workbook_v1',allow_download:false,visible_to_students:true
    })));
    expect(state.writes[0].payload).not.toHaveProperty('source_order_id');
    expect(state.writes.some(w=>['enrollments','test_attempts','lesson_progress'].includes(w.table))).toBe(false);
    const {classifiedCourseTitle,matchesClassifiedCourse}=await import('@/lib/courseClassification');
    expect(classifiedCourseTitle(copy!.title,copy!.id,source)).toBe('Б.2 · '+title+' (копия)');
    expect(matchesClassifiedCourse(copy!.title,'Б.2.1',copy!.id,source)).toBe(true);
    expect(matchesClassifiedCourse(copy!.title,'Б.2.1',copy!.id)).toBe(false);
    expect(matchesClassifiedCourse(title+' (новая программа) (копия)','Б.2.1',copy!.id,source)).toBe(false);
  });
  it.each(['unrelated','transfer','paid','revised','hidden','file','module','external','missing'])('never inherits practice for %s',async scenario=>{
    if(scenario==='unrelated')state.original.organization_id='other-org';
    if(scenario==='paid')state.original.source_order_id='order-id';
    if(scenario==='revised')state.original.title=title+' новая программа';
    if(scenario==='hidden')state.materials[0].visible_to_students=false;
    if(scenario==='file')state.materials[0].file_url='external.pdf';
    if(scenario==='module')state.materials[0].module_id='module';
    if(scenario==='external')state.materials[0].course_id='wrong';
    if(scenario==='missing')state.materials=[];
    expect(await duplicateCourse(source,scenario==='transfer'?'outside':undefined)).not.toBeNull();
    expect(state.writes[0].payload).not.toHaveProperty("source_course_id");
    expect(state.writes.some(w=>w.table==="course_documents")).toBe(false);
    expect(state.verify).not.toHaveBeenCalled();
  });
  it("warns about a missing release while preserving the ordinary unlinked draft", async()=>{
    const warning=vi.fn();
    state.materials=[];
    const copy=await duplicateCourse(source,undefined,warning);
    expect(copy).toMatchObject({is_published:false});
    expect(copy).not.toHaveProperty("source_course_id");
    expect(warning).toHaveBeenCalledWith("Не перенесены тренажёры Б.2.1.");
    expect(state.writes.some(w=>w.table==="course_documents")).toBe(false);
  });
  it("reports an archive once and only after a confirmed batch", async()=>{
    const warning=vi.fn();
    await duplicateCourse(source,undefined,warning);
    expect(warning).toHaveBeenCalledExactlyOnceWith("Только архив — Б.2.1.");
    warning.mockClear();
    state.failBatch=true;
    await expect(duplicateCourse(source,undefined,warning)).rejects.toMatchObject({draftCreated:true});
    expect(warning).not.toHaveBeenCalled();
  });
  it.each(["absent","ambiguous","current","expired"])("reports coverage for %s lifting material in a local copy", async scenario=>{
    const original="3ef04715-2be1-4981-a5c1-c84e6b57087c";
    const base=state.materials[0];
    state.original={...state.original,id:"local",source_course_id:original,title:"Требования промышленной безопасности к подъёмным сооружениям (копия)"};
    const all=releaseIndex.filter(r=>r.course===original);
    const versions=all.filter(r=>!all.some(other=>"supersedes" in other && other.supersedes===r.sha256));
    state.materials=versions.flatMap(r=>{
      const doc={...base,course_id:"local",name:r.label,id:"copy-"+r.document};
      if(r.code==="Б.9.3" && scenario==="absent") return [];
      if(r.code==="Б.9.3" && scenario==="ambiguous") return [doc,{...doc,id:"another-copy"}];
      return [doc];
    });
    const cutoff=Math.max(...versions.map(r=>Date.parse(r.expires)));
    const warning=vi.fn();
    const clock=vi.spyOn(Date,"now").mockReturnValue(scenario==="expired"?cutoff:Date.parse("2026-12-13"));
    try {
      const copy=await duplicateCourse("local",undefined,warning);
      expect(copy).toMatchObject({is_published:false,source_course_id:original});
      if(scenario==="current") expect(warning).not.toHaveBeenCalled();
      else if(scenario==="expired") {
        expect(warning).toHaveBeenCalledTimes(1);
        for(const r of versions) expect(warning.mock.calls[0][0]).toContain(r.code);
        expect(warning.mock.calls[0][0]).toContain("На пересмотре");
      } else {
        expect(warning).toHaveBeenCalledExactlyOnceWith("Не перенесены тренажёры Б.9.3.");
        expect(state.writes.find(w=>w.table==="course_documents")?.payload).toHaveLength(versions.length-1);
      }
    } finally { clock.mockRestore(); }
  });
  it("stops before creating a draft on verification error",async()=>{
    state.verify.mockRejectedValueOnce(new Error("wrong hash"));
    await expect(duplicateCourse(source)).rejects.toMatchObject({draftCreated:false});
    expect(state.writes).toHaveLength(0);
  });
  it("never silently confirms or repeats a failed insertion", async()=>{
    state.failBatch=true;
    await expect(duplicateCourse(source)).rejects.toMatchObject({draftCreated:true});
    expect(state.writes.filter(w=>w.table==="course_documents")).toHaveLength(1);
    expect(state.writes[0].payload.is_published).toBe(false);
  });
});
