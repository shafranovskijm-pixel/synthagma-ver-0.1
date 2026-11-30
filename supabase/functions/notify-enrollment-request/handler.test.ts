import assert from "node:assert/strict";
import { test } from "node:test";
import { createEnrollmentRequestHandler, enrollmentDeliveryClaimKey, type EnrollmentNotificationDeps, type EnrollmentNotificationStore, type PendingEnrollmentRequest, type NotificationCourse } from "./handler.ts";

const ACTOR = "11111111-1111-4111-8111-111111111111";
const COURSE = "22222222-2222-4222-8222-222222222222";
const ORG = "33333333-3333-4333-8333-333333333333";
const REQUEST = "44444444-4444-4444-8444-444444444444";
const FOREIGN = "55555555-5555-4555-8555-555555555555";
const PRICE_KEY = "_sintagma_course_pricing";
const CONTACT_KEY = "_sintagma_course_contact";
function setup() {
  const requests = { value: { id: REQUEST, course_id: COURSE, user_id: ACTOR, status: "pending", extra_fields: {} } as PendingEnrollmentRequest | null };
  const course = { id: COURSE, organization_id: ORG, title: "3D и ЧПУ", price: 6000, is_published: true,
    landing_content: { pricing: { tiers: [{ name: "Тариф", price: 6000 }, { name: "Тариф", price: 0 }, { name: "Тариф", price: 60000 }] } } } as NotificationCourse;
  const organization = { id: ORG, email: "owner@example.ru", telegram_notify_enabled: true, telegram_notify_chat_id: "-100123" };
  const profile = { full_name: "Имя из профиля", email: "student@example.ru", contact_email: null, phone: "+79990000000" };
  const events: Array<{ kind: string; value: unknown }> = [];
  const claims = new Set<string>();
  const store: EnrollmentNotificationStore = {
    pendingRequest: async (actor, courseId, requestId) => { events.push({ kind: "read_request", value: { actor, courseId, requestId } }); return requests.value; },
    course: async () => course, profile: async () => profile, organization: async () => organization,
    claim: async key => { events.push({ kind: "claim", value: key }); if (claims.has(key)) return false; claims.add(key); return true; },
    chat: async value => { events.push({ kind: "chat", value }); },
    platform: async value => { events.push({ kind: "platform", value }); },
    email: async value => { events.push({ kind: "email", value }); return { ok: true }; },
    telegram: async value => { events.push({ kind: "telegram", value }); return { success: true }; },
  };
  let connections = 0;
  const deps: EnrollmentNotificationDeps = { authorize: async () => ({ id: ACTOR, email: "auth@example.ru" }), connect: () => { connections++; return store; }, organizationUrl: "https://синтагма.рф/organization" };
  const invoke = (body: unknown = { course_id: COURSE }, method = "POST") => createEnrollmentRequestHandler(deps)(new Request("https://example.test/notify", { method, ...(method === "POST" ? { body: JSON.stringify(body) } : {}) }));
  const written = (kind: string) => events.filter(event => event.kind === kind);
  const intent = (tier_index: number, price: number, name = "Тариф") => { requests.value!.extra_fields = { [PRICE_KEY]: { v: 1, tier_index, name, price, currency: "RUB" } }; };
  return { requests, course, organization, profile, store, deps, invoke, written, intent, events, claims, connections: () => connections };
}

