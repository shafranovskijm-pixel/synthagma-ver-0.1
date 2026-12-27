// @vitest-environment node
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import * as access from "../_shared/privileged-access.ts";
import * as routing from "./student-routing.ts";
import * as contacts from "../_shared/platform-support-contacts.ts";
import { capCodePoints } from "../_shared/telegram-html.ts";
import { requireSupportConversation } from "./authorization.ts";

const conversation = "21000000-0000-4000-8000-000000000001";
const room = "-500000";
function actualHandler(options: {
  aiText?: string; omitCurrent?: boolean; human?: boolean; settings?: boolean; fresh?: boolean;
  room?: string; route?: string; bind?: "failure" | "miss" | "other" | "changedOwner";
  create?: "timeout" | "rejected" | "general"; failAt?: number; wrongAck?: boolean;
  ownerMismatch?: boolean; aiError?: boolean; saveError?: boolean; signedIn?: boolean; closed?: boolean;
} = {}) {
  const inserted: any[] = [], delivered: any[] = [], orders: any[] = [];
  const requests: string[] = [], bound: number[] = [];
  const row = {
    id: conversation, status: options.closed ? "closed" : options.human ? "human" : "ai",
    user_id: options.signedIn ? "actor" : null,
    telegram_topic_id: options.fresh ? null : 55 as number | null, ai_failures_count: 0,
    guest_token: options.ownerMismatch ? "other" : "synthetic",
  };
  let created = 100;
  const history = Array.from({ length: 30 }, (_, i) => ({ id: "old-" + i, role: i % 2 ? "ai" : "user", content: i === 27 ? "Old incorrect phone: 8 (800) 555-35-35" : "turn " + i, created_at: new Date(1000 + i).toISOString() }));
  const callAI = vi.fn(async (_messages: any[], ..._rest: any[]) => {
    if (options.aiError) throw Error("AI offline");
    return { text: options.aiText ?? "Откройте раздел Курсы.", model: "synthetic" };
  });
  const client = {
    rpc:async(name: string, args: any) => {
      if (name !== "support_relay_step") return {data:options.settings,error:null};
      const { payload } = args;
      const exact = args.action === "route" && payload.room === room && payload.topic === row.telegram_topic_id &&
        payload.web_id === row.id;
      requests.push("route:" + payload.topic);
      return { data: { result: exact ? options.route ?? "web" : "conflict" }, error: null };
    },
    auth: { getUser: vi.fn(async () => ({ data: { user: null } })) },
    from(table: string) {
      const filters: Record<string, unknown> = {}, not: Record<string, unknown> = {};
      let updates: Record<string, unknown> = {};
      const q: any = { select: () => q, eq: (key:string,value:unknown) => {filters[key] = value; return q;},
        is:(key:string,value:unknown) => {filters[key] = value; return q;},
        neq:(key:string,value:unknown) => {not[key] = value; return q;}, in: () => q,
        maybeSingle: async () => {
          if (typeof updates.telegram_topic_id === "number") {
            if (filters.id !== row.id || filters.telegram_topic_id !== null || filters.user_id !== row.user_id ||
                not.status !== "closed") return {data:null,error:"Missing CAS guard"};
            if (options.bind === "failure") return {data:null,error:"DB failure"};
            if (row.telegram_topic_id != null || options.bind === "miss") return {data:null,error:null};
            row.telegram_topic_id = updates.telegram_topic_id;
            if (options.bind === "changedOwner") row.guest_token = "other";
            bound.push(row.telegram_topic_id);
            requests.push("bound:" + row.telegram_topic_id);
            if (options.bind === "other") return {data:{...row,id:"other"},error:null};
          }
          return {data:{...row},error:null};
        },
        update: (patch: Record<string, unknown>) => {updates=patch;return q;},
        insert: (value: any) => {
          if (table === "support_conversations") return { select: () => ({ single: async () => ({data:{...row},error:null}) }) };
          inserted.push(value);
          if (table === "support_messages" && value.role === "user") {
            if (options.saveError) return Promise.resolve({error:"write failed"});
            requests.push("saved");
            history.push({ ...value, created_at: new Date(100000).toISOString() });
          }
          return Promise.resolve({error:null});
        },
        order: (key: string, value?: any) => { orders.push([key, value]); return q; },
        limit: async (count: number) => {
          const selected = [...history].filter(row => !options.omitCurrent || row.id.startsWith("old-"));
          selected.sort((a, b) => orders[0]?.[1]?.ascending === false ? b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id) : a.created_at.localeCompare(b.created_at));
          return { data: selected.slice(0, count), error: null };
        },
      };
      // Existing update chains return the same thenable query shape.
      q.then = (resolve: any) => {
        if (table === "support_conversations" && (!filters.status || filters.status === row.status)) Object.assign(row,updates);
        return Promise.resolve({ error: null }).then(resolve);
      };
      return q;
    },
  };
  const fetch = vi.fn(async (_url: string, init: any) => {
    if (_url.endsWith("/getMe")) return Response.json({ok:true,result:{is_bot:true,username:"ExampleBot"}});
    const body = JSON.parse(init.body);
    if (_url.endsWith("/createForumTopic")) {
      requests.push("create");
      if (options.create === "timeout") throw Error("timeout");
      if (options.create === "rejected") return Response.json({ok:false});
      return Response.json({ok:true,result:{message_thread_id:options.create === "general" ? 1 : ++created}});
    }
    delivered.push(body);
    requests.push("send:" + body.message_thread_id);
    if (delivered.length === options.failAt) throw Error("timeout");
    return Response.json({ ok: true, result: { message_id: 1, chat: {id:Number(room)},
      message_thread_id: options.wrongAck ? 999 : body.message_thread_id } });
  });
  let handler!: (req: Request) => Promise<Response>;
  const source = readFileSync("supabase/functions/support-chat/index.ts", "utf8");
  const ast = ts.createSourceFile("index.ts", source, ts.ScriptTarget.Latest, true);
  const stripped = [...ast.statements.filter(ts.isImportDeclaration)].reverse().reduce((text, statement) => text.slice(0, statement.getFullStart()) + text.slice(statement.end), source);
  const executable = ts.transpileModule(stripped, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const dependencies = { ...contacts, ...access, ...routing, DSR_SUPPORT_CONTEXT: "", STUDENT_QUOTA_SUPPORT_CONTEXT: "",
    requireSupportPrincipal: async () => ({ userId: options.settings == null && !options.signedIn ? null : "actor", guestToken: options.signedIn ? null : "synthetic" }),
    requireSupportConversation, capCodePoints, logExternalOperation:vi.fn(),
    serve: (fn: typeof handler) => { handler = fn; }, createClient: () => client, callAI, fetch,
    Deno: { env: { get: (key: string) => ({ SUPABASE_URL: "https://synthetic.invalid", SUPABASE_SERVICE_ROLE_KEY: "SYNTHETIC", TELEGRAM_BOT_TOKEN: "SYNTHETIC", TELEGRAM_SUPPORT_CHAT_ID: options.room ?? room } as Record<string, string>)[key] } },
    console: { log() {}, warn() {}, error() {} },
  };
  new Function(...Object.keys(dependencies), executable)(...Object.values(dependencies));
  return { inserted, delivered, orders, callAI, requests, bound, handler, fetch,
    request: (message: string, extra: Record<string, unknown> = {}) => handler(new Request("https://synthetic.invalid/support-chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: conversation, message, guestPhone: "+7 999 123-45-67", ...extra }) })) };
}

describe("support-chat actual handler contact pipeline", () => {
  it("reports the deployed revision on preflight without contacting any provider", async () => {
    const f = actualHandler();
    const result = await f.handler(new Request("https://synthetic.invalid/support-chat", { method:"OPTIONS" }));
    expect(result.headers.get("x-sintagma-support-release")).toBe("20261227-s06-v1");
    expect(f.fetch).not.toHaveBeenCalled();
    expect(f.inserted).toHaveLength(0);
  });
  it("stores the first question and verifies the exact route before every post including the intro", async () => {
    const f = actualHandler({ fresh:true });
    const response = await f.request("Тестовый вопрос", {conversationId:undefined});
    expect(await response.json()).toMatchObject({conversationId:conversation,status:"ai"});
    expect(f.requests).toEqual(["saved","create","bound:101","route:101","send:101","route:101","send:101","route:101","send:101"]);
    expect(f.delivered.every(m=>m.chat_id===room && m.message_thread_id===101)).toBe(true);
    expect(f.delivered[1].text).toBe("👤 Тестовый вопрос");
    expect(f.delivered[2].text).toBe("🤖 Откройте раздел Курсы.");
  });
  it("sends simultaneous first questions only into the single winning web topic", async () => {
    const f = actualHandler({ fresh:true,human:true });
    await Promise.all([f.request("Первый"),f.request("Второй")]);
    expect(f.requests.filter(v=>v==="create")).toHaveLength(2);
    expect(f.bound).toHaveLength(1);
    expect(f.delivered.map(v=>v.message_thread_id)).toEqual([f.bound[0],f.bound[0],f.bound[0]]);
    expect(f.delivered.map(v=>v.text)).toEqual(expect.arrayContaining(["👤 Первый","👤 Второй"]));
    expect(f.delivered.filter(v=>v.text.startsWith("🆕"))).toHaveLength(1);
  });
  it("binds a signed-in website owner and delivers an explicit handoff to that topic", async () => {
    const f = actualHandler({ fresh:true, signedIn:true });
    const result = await (await f.request("Нужен оператор")).json();
    expect(result.status).toBe("human");
    expect(result.notificationUnconfirmed).toBeUndefined();
    expect(f.bound).toEqual([101]);
    expect(f.delivered.at(-1)).toMatchObject({chat_id:room,message_thread_id:101});
    expect(f.delivered.at(-1).text).toContain("нужен оператор");
    expect(f.inserted[0].sender_user_id).toBe("actor");
    expect(f.callAI).not.toHaveBeenCalled();
  });
  it("does not deliver to a closed thread, while history remains accessible to its owner",async()=>{
    const f = actualHandler({closed:true});
    expect((await f.request("Вопрос")).status).toBe(409);
    expect((await f.request("",{action:"history"})).status).toBe(200);
    expect(f.inserted).toHaveLength(0);
    expect(f.fetch).not.toHaveBeenCalled();
  });
  it("preserves the two-failure escalation without promising a delivery",async()=>{
    const f = actualHandler({aiError:true,route:"unknown"});
    expect((await (await f.request("Вопрос А")).json()).status).toBe("ai");
    const result = await (await f.request("Вопрос Б")).json();
    expect(result).toMatchObject({status:"human",notificationUnconfirmed:true});
    expect(result.aiResponse).toContain("подтвердить не удалось");
    expect(f.delivered).toHaveLength(0);
  });
  it.each([
    {create:"timeout"}, {create:"rejected"}, {create:"general"}, {bind:"failure"}, {bind:"miss"},
    {bind:"other"}, {bind:"changedOwner"}, {route:"conflict"}, {route:"direct"}, {route:"closed"},
    {room:""}, {room:"123"},
  ] as const)("never falls back to general or publishes a contact without confirmation %o", async options => {
    const f = actualHandler({fresh:true, ...options});
    const response = await f.request("Тестовый вопрос");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({conversationId:conversation,notificationUnconfirmed:true,aiResponse:"Откройте раздел Курсы."});
    expect(f.inserted.map(v=>v.role)).toEqual(["user","ai"]);
    expect(f.delivered).toEqual([]);
  });
  it("rejects a foreign conversation before writing or contacting Telegram", async () => {
    const f = actualHandler({ownerMismatch:true});
    expect((await f.request("Тест")).status).toBe(404);
    expect(f.inserted).toHaveLength(0);
    expect(f.fetch).not.toHaveBeenCalled();
  });
  it("never notifies before a successful website insert", async () => {
    const f = actualHandler({saveError:true});
    expect((await f.request("Тест")).status).toBe(503);
    expect(f.fetch).not.toHaveBeenCalled();
  });
  it.each([{wrongAck:true},{failAt:1},{failAt:2}])("keeps the handoff on the site without promising delivery %o", async options=>{
    const f = actualHandler(options);
    const result = await (await f.request("Хочу оператора")).json();
    expect(result).toMatchObject({conversationId:conversation,status:"human",notificationUnconfirmed:true});
    expect(result.aiResponse).toContain("сохранён");
    expect(result.aiResponse).toContain("подтвердить не удалось");
    expect(f.inserted.map(v=>v.role)).toEqual(["user","system"]);
    expect(f.callAI).not.toHaveBeenCalled();
  });
  it("keeps a saved AI response when its Telegram notification times out",async()=>{
    const f = actualHandler({failAt:2});
    const result = await (await f.request("Вопрос")).json();
    expect(result).toMatchObject({conversationId:conversation,status:"ai",aiResponse:"Откройте раздел Курсы."});
    expect(f.inserted.map(v=>v.role)).toEqual(["user","ai"]);
    expect(f.delivered).toHaveLength(2);
  });
  it("discards an optimistic AI handoff when the question could not be mirrored",async()=>{
    const f = actualHandler({route:"conflict",aiText:"Передаю оператору. Оператор ответит через минуту."});
    const result = await (await f.request("Вопрос")).json();
    expect(result.status).toBe("human");
    expect(result.aiResponse).toContain("подтвердить не удалось");
    expect(f.inserted.at(-1).content).toBe(result.aiResponse);
    expect(f.delivered).toHaveLength(0);
  });
  it.each([true,false])("reads only the bot username with settings.write=%s",async settings=>{
    const f=actualHandler({settings});
    const r=await f.request("",{conversationId:undefined,action:"telegram_info",organizationId:"11000000-0000-4000-8000-000000000001"});
    expect(r.status).toBe(settings?200:403);
    if(settings)expect(await r.json()).toEqual({username:"ExampleBot"});
    expect(f.delivered).toHaveLength(0);expect(f.inserted).toHaveLength(0);
  });
  it.each(["course_message","notify_student_attachment","telegram_info"])("rejects guest %s without forwarding to any recipient", async action => {
    const f = actualHandler();
    const res = await f.request("help", { action, conversationId: undefined });
    expect(res.status).toBe(403);
    expect(f.inserted).toHaveLength(0); expect(f.delivered).toHaveLength(0); expect(f.callAI).not.toHaveBeenCalled();
  });
  it("answers owner contacts without a model or visitor/old invented contact contamination", async () => {
    const f = actualHandler(); const result = await (await f.request("Как связаться с Максимом Шафрановским?")).json();
    expect(f.callAI).not.toHaveBeenCalled();
    expect(result.aiResponse).toContain(contacts.PLATFORM_CONTACTS.ownerEmail);
    expect(result.aiResponse).toContain(contacts.PLATFORM_CONTACTS.primaryPhone.display);
    expect(result.aiResponse).not.toMatch(/999|800/);
    expect(f.inserted.find(row => row.role === "ai").content).toBe(result.aiResponse);
    expect(f.delivered.at(-1).text).toBe("🤖 " + result.aiResponse);
  });
  it.each(["Телефон: (495) 123-45-67", "Напишите https://t.me/fake_support", "Почта: fake@example.org", "[9991234567](tel:89147213424)"])("guards the AI output before storage/Telegram/HTTP: %s", aiText => actualGuard(aiText));
  async function actualGuard(aiText: string) {
    const f = actualHandler({ aiText }); const result = await (await f.request("Как добавить курс?")).json();
    expect(f.callAI).toHaveBeenCalledOnce();
    expect(result.aiResponse).toBe(contacts.officialSupportContactReply("Контакты"));
    expect(f.inserted.filter(row => row.role === "ai").map(row => row.content)).toEqual([result.aiResponse]);
    expect(f.delivered.at(-1).text).toBe("🤖 " + result.aiResponse);
    expect(f.delivered.at(-1).text).not.toContain(aiText);
  }
  it.each([false, true])("uses latest chronological turns and current input even when absent=%s", async omitCurrent => {
    const f = actualHandler({ omitCurrent }); await f.request("Как добавить новый курс сейчас?");
    const messages = f.callAI.mock.calls[0][0];
    expect(messages[0].content).toContain(contacts.PLATFORM_CONTACTS.primaryPhone.display);
    expect(messages[0].content).toContain(contacts.PLATFORM_CONTACTS.secondaryPhone.display);
    expect(messages.at(-1)).toEqual({ role: "user", content: "Как добавить новый курс сейчас?" });
    expect(messages.filter((m: any) => m.content === "Как добавить новый курс сейчас?")).toHaveLength(1);
    expect(messages.some((m: any) => m.content === "turn 29")).toBe(true);
    expect(messages.some((m: any) => m.content === "turn 0")).toBe(false);
    expect(f.orders).toEqual([["created_at", { ascending: false }], ["id", { ascending: false }]]);
  });
  it("keeps normal mobile help and external documentation on the AI path", async () => {
    const answer = "Откройте инструкцию https://docs.example.org/mobile/35. Курс: 72 часа, дата 19.10.2026.";
    const f = actualHandler({ aiText: answer }); const result = await (await f.request("Почему курс не открывается с телефона?")).json();
    expect(f.callAI).toHaveBeenCalledOnce(); expect(result.aiResponse).toBe(answer);
  });
  it("preserves human handoff behavior without calling AI", async () => {
    const f = actualHandler({ human: true }); const result = await (await f.request("Какой телефон?")).json();
    expect(result).toMatchObject({ aiResponse: null, status: "human" }); expect(f.callAI).not.toHaveBeenCalled();
  });
});
