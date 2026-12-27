import { dict, positive, type Source, validRoom } from "./support-intake.ts";

export interface Gateway {
  identity?: () => Promise<string | null>;
  updates: (offset: number, timeout: number) => Promise<unknown[]>;
  topic: (name: string) => Promise<number | null | Receipt>;
  admin: (peer: string) => Promise<boolean>;
  group: (topic: number, text: string) => Promise<Receipt>;
  personal: (source: Source, peer: string, text: string, settings?: boolean) => Promise<Receipt>;
}
export type Receipt = { status: "done" | "uncertain" | "failed" | "retry"; delay?: number };
export type Providers = { room: string; telegram: string; max?: string; deadline?: number };
type Result = { code: number; data: Record<string, unknown> };
const through = (v: number) => Number.isSafeInteger(v) && v > 0 ? Math.min(3600, v) : 5;
function rejected({ code, data }: Result): Receipt {
  const err = data.error_code;
  if (code === 429 || err === 429) {
    return { status: "retry", delay: through(Number(dict(data.parameters).retry_after)) };
  }
  if (
    (code >= 400 && code < 500 && code !== 408) ||
    (typeof err === "number" && err >= 400 && err < 500 && err !== 408)
  ) return { status: "failed" };
  return { status: "uncertain" };
}
export function makeGateway(config: Providers, request: typeof fetch = fetch, maxRequest = request): Gateway {
  if (!config.telegram || !validRoom(config.room)) throw Error("support_config");
  const after = new Map<string, number>();
  const remaining = () => (config.deadline ?? Infinity) - Date.now();
  async function pace(target: string, spacing: number): Promise<Receipt | null> {
    const wait = (after.get(target) ?? 0) - Date.now();
    if (remaining() < 5500 + Math.max(0, wait)) return { status: "retry", delay: 10 };
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    after.set(target, Date.now() + spacing);
    return null;
  }
  async function send(
    url: string,
    body: Record<string, unknown>,
    auth?: string,
    timeout = 5200,
  ): Promise<Result> {
    const allowed = Math.min(timeout, remaining());
    if (allowed < 1) return { code: 429, data: {} }; // No request started.
    try {
      const response = await (auth ? maxRequest : request)(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(allowed),
        headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) },
        body: JSON.stringify(body),
      });
      return { code: response.status, data: dict(await response.json().catch(() => ({}))) };
    } catch {
      return { code: 0, data: {} };
    } // Never log a request URL, payload, or a token.
  }
  const tg = (method: string, body: Record<string, unknown>, ms?: number) =>
    send("https://api.telegram.org/bot" + config.telegram + "/" + method, body, undefined, ms);
  const ok = ({ code, data }: Result) => code === 200 && data.ok === true;
  async function tgText(chat: number, text: string, topic?: number, settings?: boolean): Promise<Receipt> {
    if (!text || (!positive(chat) && !(String(chat) === config.room && positive(topic)))) {
      return { status: "failed" };
    }
    const pending = await pace("tg:" + chat, topic ? 3100 : 1050);
    if (pending) return pending;
    const r = await tg("sendMessage", {
      chat_id: chat,
      text,
      link_preview_options: { is_disabled: true },
      ...(topic ? { message_thread_id: topic } : {}),
      ...(settings ? { parse_mode: "HTML" } : {}),
    });
    if (!ok(r)) return rejected(r);
    const msg = dict(r.data.result);
    return positive(msg.message_id) && dict(msg.chat).id === chat && (!topic || msg.message_thread_id === topic)
      ? { status: "done" }
      : { status: "uncertain" };
  }
  return {
    async identity() {
      // Only public bot identity. No webhook or second update reader.
      const info = await tg("getMe", {}, 2000);
      const bot = dict(info.data.result);
      return ok(info) && bot.is_bot === true && typeof bot.username === "string" &&
        /^[A-Za-z0-9_]{5,32}$/.test(bot.username) ? bot.username : null;
    },
    async updates(offset, timeout) {
      const response = await tg(
        "getUpdates",
        { offset, timeout, limit: 25, allowed_updates: ["message"] },
        (timeout + 4) * 1000,
      );
      if (!ok(response) || !Array.isArray(response.data.result)) throw Error("support_updates");
      return response.data.result;
    },
    async admin(peer) {
      const result = await tg("getChatMember", { chat_id: config.room, user_id: Number(peer) });
      const member = dict(result.data.result), user = dict(member.user);
      if (!ok(result) || !positive(user.id) || typeof member.status !== "string") {
        // A temporary authorization outage must never consume the operator's update.
        throw Error("support_member_unavailable");
      }
      return ok(result) && user.id === Number(peer) && user.is_bot === false &&
        ["administrator", "creator"].includes(String(member.status));
    },
    async topic(name) {
      const result = await tg("createForumTopic", { chat_id: config.room, name });
      const topic = dict(result.data.result).message_thread_id;
      if (ok(result) && positive(topic) && topic > 1) return topic;
      return rejected(result);
    },
    async group(topic, text) {
      if (!positive(topic) || topic === 1) return { status: "failed" };
      return await tgText(Number(config.room), text, topic);
    },
    async personal(source, peer, text, settings = false) {
      if (!/^[1-9]\d{0,18}$/.test(peer) || !text) return { status: "failed" };
      if (source === "telegram") return tgText(Number(peer), text, undefined, settings);
      if (source !== "max" || !config.max || settings || BigInt(peer) > 9223372036854775807n) {
        return { status: "failed" };
      }
      const pending = await pace("max:" + peer, 550);
      if (pending) return pending;
      const r = await send(
        "https://platform-api2.max.ru/messages?user_id=" + peer + "&disable_link_preview=true",
        { text },
        config.max,
      );
      if (r.code !== 200) return rejected(r);
      const ack = dict(r.data.message);
      const id = dict(ack.body).mid;
      return typeof id === "string" && id.length > 0 ? { status: "done" } : { status: "uncertain" };
    },
  };
}
