import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import * as access from "../../functions/_shared/student-credentials";
import * as billing from "../../functions/_shared/billing-access";
import * as support from "../../functions/_shared/learner-mail";
import * as contacts from "../../functions/_shared/platform-support-contacts";

const id = (n: number) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const org = id(1), actor = id(2), student = id(3), token = id(4), foreign = id(5);
const source = readFileSync("supabase/functions/send-student-login-link/index.ts", "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function setup(p: Record<string, any> = {}) {
  const rows: Record<string, any[]> = {
    profiles: [{ user_id: student, organization_id: org, email: "qa@example.org", full_name: "Учебный <тест>", ...p.profile }],
    labor_safety_profiles: p.labor || [], account_deletion_revocations: p.revoked ? [{user_id:p.revoked}] : [],
    user_roles: [{user_id:student,role:p.role||"student"}, ...(p.admin ? [{user_id:actor,role:"admin"}] : [])],
    org_staff: p.staff || [], student_login_tokens: [], notification_dedup_log: [],
  };
  const ok = (data: any) => ({ data, error:null });
  const err = {data:null,error:{message:"private error"}};
  const db = {
    auth:{getUser:async()=>ok({user:{id:actor}})},
    from(table:string) {
      if (!rows[table]) throw Error(table);
      let found = rows[table].slice(), change: any;
      const read = (one=false) => {
        if (table===p.fail) return err;
        if (change) found.forEach(r=>Object.assign(r,change));
        return ok(one ? found[0] ?? null : found);
      };
      const q = {
        select(){return q},order(){return q},limit(){return q},
        eq(k:string,v:unknown){found=found.filter(r=>r[k]===v);return q},
        is(k:string,v:unknown){return q.eq(k,v)},
        in(k:string,vs:any[]){found=found.filter(r=>vs.includes(r[k]));return q},
        lte(k:string,v:string){found=found.filter(r=>r[k]<=v);return q},
        insert(obj:any){if(table!=="student_login_tokens")throw Error(table);found=[{...obj,token,revoked_at:null}];rows[table].push(...found);return q},
        update(obj:any){if(table!=="notification_dedup_log")throw Error(table);change=obj;return q},
        single:async()=>read(true),maybeSingle:async()=>read(true),then:(cb:any)=>Promise.resolve(read()).then(cb),
      };
      return q;
    },
    rpc:vi.fn(async(n:string,x:any)=>{
      if(n===p.fail)return err;
      if(n==="is_user_blocked")return ok(x._user_id===p.blocked);
      if(n==="is_org_owner")return ok(p.owner!==false && x._user_id===actor && x._organization_id===org);
      if(n==="is_student_profile")return ok(!p.notStudent && x._org_id===org && x._target_user_id===student);
      if(n==="has_org_staff_permission")return ok(p.write===true && x._permission==="students.write" && x._organization_id===org);
      if(n==="claim_notification_dedup"){
        const log=rows.notification_dedup_log;
        if(log.some(r=>r.key===x._key))return ok(false);
        log.push({key:x._key,created_at:new Date().toISOString()});return ok(true);
      }
      throw Error(n);
    }),
  };
  let handler!:(r:Request)=>Promise<Response>;
  const send=vi.fn(async(_msg:any)=>{if(p.lost)throw Error("private failure");return {ok:!p.failMail}});
  vm.runInNewContext(js,{exports:{},Request,Response,Headers, Deno:{env:{get:()=>"fixture"},serve:(fn:any)=>{handler=fn}},
    require:(name:string)=>{
      if(name.includes("supabase-js"))return {createClient:()=>db};
      if(name.includes("billing-access"))return billing;
      if(name.includes("student-credentials"))return access;
      if(name.includes("platform-support-contacts"))return contacts;
      if(name.includes("learner-mail"))return support;
      if(name.includes("smtp-sender"))return {sendPlatformEmail:send};
      throw Error(name);
    }});
  const run=(extra:Record<string,unknown>={})=>handler(new Request("https://example.invalid",{method:"POST",headers:{authorization:"Bearer test"},
    body:JSON.stringify({user_id:student,organization_id:org,request_id:id(6),...extra})}));
  return {run,send,rows,db};
}
const staff = {user_id:actor,organization_id:org,expires_at:null};
describe("Student login link mail, isolated Edge entrypoint",()=>{
  it.each([{}, {owner:false,admin:true}, {owner:false,staff:[staff],write:true}])("one link, stored recipient, no passwords %j",async p=>{
    const f=setup(p);const res=await f.run({email:"wrong@example.org"});
    expect(res.status).toBe(200);expect(await res.json()).toEqual({ok:true,organization_id:org,user_id:student});
    expect(f.send).toHaveBeenCalledOnce();
    const msg=f.send.mock.calls[0][0];expect(msg.to).toBe("qa@example.org");
    expect(msg.html).toContain("/auto-login?token="+token);expect(msg.html).toContain("Учебный &lt;тест&gt;");
    expect(msg.html).not.toMatch(/Пароль:|login\?u=|&p=/);expect(f.db.rpc.mock.calls.map(x=>x[0])).not.toContain("has_role");
  });
  it.each([
    [{owner:false},403], [{owner:false,write:true,staff:[{...staff,organization_id:foreign}]},403],
    [{owner:false,write:true,staff:[{...staff,expires_at:"2020-01-01"}]},403], [{owner:false,staff:[staff]},403],
    [{blocked:actor},403],[{blocked:student},403],[{revoked:actor},403],[{revoked:student},403],
    [{profile:{organization_id:foreign}},403],[{labor:[{user_id:student,organization_id:foreign}]},403],
    [{profile:{archived_at:"2026-10-01"}},403],[{notStudent:true},403],[{role:"admin"},403],[{staff:[{...staff,user_id:student}]},403],
    [{profile:{email:""}},400],[{profile:{email:"test@student.local"}},400],[{profile:{email:"two@example.org,fake@test.ru"}},400],
    [{fail:"user_roles"},503],[{fail:"is_org_owner"},503],[{fail:"claim_notification_dedup"},503],[{fail:"student_login_tokens"},503],
  ] as const)("no token or mail %j",async(p,expected)=>{
    const f=setup(p);const response=await f.run();expect(response.status).toBe(expected);expect(await response.text()).not.toContain("private");
    expect(f.rows.student_login_tokens).toHaveLength(0);expect(f.send).not.toHaveBeenCalled();
  });
  it("prevents concurrent sends, late replay and legacy resend, permits intentional send after cooldown",async()=>{
    const f=setup();const pair=await Promise.all([f.run(),f.run({request_id:id(9)})]);
    expect(pair.map(x=>x.status).sort()).toEqual([200,429]);expect(f.send).toHaveBeenCalledOnce();
    expect((await f.run({request_id:undefined,organization_id:undefined})).status).toBe(429);
    f.rows.notification_dedup_log.forEach(row=>row.created_at="2000-01-01");
    expect((await f.run()).status).toBe(409);
    expect((await f.run({request_id:id(8)})).status).toBe(200);expect(f.send).toHaveBeenCalledTimes(2);
    expect(f.rows.student_login_tokens).toHaveLength(1);
  });
  it.each([{lost:true},{failMail:true}])("uncertain delivery never retries %j",async p=>{
    const f=setup(p);const res=await f.run();expect(res.status).toBe(502);expect(await res.text()).not.toContain("private");
    expect((await f.run()).status).toBe(409);expect(f.send).toHaveBeenCalledOnce();
  });
});
