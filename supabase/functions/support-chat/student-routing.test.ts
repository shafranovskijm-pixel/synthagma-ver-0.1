// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { platformStudentContext, routeStudentMessage } from "./student-routing";

const id = (n: number) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const user = id(1), course = id(2), org = id(3), lesson = id(4), requestId = id(5);
const body = { requestId, courseId: course, lessonId: lesson, message: "Вопрос о презентации" };
const orgChat = "-77711111", platform = "-99999999";

function fixture(enabled = true) {
  const rows: Record<string,any[]> = {
    profiles: [{user_id:user,organization_id:org,blocked_at:null,archived_at:null}],
    organizations: [{id:org,name:"Центр <А>",telegram_notify_enabled:enabled,telegram_notify_chat_id:orgChat}],
    enrollments: [{user_id:user,course_id:course,status:"active",courses:{id:course,organization_id:org,is_published:true,title:"Огонь & вода"}}],
    lessons: [{course_id:course,id:lesson,title:"Проверка"}], org_student_messages: [],
  };
  const reads = (table: string) => {
    let results = rows[table];
    const field = (row:any, key:string) => key.split(".").reduce((r,k) => r[k], row);
    const q:any = {
      eq(k:string,v:unknown) { results=results.filter(row=>field(row,k)===v);return q; },
      is(k:string,v:unknown){return q.eq(k,v);},
      in(k:string,vs:string[]){results=results.filter(row=>vs.includes(row[k]));return q;},
      or(expr:string){expect(expr).toContain("expires_at.gt.");results=results.filter(row=>row.status==="completed"||!row.expires_at||Date.parse(row.expires_at)>Date.now());return q;},
      match(fields:Record<string,unknown>){ for(const [k,v] of Object.entries(fields))q.eq(k,v);return q;},
      select:()=>q,
      maybeSingle:async()=>({data:results[0]??null,error:null}),
      limit:async(n:number)=>({data:results.slice(0,n),error:null}),
    };
    return q;
  };
  const admin:any = {from:reads, rpc:vi.fn(async()=>({data:true,error:null})), functions:{invoke:vi.fn(async()=>({data:{success:true}}))}};
  const signed:any = {from:(t:string)=>{
    expect(t).toBe("org_student_messages");
    return {...reads(t),insert:(row:any)=>({select:()=>({single:async()=>{
      if(rows[t].some(item=>item.id===row.id))return {error:{code:"23505"}};
      rows[t].push(row);return {data:row,error:null};
    }})})};
  }};
  const send = vi.fn(async()=>"sent" as const);
  const ask = (extra:Record<string,unknown>={},actor:string|null=user) => routeStudentMessage(admin,signed,actor,{...body,...extra},false,send);
  return {rows,admin,signed,send,ask};
}
beforeEach(()=>vi.stubGlobal("Deno",{env:{get:()=>platform}}));
afterEach(()=>vi.unstubAllGlobals());

describe("school message delivery",()=>{
  it("uses the verified student chat only, links the organization and gives staff escaped context",async()=>{
    const f=fixture();
    const r=await f.ask({organizationId:id(99),studentUserId:id(9),chat_id:"000000"});
    expect(r.message).toMatchObject({id:requestId,student_user_id:user,organization_id:org,sender_user_id:user,content:"Курс: Огонь & вода\nУрок: Проверка\nВопрос о презентации"});
    const notices=f.send.mock.calls.map((args:any)=>args[1]);
    expect(notices.map(n=>n.targetChatId)).toEqual([orgChat,platform]);
    expect(notices[0].message).toContain("/organization?tab=chats");
    expect(notices[1].message).toContain("Центр &lt;А&gt;");
    expect(notices[1].message).toContain("Огонь &amp; вода");
    expect(notices[1].message).toContain("Проверка");
    expect(notices[0].message).not.toContain("Огонь");
    for(const n of notices){expect(n.message).not.toContain(user);expect(n.message).not.toContain(body.message);}
  });
  it.each(["profile","role","blocked","archived","foreign","cancelled","expired","hidden","wrongLesson","wrongActor","guest","empty","large"])("refuses %s before sending",async reason=>{
    const f=fixture(), p=f.rows.profiles[0], e=f.rows.enrollments[0];
    if(reason==="profile")f.rows.profiles=[];
    if(reason==="role")f.admin.rpc.mockResolvedValue({data:false});
    if(reason==="blocked")p.blocked_at="2026";
    if(reason==="archived")p.archived_at="2026";
    if(reason==="foreign")e.courses.organization_id=id(99);
    if(reason==="cancelled")e.status="cancelled";
    if(reason==="expired")e.expires_at="2020-01-01";
    if(reason==="hidden")e.courses.is_published=false;
    if(reason==="wrongLesson")f.rows.lessons[0].course_id=id(99);
    await expect(f.ask({message:reason==="empty"?" ":reason==="large"?"x".repeat(3001):body.message}, reason==="guest"?null:reason==="wrongActor"?id(9):user)).rejects.toHaveProperty("status");
    expect(f.send).not.toHaveBeenCalled();expect(f.rows.org_student_messages).toHaveLength(0);
  });
  it("keeps one copy and claims each channel once per message on a retry",async()=>{
    const f=fixture(); const claims=new Set<string>();
    f.admin.rpc.mockImplementation(async(name:string,args:any)=>{
      if(name==="is_student_profile")return {data:true};
      expect(name).toBe("claim_telegram_domain_delivery");
      if(claims.has(args._dedup_key))return {data:"duplicate"};
      claims.add(args._dedup_key); return {data:"claimed"};
    });
    for(let i=0;i<2;i++)await routeStudentMessage(f.admin,f.signed,user,body,false);
    expect(claims.size).toBe(2);expect(f.admin.functions.invoke).toHaveBeenCalledTimes(2);
    expect(f.rows.org_student_messages).toHaveLength(1);
    await expect(f.ask({message:"другой запрос"})).rejects.toHaveProperty("status",409);
  });
  it("retains the saved question if Telegram is disabled or temporarily down",async()=>{
    const f=fixture(false);f.send.mockRejectedValueOnce(new Error("offline"));
    expect((await f.ask()).message.id).toBe(requestId);
    expect(f.send).toHaveBeenCalledTimes(1);
  });
  it("distinguishes a single enrollment from an explicit course and does not guess when ambiguous",async()=>{
    const f=fixture();
    expect((await platformStudentContext(f.admin,user,{})).header).toContain("Единственное зачисление");
    f.rows.enrollments.push({...f.rows.enrollments[0],course_id:id(99)});
    expect((await platformStudentContext(f.admin,user,{})).header).toContain("Курс не указан");
    expect((await platformStudentContext(f.admin,user,body)).topic).toContain("Урок: Проверка");
    expect((await platformStudentContext(f.admin,user,{courseId:id(9)})).topic).toBe("");
  });
  it("accepts only a recent attachment of this authenticated student",async()=>{
    const f=fixture();const request=()=>routeStudentMessage(f.admin,f.signed,user,{messageId:requestId},true,f.send);
    await expect(request()).rejects.toHaveProperty("status",403);
    const row={id:requestId,sender_user_id:user,organization_id:org,student_user_id:user,attachment_url:org+"/"+user+"/x.pdf",created_at:new Date().toISOString()};
    f.rows.org_student_messages.push(row);
    await request(); expect(f.send).toHaveBeenCalledTimes(2);
    row.sender_user_id=id(9);await expect(request()).rejects.toHaveProperty("status",403);
    row.sender_user_id=user;row.created_at="2020-01-01";await expect(request()).rejects.toHaveProperty("status",403);
  });
});
