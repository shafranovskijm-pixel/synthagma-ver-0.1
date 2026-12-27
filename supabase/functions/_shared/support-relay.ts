import {
  dict,
  failedQuestion,
  failedReply,
  fromMax,
  fromTelegram,
  inactive,
  memberReply,
  positive,
  type RecordIn,
  type Source,
  stoppedReply,
  unsupportedReply,
} from "./support-intake.ts";
import type { Gateway, Receipt } from "./support-delivery.ts";

export type Payload = Record<string, unknown>;
export type Result = { result: string } & Payload;
export type Step = (action: string, payload?: Payload) => Promise<Result>;
export type Rpc = (name: string, params: Payload) => PromiseLike<{ data: unknown; error: unknown }>;
export function connectRelay(room: string, rpc: Rpc): Step {
  return async (action, payload = {}) => {
    const { data, error } = await rpc("support_relay_step", { action, payload: { ...payload, room } });
    if (error || typeof dict(data).result !== "string") throw Error("support_store");
    return data as Result;
  };
}

export function relay(room: string, db: Step, wire: Gateway) {
  async function accept(record: RecordIn) {
    const { result } = await db("receive", { ...record });
    if (result === "inactive") await wire.personal(record.source, record.peer, inactive);
    return result;
  }
  async function telegram(update: unknown): Promise<string> {
    const parsed = fromTelegram(update, room);
    if (!parsed) return "ignored";
    const e = parsed.record;
    if (parsed.type === "settings") {
      // This notification bot is shared. Re-entering settings leaves private support mode.
      const { result } = await db("receive", { ...e, kind: "settings" });
      return result === "accepted" ? "settings" : result;
    }
    if (parsed.type === "private") return accept(e);
    const topic = e.topic;
    if (!positive(topic)) return "ignored";
    const route = (await db("route", { topic })).result;
    if (route === "web") {
      if (!e.text) {
        await wire.group(topic, unsupportedReply);
        return "unsupported";
      }
      const { result } = await db("reply", { ...e, route });
      if (result === "closed") await wire.group(topic, stoppedReply);
      return result;
    }
    if (route === "closed") {
      await wire.group(topic, stoppedReply);
      return "closed";
    }
    if (route !== "direct") return route;
    if (!e.text || Array.from(e.text).length > 3900) {
      await wire.group(topic, unsupportedReply);
      return "unsupported";
    }
    if (!await wire.admin(e.peer)) {
      await wire.group(topic, memberReply);
      return "denied";
    }
    const result = await db("reply", { ...e, route, verified: true });
    if (result.result !== "accepted" && result.result !== "duplicate") await wire.group(topic, failedReply);
    return result.result;
  }
  async function max(update: unknown): Promise<string> {
    const parsed = fromMax(update);
    if (!parsed) return "ignored";
    return await accept(parsed.record);
  }
  async function warn(job: Result) {
    if (job.kind === "out" && positive(job.topic)) await wire.group(job.topic, failedReply);
    if (job.kind === "in" && (job.source === "max" || job.source === "telegram")) {
      await wire.personal(job.source, String(job.peer), failedQuestion);
    }
  }
  async function deliver() {
    const job = await db("claim");
    if (job.result === "uncertain" || job.result === "failed") {
      await warn(job);
      return job.result;
    }
    if (job.result !== "job") return job.result;
    const lease = { id: job.id, nonce: job.nonce };
    async function finish(receipt: Receipt | { status: "cancelled" }) {
      const result = (await db("finish", { ...lease, ...receipt })).result;
      if (["failed", "uncertain"].includes(result)) await warn(job);
      return result;
    }
    if (
      typeof job.text !== "string" || !job.text || typeof job.peer !== "string" ||
      (job.source !== "telegram" && job.source !== "max")
    ) return finish({ status: "failed" });
    let topic = job.topic;
    const label = job.source === "telegram" ? "Telegram" : "MAX";
    if (job.kind === "in" && topic == null) {
      const created = await wire.topic(label + " · " + String(job.tag));
      if (typeof created === "object" && created) return finish(created);
      topic = created;
      if (!positive(topic)) return finish({ status: "retry", delay: 30 });
      const bound = await db("bind", { ...lease, topic });
      if (bound.result !== "bound") return finish({ status: "failed" });
      job.topic = topic;
    }
    const valid = await db("check", { ...lease, topic });
    if (valid.result !== "ok") return finish({ status: valid.result === "cancelled" ? "cancelled" : "failed" });
    if (job.kind === "in") {
      if (!positive(topic)) return finish({ status: "failed" });
      return finish(await wire.group(topic, "👤 " + label + "\n" + job.text));
    }
    if (job.kind === "settings" && job.source === "telegram") {
      return finish(await wire.personal("telegram", job.peer, job.text, true));
    }
    if (!["info", "closed", "out"].includes(String(job.kind))) return finish({ status: "failed" });
    return finish(await wire.personal(job.source as Source, job.peer, job.text));
  }
  async function run(runtime = 50_000) {
    const deadline = Date.now() + runtime;
    const permit = await db("poll", { scheduled: true });
    if (permit.result === "busy") return { busy: true, processed: 0, sent: 0, alerts: 0 };
    if (
      permit.result !== "ready" || !Number.isSafeInteger(permit.offset) || Number(permit.offset) < 0 ||
      !permit.nonce
    ) throw Error("support_state");
    let offset = Number(permit.offset), sent = 0, processed = 0, alerts = 0;
    const nonce = permit.nonce;
    let read = false, bot: string | null = null;
    try {
      if (permit.refresh_identity && wire.identity) bot = await wire.identity();
      while (deadline - Date.now() > 6500) {
        // Drain the same durable inbox for MAX and Telegram. Never create another poller.
        for (let i = 0; i < 10 && deadline - Date.now() > 15000; i++) {
          const status = await deliver();
          if (status === "empty") break;
          if (status === "done") sent++;
          if (status === "uncertain" || status === "failed") alerts++;
        }
        const ttl = Math.min(12, Math.floor((deadline - Date.now() - 11000) / 1000));
        if (ttl < 1) break;
        const batch = await wire.updates(offset, ttl);
        read = true;
        let cursor = offset;
        let incomplete = false;
        try {
          for (const update of batch) {
            if (deadline - Date.now() < 10000) break;
            const id = dict(update).update_id;
            if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0) throw Error("support_update_id");
            if (id < cursor) continue;
            const outcome = await telegram(update);
            if (["accepted", "web"].includes(outcome)) processed++;
            if (["conflict", "denied"].includes(outcome)) alerts++;
            cursor = id + 1;
          }
        } catch {
          incomplete = true;
        }
        if (cursor !== offset) {
          const ack = await db("checkpoint", { nonce, previous: offset, offset: cursor });
          if (ack.result !== "ok") throw Error("support_checkpoint");
          offset = cursor;
        }
        if (incomplete) throw Error("support_batch_incomplete");
      }
      return { busy: false, processed, sent, alerts };
    } finally {
      await db("release", { nonce, read, bot });
    }
  }
  return { telegram, max, deliver, run };
}