test("OPTIONS and unsupported methods perform no auth, service reads or sends", async () => {
  const f = setup(); f.deps.authorize = async () => { throw new Error("must not authorize"); };
  assert.equal((await f.invoke({}, "OPTIONS")).status, 200);
  assert.equal((await f.invoke({}, "GET")).status, 405);
  assert.equal(f.connections(), 0); assert.deepEqual(f.events, []);
});
test("unverified actor and billing denial stop before service client creation", async () => {
  for (const status of [401, 403, 503]) {
    const f = setup(); f.deps.authorize = async () => new Response("denied", { status });
    assert.equal((await f.invoke()).status, status); assert.equal(f.connections(), 0); assert.equal(f.events.length, 0);
  }
});
test("invalid actor or input cannot connect to a service store", async () => {
  const a = setup(); a.deps.authorize = async () => ({ id: "not-a-user" });
  assert.equal((await a.invoke()).status, 401); assert.equal(a.connections(), 0);
  const b = setup(); assert.equal((await b.invoke({ course_id: "bad" })).status, 400); assert.equal(b.connections(), 0);
  assert.equal((await b.invoke({ course_id: COURSE, request_id: "bad" })).status, 400);
});
test("no genuine saved pending request means no notification or delivery claim", async () => {
  const f = setup(); f.requests.value = null;
  const response = await f.invoke(); assert.equal(response.status, 404); assert.equal((await response.json()).error, "pending_request_not_found");
  assert.deepEqual(f.events.map(event => event.kind), ["read_request"]);
});
test("foreign request user/course/id and resolved status are rejected", async () => {
  for (const patch of [{ user_id: FOREIGN }, { course_id: FOREIGN }, { id: FOREIGN }, { status: "approved" }, { status: "rejected" }]) {
    const f = setup(); Object.assign(f.requests.value!, patch);
    assert.equal((await f.invoke({ course_id: COURSE, request_id: REQUEST })).status, 404);
    assert.equal(f.written("claim").length, 0); assert.equal(f.written("email").length, 0);
  }
});
test("explicit and legacy request selectors use verified actor and original course", async () => {
  for (const request_id of [undefined, REQUEST]) {
    const f = setup(); assert.equal((await f.invoke({ course_id: COURSE, ...(request_id ? { request_id } : {}) })).status, 200);
    assert.deepEqual(f.written("read_request")[0].value, { actor: ACTOR, courseId: COURSE, requestId: request_id });
  }
});
test("unpublished or mismatched server course is not a notification target", async () => {
  for (const patch of [{ id: FOREIGN }, { is_published: false }, { organization_id: "missing" }]) {
    const f = setup(); Object.assign(f.course, patch);
    assert.equal((await f.invoke()).status, 404); assert.equal(f.written("claim").length, 0);
  }
});
test("legacy saved request keeps server course quote and ignores provided name", async () => {
  const f = setup(); const result = await (await f.invoke({ course_id: COURSE, student_name: "attacker", price: 1 })).json();
  assert.equal(result.success, true); assert.equal(result.request_saved, true); assert.equal(result.request_id, REQUEST);
  assert.equal(result.channels.email.status, "sent"); assert.equal(result.notification_warning, false);
  const email = f.written("email")[0].value as { html: string };
  assert.match(email.html, /6\s*000 ₽/); assert.match(email.html, /Имя из профиля/); assert.doesNotMatch(email.html, /attacker/);
});
test("all three server tariffs including zero remain distinct inquiry choices", async () => {
  for (const [index, price] of [[0, 6000], [1, 0], [2, 60000]]) {
    const f = setup(); f.intent(index, price);
    const result = await (await f.invoke()).json(); assert.equal(result.success, true);
    const email = f.written("email")[0].value as { html: string };
    assert.match(email.html, new RegExp(`Тариф ${index + 1} —`));
    if (price === 0) assert.match(email.html, /Бесплатно/); else assert.match(email.html, new RegExp(price === 6000 ? "6\\s*000 ₽" : "60\\s*000 ₽"));
    assert.match(email.html, /не подтверждает оплату и не открывает доступ/);
    assert.deepEqual(f.events.filter(e => !["claim", "read_request"].includes(e.kind)).map(e => e.kind), ["chat", "platform", "email", "telegram"]);
  }
});
test("invalid/tampered stored tariff snapshots fail before claims and sends", async () => {
  const changes: Record<string, unknown>[] = [{ tier_index: -1 }, { tier_index: 3 }, { tier_index: 50 }, { tier_index: 1.5 }, { price: 1 }, { name: "Скидка" }, { currency: "USD" }, { v: 2 }, { name: "<script>" }];
  for (const patch of changes) {
    const f = setup(); f.intent(2, 60000);
    Object.assign((f.requests.value!.extra_fields as Record<string, any>)[PRICE_KEY], patch);
    const response = await f.invoke(); const result = await response.json();
    assert.equal(response.status, 400); assert.equal(result.error, "invalid_pricing_snapshot"); assert.equal(result.request_saved, true);
    assert.equal(f.written("claim").length, 0); assert.equal(f.written("email").length, 0);
  }
});
test("changed current server tier rejects stale snapshot rather than sending false quote", async () => {
  const f = setup(); f.intent(2, 60000); (f.course.landing_content as any).pricing.tiers[2].price = 65000;
  assert.equal((await f.invoke()).status, 400); assert.equal(f.written("claim").length, 0);
});
test("validated saved contact appears in all outbound content but never routes delivery", async () => {
  const f = setup(); f.requests.value!.extra_fields = { [CONTACT_KEY]: { v: 1, name: " Олег & ученик ", email: " requested@example.ru ", phone: " +79991234567 " }, recipient: "evil@example.ru" };
  const result = await (await f.invoke({ course_id: COURSE, to: "evil@example.ru", recipient: "evil@example.ru", organization_id: FOREIGN })).json();
  assert.equal(result.success, true);
  const email = f.written("email")[0].value as { to: string; html: string }; assert.equal(email.to, "owner@example.ru");
  assert.match(email.html, /Олег &amp; ученик/); assert.match(email.html, /requested@example.ru/); assert.match(email.html, /\+79991234567/); assert.doesNotMatch(email.html, /evil@example.ru/);
  assert.match((f.written("chat")[0].value as any).content, /requested@example.ru/);
  assert.match((f.written("telegram")[0].value as any).message, /Олег &amp; ученик/);
});
test("stored contact snapshot rejects unsafe delimiters, controls and excessive text", async () => {
  for (const patch of [{ name: "<img>" }, { email: "x\r\nBcc:evil@example.ru" }, { phone: "0".repeat(81) }, { v: 2 }]) {
    const f = setup(); f.requests.value!.extra_fields = { [CONTACT_KEY]: { v: 1, name: "Олег", email: "student@example.ru", phone: "123", ...patch } };
    const response = await f.invoke(); assert.equal(response.status, 400); assert.equal((await response.json()).error, "invalid_contact_snapshot"); assert.equal(f.written("claim").length, 0);
  }
});
test("server profile and title HTML are escaped in email and Telegram", async () => {
  const f = setup(); f.profile.full_name = '<img src=x onerror="alert(1)">'; f.course.title = 'Курс <b> & "тест"';
  await f.invoke(); const email = f.written("email")[0].value as any;
  assert.doesNotMatch(email.html, /<img|<b>/); assert.match(email.html, /&lt;img/); assert.match(email.html, /&amp;/);
  const telegram = f.written("telegram")[0].value as any; assert.doesNotMatch(telegram.message, /<img/); assert.match(telegram.message, /&lt;img/);
});
test("request/channel/recipient dedup is persistent across new handler instances", async () => {
  const f = setup(); const first = await (await f.invoke()).json(); const second = await (await f.invoke()).json();
  for (const channel of ["chat", "platform", "email", "telegram"]) {
    assert.equal(first.channels[channel].status, "sent"); assert.equal(second.channels[channel].status, "already_attempted"); assert.equal(f.written(channel).length, 1);
  }
  assert.equal(second.notification_warning, true); assert.equal(f.claims.size, 4);
});
test("concurrent duplicate invokes still send each channel at most once", async () => {
  const f = setup(); await Promise.all([f.invoke(), f.invoke(), f.invoke()]);
  for (const kind of ["chat", "platform", "email", "telegram"]) assert.equal(f.written(kind).length, 1);
  assert.equal(f.claims.size, 4);
});
test("RPC failure or nonboolean result fails closed without any delivery", async () => {
  for (const claim of [async () => { throw new Error("secret db URL"); }, async () => null, async () => "true"]) {
    const f = setup(); f.store.claim = claim;
    const response = await f.invoke(); const result = await response.json();
    assert.equal(result.request_saved, true); assert.equal(result.success, true); assert.equal(result.notification_warning, true);
    for (const channel of ["chat", "platform", "email", "telegram"]) { assert.equal(result.channels[channel].status, "failed"); assert.equal(f.written(channel).length, 0); }
    assert.doesNotMatch(JSON.stringify(result), /secret/);
  }
});
test("SMTP failure remains unknown and its claim prevents automatic resend", async () => {
  const f = setup(); f.store.email = async value => { f.events.push({ kind: "email", value }); return { ok: false }; };
  const first = await (await f.invoke()).json(); assert.equal(first.channels.email.status, "unknown"); assert.equal(first.notification_warning, true);
  const second = await (await f.invoke()).json(); assert.equal(second.channels.email.status, "already_attempted"); assert.equal(f.written("email").length, 1);
});
test("throw after SMTP begins stays unknown without leaking details", async () => {
  const f = setup(); f.store.email = async () => { throw new Error("smtp://user:password@host"); };
  const result = await (await f.invoke()).json(); assert.equal(result.channels.email.status, "unknown"); assert.doesNotMatch(JSON.stringify(result), /password|smtp:\/\//);
  assert.equal((await (await f.invoke()).json()).channels.email.status, "already_attempted");
});
test("Telegram uncertain response is not called delivered and is not retried", async () => {
  const f = setup(); f.store.telegram = async value => { f.events.push({ kind: "telegram", value }); return { success: false }; };
  assert.equal((await (await f.invoke()).json()).channels.telegram.status, "unknown");
  assert.equal((await (await f.invoke()).json()).channels.telegram.status, "already_attempted"); assert.equal(f.written("telegram").length, 1);
});
test("failed internal channel does not prevent independent email or Telegram attempt", async () => {
  const f = setup(); f.store.chat = async () => { throw new Error("insert response lost"); };
  const result = await (await f.invoke()).json(); assert.equal(result.channels.chat.status, "unknown"); assert.equal(result.channels.platform.status, "sent"); assert.equal(result.channels.email.status, "sent"); assert.equal(result.channels.telegram.status, "sent");
});
test("missing organization mailbox and disabled Telegram do not trigger fallback destinations", async () => {
  const f = setup(); f.organization.email = ""; f.organization.telegram_notify_enabled = false;
  const result = await (await f.invoke({ course_id: COURSE, email: "other@example.ru" })).json();
  assert.equal(result.channels.email.status, "not_configured"); assert.equal(result.channels.telegram.status, "not_configured"); assert.equal(result.notification_warning, true);
  assert.equal(f.written("email").length, 0); assert.equal(f.written("telegram").length, 0); assert.equal(f.claims.size, 2);
});
test("invalid server mailbox including header injection is never delivered", async () => {
  for (const email of ["owner@example.ru\r\nBcc:evil@example.ru", "dummy@student.local", "a@b.ru,c@d.ru"]) {
    const f = setup(); f.organization.email = email;
    const result = await (await f.invoke()).json(); assert.equal(result.channels.email.status, "not_configured"); assert.equal(f.written("email").length, 0);
  }
});
test("claim key is channel-specific and hashes recipients rather than storing contact data", async () => {
  const a = await enrollmentDeliveryClaimKey(REQUEST, "email", "owner@example.ru");
  assert.match(a, new RegExp(`^enrollment-request-notify:v1:${REQUEST}:email:[0-9a-f]{64}$`)); assert.doesNotMatch(a, /owner|@/);
  assert.notEqual(a, await enrollmentDeliveryClaimKey(REQUEST, "telegram", "owner@example.ru"));
});
