// @vitest-environment node
import { expect, it, vi } from "vitest";
import { fromMax, fromTelegram } from "../_shared/support-intake.ts";
import { relay, type Step } from "../_shared/support-relay.ts";
import { type Gateway, makeGateway } from "../_shared/support-delivery.ts";
import { receiveMax } from "../_shared/support-max-handler.ts";
import { receiveTick } from "../_shared/support-poll-handler.ts";
import { maxTransport } from "../_shared/support-max-transport.ts";

const room = "-500000";
const incoming = (id: number, type: string, text: string, thread?: number, from = id) => ({
  message: {
    chat: { id, type },
    from: { id: from, is_bot: false },
    message_thread_id: thread,
    text,
    message_id: 88,
    date: 123,
  },
});
const ok = async () => ({ status: "done" as const });
const mockWire = (): Gateway => ({
  group: vi.fn(ok),
  personal: vi.fn(ok),
  topic: vi.fn(async () => 9),
  admin: vi.fn(async () => true),
  updates: vi.fn(async () => []),
});
it("preserves private /start ID and accepts web replies only in the configured operator topic", async () => {
  const wire = mockWire(), writes: unknown[] = [], offsets: unknown[] = [], queue: any[] = [];
  const step: Step = async (action, row = {}) => {
    if (action === "poll") return { result: "ready", nonce: "test", offset: 1 };
    if (action === "route") return { result: "web" };
    if (action === "reply") {
      writes.push(row.text);
      return { result: "web" };
    }
    if (action === "receive") {
      queue.push({ ...row, result: "job", id: 1, nonce: "job" });
      return { result: "accepted" };
    }
    if (action === "claim") return queue.shift() ?? { result: "empty" };
    if (action === "checkpoint") offsets.push(row.offset);
    return { result: "ok" };
  };
  const events = [
    incoming(321456, "private", "/start sintagma"),
    incoming(125555, "private", "/start", undefined, 900000),
    incoming(-500000, "supergroup", "/start sintagma"),
    incoming(-400000, "supergroup", "foreign", 4),
    incoming(-500000, "supergroup", "operator", 4, 32221),
  ];
  wire.updates = vi.fn().mockResolvedValueOnce(events.map((e, i) => ({ ...e, update_id: i + 1 })))
    .mockRejectedValueOnce(Error("test end"));
  await expect(relay(room, step, wire).run()).rejects.toThrow("test end");
  expect(wire.personal).toHaveBeenCalledTimes(1);
  expect(wire.personal).toHaveBeenCalledWith(
    "telegram",
    "321456",
    expect.stringContaining("<code>321456</code>"),
    true,
  );
  expect(writes).toEqual(["operator"]);
  expect(offsets).toEqual([6]);
});
it("does not start another poll on preflight or rejected requests, and acknowledges the cron before processing", async () => {
  const work: Promise<void>[] = [];
  const bg = { waitUntil: (p: Promise<void>) => { work.push(p); } };
  let release!: () => void;
  const block = new Promise<void>((done) => { release = done; });
  const run = vi.fn(async () => { await block; return { alerts: 0 }; });
  const tick = (method: string, token = "") => receiveTick(
    new Request("https://example.invalid", { method, headers: { authorization: token } }),
    [undefined, "synthetic"], run, bg,
  );
  expect((await tick("OPTIONS")).status).toBe(204);
  expect((await tick("GET")).status).toBe(405);
  expect((await tick("POST", "Bearer invalid")).status).toBe(401);
  expect(run).not.toHaveBeenCalled();
  expect((await tick("POST", "Bearer synthetic")).status).toBe(202);
  expect(work).toHaveLength(1);
  release();
  await Promise.all(work);
  expect(run).toHaveBeenCalledTimes(1);
});
it("on a temporary membership check failure does not consume, deliver or reject an operator reply", async () => {
  for (const status of [429, 503]) {
    const client = makeGateway({ room, telegram: "fixture" }, async () => Response.json({}, { status }));
    const wire = mockWire(), actions: string[] = [];
    wire.admin = client.admin;
    wire.updates = async () => [{ ...incoming(-500000, "supergroup", "reply", 4, 321), update_id: 11 }];
    const api = relay(room, async (a) => {
      actions.push(a);
      if (a === "poll") return { result: "ready", nonce: "test", offset: 11 };
      return { result: a === "claim" ? "empty" : "direct" };
    }, wire);
    await expect(api.run()).rejects.toThrow("support_batch_incomplete");
    expect(actions).toEqual(["poll", "claim", "route", "release"]);
    expect(wire.personal).not.toHaveBeenCalled();
    expect(wire.group).not.toHaveBeenCalled();
  }
});
it("respects Telegram retry_after when creating a topic", async () => {
  const wire = makeGateway({ room, telegram: "fixture" }, async () =>
    Response.json({ parameters: { retry_after: 72 } }, { status: 429 }));
  expect(await wire.topic("test")).toEqual({ status: "retry", delay: 72 });
});
it("isolates MAX trust roots to its fixed HTTPS send endpoint and never redirects", async () => {
  const ca = {} as any;
  const scoped = vi.fn(() => ca);
  const send = vi.fn(async () => Response.json({ message: { body: { mid: "sent" } } }));
  const max = maxTransport(send as typeof fetch, scoped);
  const tg = vi.fn(async () => Response.json({ ok: true, result: { chat: { id: 321 }, message_id: 1 } }));
  const gateway = makeGateway({ room, telegram: "fixture", max: "fake" }, tg as typeof fetch, max);
  await gateway.personal("telegram", "321", "text");
  expect(scoped).not.toHaveBeenCalled();
  expect(tg).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/api\.telegram\.org\//), expect.not.objectContaining({ client: ca }));
  expect((await gateway.personal("max", "321", "text")).status).toBe("done");
  expect(send).toHaveBeenCalledWith("https://platform-api2.max.ru/messages?user_id=321&disable_link_preview=true",
    expect.objectContaining({ client: ca, redirect: "error", credentials: "omit" }));
  expect(() => max("https://external.invalid/messages", { method: "POST" })).toThrow("support_max_destination");
  expect(send).toHaveBeenCalledTimes(1);
});
it("requires a private support start and never treats untrusted groups as clients", () => {
  expect(fromTelegram(incoming(456, "private", "/start sintagma_support"), room)?.record.kind).toBe("start");
  expect(fromTelegram(incoming(-9, "supergroup", "/start sintagma_support", 6, 89), room)).toBeNull();
  expect(fromTelegram(incoming(456, "private", "/start"), room)?.type).toBe("settings");
  expect(fromMax({
    update_type: "message_created",
    timestamp: 123,
    message: {
      sender: { user_id: 456, is_bot: false },
      recipient: { chat_type: "channel" },
      body: { mid: "m", text: "X" },
    },
  })).toBeNull();
});
it("does not deliver to an unverified external topic or a missing topic", async () => {
  const wire = mockWire(), actions: string[] = [];
  wire.admin = vi.fn(async () => false);
  const api = relay(room, async (a) => {
    actions.push(a);
    return { result: "direct" };
  }, wire);
  expect(await api.telegram(incoming(-500000, "supergroup", "answer", 4, 654))).toBe("denied");
  expect(actions).toEqual(["route"]);
  expect(wire.personal).not.toHaveBeenCalled();
  const post = vi.fn();
  const client = makeGateway({ room, telegram: "fake" }, post);
  expect(await client.group(0, "no general chat")).toEqual({ status: "failed" });
  expect(await client.group(1, "reserved general topic")).toEqual({ status: "failed" });
  expect(fromTelegram(incoming(-500000, "supergroup", "general", 1, 654), room)).toBeNull();
  expect(post).not.toHaveBeenCalled();
});
it("requires MAX webhook authentication and committed storage before HTTP 200", async () => {
  const secret = "synthetic".repeat(4);
  const req = (key: string) =>
    new Request("https://example.invalid/", {
      method: "POST",
      headers: { "content-type": "application/json", "x-max-bot-api-secret": key },
      body: "{}",
    });
  const handler = vi.fn(async () => {
    throw Error("storage");
  });
  expect((await receiveMax(req("wrong"), secret, true, handler)).status).toBe(403);
  expect(handler).not.toHaveBeenCalled();
  expect((await receiveMax(req(secret), secret, true, handler)).status).toBe(503);
  expect((await receiveMax(req(secret), secret, true, async () => {})).status).toBe(200);
});
