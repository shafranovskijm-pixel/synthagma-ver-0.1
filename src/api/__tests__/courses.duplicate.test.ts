import { beforeEach, describe, expect, it, vi } from 'vitest';
import { releaseIndex } from '@/lib/practiceReleaseIndex';
import { duplicateCourse } from '../courses';

type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({
  lesson: {} as Record<string, unknown>,
  original: {} as Record<string, unknown>,
  materials: [] as Record<string, unknown>[],
  inserted: {} as Record<string, unknown>,
  verify: vi.fn(),
  reads: [] as Array<{columns:string[]; filters:Row; ids:unknown[]}>,
  returned: [] as string[],
  reply: (rows:Row[], _stage:"headers" | "bodies" | "insert") => rows,
  failBatch: false,
  fault: '',
  material: false,
  writes: [] as Array<{ table: string; payload: Record<string, unknown> }>,
}));
vi.mock('@/lib/practiceWorkbook', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/practiceWorkbook')>(), readWorkbook: state.verify,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      let inserted = false;
      let columns: string[] = [];
      const filters: Row = {};
      const result = () => {
        if (table === 'courses') return { data: inserted
          ? { id: 'course-copy', ...state.inserted }
          : state.original, error: null };
        if (table === 'course_documents') {
          if (inserted && state.failBatch) return {data:null,error:{}};
          const rows: Row[] = inserted
            ? (state.writes[state.writes.length-1].payload as unknown as Row[]).map((row,i) => ({
              id:'draft-'+i, file_url:null, library_document_id:null, library_category:null, module_id:null, ...row,
            }))
            : state.materials.filter(row => Object.entries(filters).every(([k,v]) =>
                Array.isArray(v) ? v.includes(row[k]) : row[k] === v));
          if (!inserted) state.reads.push({columns,filters,ids:rows.map(d=>d.id)});
          else state.returned=columns;
          const values=rows.map(row=>Object.fromEntries(columns.map(k=>[k,row[k]])));
          return {count:rows.length,data:state.reply(values,inserted ? "insert" : columns.includes("description") ? "bodies" : "headers"),error:null};
        }
        const stage = table + (inserted ? '.insert' : '.read');
        if (state.fault === stage) return { data: null, error: { message: 'denied' } };
        if (state.fault === stage + '.throw') throw Error("offline");
        if (state.fault === stage + '.empty') return { data: null, error: null };
        if (state.fault === stage + '.short') return { data: inserted ? null : [], error: null, count: inserted ? 0 : 2 };
        if (table === 'lessons' && inserted && state.fault === 'same') return {data: {id: state.lesson.id}, error: null};
        if (table === 'lessons') return { data: inserted ? { id: 'lesson-copy' } : [state.lesson], error: null };
        if (state.material && ['lesson_attachments','test_questions'].includes(table)) {
          return { data: inserted ? null : [{id: 'source-item', lesson_id: 'lesson-original', name:'Пример', question:'Вопрос'}], count: 1, error: null };
        }
        return { data: [], error: null };
      };
      const builder = {
        select: (fields = "*") => { columns=fields.split(","); return builder; },
        eq: (key:string, value:unknown) => { filters[key]=value; return builder; },
        is: (key:string, value:unknown) => { filters[key]=value; return builder; },
        in: (key:string, value:unknown[]) => { filters[key]=value; return builder; },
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
  state.fault = ''; state.material = false;
  state.writes.length = 0;
  state.original = { id: 'course-original', organization_id: 'source-org', title: 'Охрана труда' };
  state.inserted = {}; state.materials = []; state.failBatch = false; state.verify.mockReset();
  state.reads.length=0;state.returned=[];state.reply=rows=>rows;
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

  it.each([
    "lessons.read", "lessons.insert", "lessons.insert.empty", "same", "lessons.read.short",
    "test_questions.read", "test_questions.insert", "test_questions.read.short", "test_questions.insert.short",
    "lesson_attachments.read", "lesson_attachments.insert", "lesson_attachments.read.empty",
    "lesson_attachments.insert.short", "lesson_attachments.insert.throw",
  ])("keeps an incomplete draft without reporting success or attaching practice (%s)", async fault => {
    state.material = true;
    state.fault = fault;
    const warning = vi.fn();
    await expect(duplicateCourse(source, undefined, warning)).rejects.toMatchObject({
      draftCreated: true, message: expect.stringMatching(/Черновик создан.+перенос/),
    });
    expect(warning).not.toHaveBeenCalled();
    expect(state.writes[0].payload.is_published).toBe(false);
    expect(state.writes.some(w => w.table === 'course_documents')).toBe(false);
    expect(new Set(state.writes.map(w => w.table)).size).toBe(state.writes.length);
  });
  it("copies the questions and attachments only to the new lesson before practice", async () => {
    state.material = true;
    expect(await duplicateCourse(source)).toMatchObject({ id: "course-copy", is_published: false });
    expect(state.writes.map(w => w.table)).toEqual(['courses','lessons','test_questions','lesson_attachments','course_documents']);
    for (const w of state.writes.slice(2,4)) {
      expect(w.payload).toEqual([expect.objectContaining({lesson_id: 'lesson-copy'})]);
      expect(w.payload).not.toEqual([expect.objectContaining({id: 'source-item'})]);
    }
  });
  it("checks both payloads before copying to the new draft in one batch without identities or results",async()=>{
    const copy=await duplicateCourse(source);
    expect(copy).toMatchObject({source_course_id:source,organization_id:tech,is_published:false});
    expect(state.verify).toHaveBeenCalledWith('example-pack',expect.objectContaining({code:'Б.2.1'}),'example-supplement');
    expect(state.reads).toHaveLength(2);
    expect(state.reads[0].columns).not.toContain('description');
    expect(state.reads[1].ids).toEqual(state.materials.slice(0,2).map(d=>d.id));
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
  function oilEditions(local=false) {
    const id=local?"local":source;
    const rows=releaseIndex.filter(r=>r.course===source);
    const latest=rows.find(r=>!rows.some(o=>"supersedes" in o && o.supersedes===r.sha256))!;
    state.original={...state.original,id,source_course_id:local?source:null};
    const base=state.materials[0];
    state.materials=rows.map(r=>({...base,course_id:id,id:local?"local-"+r.document:r.document,name:r.label,description:r.sha256}));
    state.materials.push({...state.materials[0],id:'foreign',course_id:"other",name:latest.label});
    return {id,latest};
  }
  it.each([false,true])("fetches only the selected oil edition, local copy = %s",async local=>{
    const {id,latest}=oilEditions(local);
    await duplicateCourse(id);
    expect(state.reads).toHaveLength(local ? 3 : 2);
    expect(state.reads.filter(call=>call.columns.includes("description"))).toHaveLength(1);
    for(const call of state.reads) {
      expect(call.filters).toMatchObject({
        course_id:id,type:"practice_workbook_v1",visible_to_students:true,
        file_url:null,library_document_id:null,library_category:null,
      });
      if (!local || call.columns.includes("description")) {
        expect(call.filters).toMatchObject({allow_download:false,module_id:null});
      } else {
        expect(call.filters).not.toHaveProperty("allow_download");
        expect(call.filters).not.toHaveProperty("module_id");
      }
    }
    expect(state.reads[1].ids).toEqual([local?"local-"+latest.document:latest.document]);
    expect(state.verify).toHaveBeenCalledExactlyOnceWith(latest.sha256,expect.objectContaining({course:id}),undefined);
    expect(state.writes.find(w=>w.table==="course_documents")?.payload).toHaveLength(1);
    expect(state.returned).toContain("description");
  });
  it("refuses a substituted direct label before loading the body",async()=>{
    state.materials[0].name="Unrelated";
    await expect(duplicateCourse(source)).rejects.toMatchObject({draftCreated:false});
    expect(state.reads).toHaveLength(1);
    expect(state.reads[0].columns).not.toContain("description");
    expect(state.writes).toHaveLength(0);
  });
  it("refuses an incomplete view of local headers without retrieving any workbook",async()=>{
    const {id}=oilEditions(true);
    state.reply=(rows,stage)=>stage==="headers"?rows.slice(1):rows;
    await expect(duplicateCourse(id)).rejects.toMatchObject({draftCreated:false});
    expect(state.reads).toHaveLength(1);
    expect(state.reads[0].columns).not.toContain("description");
    expect(state.writes).toHaveLength(0);
  });
  it("does not request the body again when a copy contains only the latest version",async()=>{
    const {id,latest}=oilEditions(true);
    state.materials=state.materials.filter(d=>d.name===latest.label);
    await duplicateCourse(id);
    expect(state.verify).toHaveBeenCalledTimes(1);
    expect(state.returned).not.toContain("description");
  });
  it("never confirms a changed body in the returned full batch",async()=>{
    oilEditions();
    state.reply=(rows,stage)=>{
      if(stage==="insert") rows[0].description="changed";
      return rows;
    };
    await expect(duplicateCourse(source)).rejects.toMatchObject({draftCreated:true});
    expect(state.returned).toContain("description");
    expect(state.writes.filter(w=>w.table==="course_documents")).toHaveLength(1);
  });
  it("uses one scoped read for a course without earlier editions",async()=>{
    const r=releaseIndex.find(r=>r.code==="Б.1.1")!;
    state.original={...state.original,id:r.course,title:"Требования промышленной безопасности в химической, нефтехимической и нефтеперерабатывающей промышленности"};
    state.materials=[{...state.materials[0],course_id:r.course,id:r.document,name:r.label},
      {...state.materials[1],course_id:r.course}];
    await duplicateCourse(r.course);
    expect(state.reads).toHaveLength(1);
    expect(state.reads[0].ids).toEqual([r.document]);
    expect(state.verify).toHaveBeenCalledTimes(1);
    expect(state.returned).not.toContain("description");
  });
  it("does not load a body when no local assignment qualifies",async()=>{
    state.materials[0].allow_download=true;
    await duplicateCourse(source);
    expect(state.reads).toHaveLength(1);
    expect(state.reads[0].columns).not.toContain("description");
    expect(state.writes.some(w=>w.table==="course_documents")).toBe(false);
  });
  it("fails closed when a local name becomes ambiguous before the body read",async()=>{
    state.original={...state.original,id:"local",source_course_id:source};
    state.materials=state.materials.map(d=>({...d,course_id:"local"}));
    state.reply=(rows,stage)=>{
      if(stage==="headers")state.materials.push({...state.materials[0],id:"duplicate"});
      return rows;
    };
    await expect(duplicateCourse("local")).rejects.toMatchObject({draftCreated:false});
    expect(state.reads[1].ids).toContain("duplicate");
    expect(state.writes).toHaveLength(0);
  });
  const changes: Row[]=[{course_id:"other"},{name:"changed"},{type:"pdf"},{visible_to_students:false},
    {allow_download:true},{library_document_id:"id"},{file_url:"external"},{module_id:"module"},
    {library_category:"library"},{sort_order:99},{id:""}];
  it.each([...changes,{updated_at:"changed"}])("stops before writing on changed metadata %j",async patch=>{
    state.reply=(rows,stage)=>{
      if(stage==="bodies")Object.assign(rows[1],patch);
      return rows;
    };
    await expect(duplicateCourse(source)).rejects.toMatchObject({draftCreated:false});
    expect(state.writes).toHaveLength(0);
  });
  it.each([...changes,{id:"draft-0"}])("rejects inconsistent insertion proof %j without a retry",async patch=>{
    const warn=vi.fn();
    state.reply=(rows,stage)=>{
      if(stage==="insert")Object.assign(rows[1],patch);
      return rows;
    };
    await expect(duplicateCourse(source,undefined,warn)).rejects.toMatchObject({draftCreated:true});
    expect(state.writes.filter(w=>w.table==="course_documents")).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });
  it("keeps the draft and never repeats an insert on a lost response",async()=>{
    state.reply=(rows,stage)=>{
      if(stage==="insert")throw new Error("response lost");
      return rows;
    };
    await expect(duplicateCourse(source)).rejects.toMatchObject({draftCreated:true});
    expect(state.writes.filter(w=>w.table==="course_documents")).toHaveLength(1);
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
  it.each([{module_id:"other-module"},{allow_download:true},{allow_download:null}])(
    "does not reactivate an ambiguous area from a second copy with a conflicting header %j", async conflict=>{
      const original="3ef04715-2be1-4981-a5c1-c84e6b57087c";
      state.original={...state.original,id:"local",source_course_id:original,
        title:"Требования промышленной безопасности к подъёмным сооружениям (копия)"};
      const base=state.materials[0];
      const areas=releaseIndex.filter(r=>r.course===original);
      const blocked=areas.find(r=>r.code==="Б.9.3")!;
      state.materials=areas.map(r=>({...base,course_id:"local",name:r.label,id:"copy-"+r.document}));
      state.materials.push({...base,course_id:"local",id:"shadow",name:blocked.label,...conflict});
      const warning=vi.fn();
      const clock=vi.spyOn(Date,"now").mockReturnValue(Date.parse("2026-12-14"));
      try {
        const copy=await duplicateCourse("local",undefined,warning);
        expect(copy).toMatchObject({is_published:false,source_course_id:original});
        expect(warning).toHaveBeenCalledExactlyOnceWith("Не перенесены тренажёры Б.9.3.");
        const written=state.writes.find(w=>w.table==="course_documents")!.payload as unknown as Row[];
        expect(written.map(d=>d.name).sort()).toEqual(areas.filter(r=>r!==blocked).map(r=>r.label).sort());
        const bodies=state.reads.filter(q=>q.columns.includes("description"));
        expect(bodies).toHaveLength(1);
        expect(bodies[0].ids).not.toContain("shadow");
        expect(bodies[0].ids).not.toContain("copy-"+blocked.document);
      } finally { clock.mockRestore(); }
    });
  it.each([{library_category:"library"},{library_document_id:"ref"},{visible_to_students:false},
    {course_id:"other"},{file_url:"external"},{type:"pdf"}])(
    "keeps assignments when a similar row is outside the learner view %j",async patch=>{
      const {id,latest}=oilEditions(true);
      const current=state.materials.find(d=>d.course_id===id && d.name===latest.label)!;
      state.materials.push({...current,id:"shadow",...patch});
      const copy=await duplicateCourse(id);
      expect(copy).toMatchObject({is_published:false, source_course_id:source});
      expect(state.verify).toHaveBeenCalledExactlyOnceWith(latest.sha256,expect.objectContaining({course:id}),undefined);
      expect(state.reads.flatMap(q=>q.ids)).not.toContain("shadow");
    });
  it("rejects a new module conflict during the body read before writing a draft",async()=>{
    const {id,latest}=oilEditions(true);
    const current=state.materials.find(d=>d.course_id===id && d.name===latest.label)!;
    state.reply=(rows,stage)=>{
      if(stage==="bodies") state.materials.push({...current,id:"shadow",module_id:"other-module"});
      return rows;
    };
    await expect(duplicateCourse(id)).rejects.toMatchObject({draftCreated:false});
    expect(state.writes).toHaveLength(0);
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
