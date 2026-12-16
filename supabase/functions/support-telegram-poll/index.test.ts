// @vitest-environment node
import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it, vi } from "vitest";

it("returns just the sender's private chat ID and accepts replies only from the configured operator group", async () => {
  const src = readFileSync("supabase/functions/support-telegram-poll/index.ts", "utf8").replace(/^import .*$/gm, "");
  const js = ts.transpileModule(src, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
  const dbRows:any[] = [], tg:any[] = [], offsets:number[]=[];
  const client = {from:(table:string)=>{
    const q:any = {select:()=>q,eq:()=>q,single:async()=>({data:{update_offset:1}}),
      maybeSingle:async()=>({data:{id:"ticket",status:"human"}}),
      insert:async(row:any)=>dbRows.push(row),update:(row:any)=>{if(table==="support_telegram_state")offsets.push(row.update_offset);return q;}};
    return q;
  }};
  const incoming = (id:number,type:string,text:string,thread?:number,from=id)=>({
    chat:{id,type},from:{id:from},message_thread_id:thread,text,message_id:88
  });
  let fetched=false;
  const mockFetch=vi.fn(async(url:string,init:any)=>{
    if(url.endsWith("/sendMessage")){tg.push(JSON.parse(init.body));return {ok:true};}
    if(fetched)return {json:async()=>({ok:false})};
    fetched=true;
    const messages=[incoming(321456,"private","/start sintagma"),incoming(125555,"private","/start",undefined,900000),
      incoming(-500000,"supergroup","/start sintagma"),incoming(-400000,"supergroup","foreign",4),
      incoming(-500000,"supergroup","operator",4)];
    return {json:async()=>({ok:true,result:messages.map((message,i)=>({message,update_id:i+1}))})};
  });
  let run!:()=>Promise<Response>;
  const Deno={env:{get:(key:string)=>key==="TELEGRAM_SUPPORT_CHAT_ID"?"-500000":"fake"}};
  new Function("serve","createClient","fetch","Deno","console",js)((fn:typeof run)=>{run=fn;},()=>client,mockFetch,Deno,{error(){}});
  await run();
  expect(tg).toHaveLength(1); expect(tg[0].chat_id).toBe(321456); expect(tg[0].text).toContain("<code>321456</code>");
  expect(dbRows.map(r=>r.content)).toEqual(["operator"]);expect(offsets).toEqual([6]);
});
