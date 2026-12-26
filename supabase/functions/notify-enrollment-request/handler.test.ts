import assert from "node:assert/strict";
import { test } from "node:test";
import { createEnrollmentRequestHandler, enrollmentDeliveryClaimKey, type EnrollmentNotificationDeps, type DeliverySettings, type EnrollmentNotificationStore, type PendingEnrollmentRequest, type NotificationCourse } from "./handler.ts";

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
  const dispatches = new Set<string>();
  let config: DeliverySettings | null = null;
  const store: EnrollmentNotificationStore = {
    settings: async () => config,
    saveSettings: async row => { config = row; return row; },
    reserve: async id => { if (dispatches.has(id)) return false; dispatches.add(id); return true; },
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

const preferences = { action: "settings_set", organization_id: ORG, platform_enabled: true, email_enabled: true, recipient_email: "qa@example.org" };
function manager() {
  const f = setup();
  f.deps.authorize = async () => ({ id: ACTOR, canManage: async id => id === ORG });
  return f;
}
test("unauthorized settings read and write, foreign organization, mixed delivery payload", async () => {
  for (const action of ["settings_get", "settings_set"]) {
    const f = setup();
    const payload = action === "settings_get" ? { action, organization_id: ORG } : preferences;
    assert.equal((await f.invoke(payload)).status, 403);
    assert.equal(f.connections(), 0);
    const g = manager();
    assert.equal((await g.invoke({ ...payload, organization_id: FOREIGN })).status, 403);
    assert.equal((await g.invoke({ ...payload, course_id: COURSE })).status, 400);
    assert.equal(g.connections(), 0);
  }
});
test("old defaults survive, read/write does not dispatch or change the login", async () => {
  const f = manager();
  const get = { action: "settings_get", organization_id: ORG };
  const first = (await (await f.invoke(get)).json()).settings;
  assert.deepEqual(first, { organization_id: ORG, platform_enabled: true, email_enabled: true, default_email: f.organization.email, recipient_email: null });
  const saved = (await (await f.invoke(preferences)).json()).settings;
  assert.equal(saved.recipient_email, "qa@example.org");
  assert.deepEqual((await (await f.invoke(get)).json()).settings, saved);
  assert.equal(f.organization.email, "owner@example.ru");
  assert.equal(f.events.length, 0);
});
test("settings reject injection, missing mailbox, synthetic mailbox, multiple addresses and malformed switches", async () => {
  const f = manager(); f.organization.email = "";
  for (const recipient_email of ["test@student.local", "a@b.ru\r\nBcc: extra@b.ru", "a@b.ru,c@d.ru", null, 12, {}, ""]) {
    assert.equal((await f.invoke({ ...preferences, recipient_email })).status, 400);
  }
  assert.equal((await f.invoke({ ...preferences, email_enabled: "false" })).status, 400);
  assert.equal((await f.invoke({ ...preferences, email_enabled: false, recipient_email: null })).status, 200);
  assert.equal(f.events.length, 0);
});
test("channel choices apply independently, chat and Telegram survive and a replay after editing settings is inert", async () => {
  for (const email_enabled of [false, true]) for (const platform_enabled of [false, true]) {
    const f = manager();
    assert.equal((await f.invoke({ ...preferences, email_enabled, platform_enabled })).status, 200);
    const result = await (await f.invoke({ course_id: COURSE, recipient_email: "attacker@example.org" })).json();
    assert.equal(result.notification_warning, false);
    assert.equal(result.channels.email.status, email_enabled ? "sent" : "disabled");
    assert.equal(result.channels.platform.status, platform_enabled ? "sent" : "disabled");
    assert.doesNotMatch(JSON.stringify(result), /@/);
    assert.equal((await f.invoke({ ...preferences, recipient_email: "second@example.org" })).status, 200);
    await f.invoke();
    assert.equal(f.written("platform").length, Number(platform_enabled));
    assert.equal(f.written("email").length, Number(email_enabled));
    assert.equal(f.written("chat").length, 1); assert.equal(f.written("telegram").length, 1);
    if (email_enabled) {
      const mail = f.written("email")[0].value as { to: string; html: string };
      assert.equal(mail.to, "qa@example.org");
      assert.match(mail.html, new RegExp("courseId=" + COURSE + "&amp;courseSection=requests"));
    }
  }
});
test("cannot route to a fallback when preferences could not be verified", async () => {
  const f = setup(); f.store.settings = async () => { throw new Error("unavailable"); };
  const result = await (await f.invoke()).json();
  assert.equal(result.notification_warning, true);
  assert.equal(f.written("email").length + f.written("platform").length, 0);
  assert.equal(f.written("chat").length, 1); assert.equal(f.written("telegram").length, 1);
});
test("pre-existing dispatch and ambiguous reservations do not produce a new delivery", async () => {
  const f = setup(); f.store.reserve = async () => false;
  assert.equal((await (await f.invoke()).json()).channels.email.status, "already_attempted");
  f.store.reserve = async () => { throw new Error("secret"); };
  assert.equal((await f.invoke()).status, 503);
  assert.equal(f.written("claim").length, 0); assert.equal(f.written("email").length, 0);
});

const saved = { course_id: COURSE, request_id: REQUEST };
const verified = { id: ACTOR, email: "applicant@example.ru", emailConfirmedAt: "2020-01-02T03:04:05Z" };
const materialKey = "enrollment-request-material:v1:" + REQUEST;
const publicFile = "https://files.example.ru/docs/intro.pdf?section=1&lang=ru";
const storage = "https://currentproject.supabase.co";
const objectPath = "/object/public/course-files/lead-magnets/" + ORG + "/123-intro.pdf";
const publicStorage = storage + "/storage/v1" + objectPath;
const publicProxy = "https://api.xn--80aaiswd0ak.xn--p1ai/sb-storage" + objectPath;

function withMaterial(url = publicFile, mode = "request") {
  const f = setup();
  f.requests.value!.created_at = new Date(Date.now() - 1000).toISOString();
  f.requests.value!.resolved_at = null;
  f.requests.value!.extra_fields = { [CONTACT_KEY]: { v: 1, name: "Из формы", phone: "777", email: "contact@example.ru" } };
  f.course.landing_content = { enrollment: { mode, lead_magnet_url: url, lead_magnet_label: "Памятка & инструкция" } };
  f.deps.storageOrigin = storage;
  f.deps.authorize = async () => verified;
  const emails = () => f.written("email").map(e => e.value as { to: string; subject: string; html: string });
  return { ...f, emails, materials: () => emails().filter(item => item.to === verified.email) };
}

test("a fresh saved landing request sends the server link only to its confirmed owner, without enrolling", async () => {
  const f = withMaterial();
  f.course.title = "Пример <b> & проверка";
  const response = await f.invoke({ ...saved, email: "other@example.ru", file_url: "https://forged.example.ru",
    email_confirmed_at: "2020-01-01", file_label: "fake", to: "other@example.ru" });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.request_saved, true);
  assert.equal(result.notification_warning, false);
  assert.deepEqual(result.lead_magnet, { status: "sent" });
  assert.deepEqual(Object.keys(result.channels).sort(), ["chat", "email", "platform", "telegram"]);
  assert.doesNotMatch(JSON.stringify(result), /@|https?:|example\.ru|Памятка/);
  assert.equal(f.requests.value!.status, "pending");
  assert.deepEqual(f.emails().map(m => m.to), ["owner@example.ru", verified.email]);
  const [message] = f.materials();
  assert.match(message.html, /Пример &lt;b&gt; &amp; проверка/);
  assert.match(message.html, /Памятка &amp; инструкция/);
  assert.ok(message.html.includes('href="https://files.example.ru/docs/intro.pdf?section=1&amp;lang=ru"'));
  assert.match(message.html, /не подтверждает зачисление или оплату/);
  assert.doesNotMatch(message.html, /forged|fake|777|@|organization|пароль/i);
  assert.equal(f.claims.has(materialKey), true);
  assert.equal(f.claims.size, 5);
  assert.ok(f.events.findIndex(e => e.value === materialKey) < f.events.findIndex(e => e.value === message));
});

test("both manager switches and Telegram can be off without disabling the applicant's material", async () => {
  const f = withMaterial();
  f.organization.telegram_notify_enabled = false;
  f.store.settings = async () => ({ organization_id: ORG, email_enabled: false, platform_enabled: false, recipient_email: null });
  const result = await (await f.invoke(saved)).json();
  assert.equal(result.channels.email.status, "disabled");
  assert.equal(result.channels.platform.status, "disabled");
  assert.equal(result.channels.telegram.status, "not_configured");
  assert.equal(result.channels.chat.status, "sent");
  assert.equal(result.notification_warning, false);
  assert.equal(result.lead_magnet.status, "sent");
  assert.deepEqual(f.emails().map(m => m.to), [verified.email]);
  assert.equal(f.written("telegram").length + f.written("platform").length, 0);
});

test("unavailable manager preferences do not route manager messages to the applicant", async () => {
  const f = withMaterial();
  f.store.settings = async () => { throw Error("unavailable"); };
  const result = await (await f.invoke(saved)).json();
  assert.equal(result.notification_warning, true);
  assert.equal(result.lead_magnet.status, "sent");
  assert.equal(f.emails().length, 1);
  assert.doesNotMatch(f.materials()[0].html, /организац|заявки на курс|contact@|777/);
});

test("legacy selectors, empty settings, instant and payment do not send a request material", async () => {
  for (const [mode, url, explicit] of [
    ["request", publicFile, false], ["request", "", true], ["instant", publicFile, true], ["payment", publicFile, true],
  ] as const) {
    const f = withMaterial(url, mode);
    const result = await (await f.invoke(explicit ? saved : { course_id: COURSE })).json();
    assert.equal(result.lead_magnet.status, "not_configured");
    assert.equal(f.claims.has(materialKey), false);
    assert.deepEqual(f.emails().map(m => m.to), ["owner@example.ru"]);
  }
});

test("a missing, stale, future or resolved row never produces a new material", async () => {
  for (const patch of [
    { created_at: undefined }, { created_at: "invalid" }, { created_at: new Date(Date.now() - 901_000).toISOString() },
    { created_at: new Date(Date.now() + 60_000).toISOString() }, { resolved_at: new Date().toISOString() },
  ]) {
    const f = withMaterial();
    Object.assign(f.requests.value!, patch);
    const result = await (await f.invoke(saved)).json();
    assert.equal(result.lead_magnet.status, "failed");
    assert.equal(f.claims.has(materialKey), false);
    assert.equal(f.materials().length, 0);
  }
  const f = withMaterial();
  f.requests.value = null;
  assert.equal((await f.invoke(saved)).status, 404);
  assert.equal(f.emails().length, 0);
});

test("rechecks the pending owner after the centre is notified and before reserving material", async () => {
  for (const patch of [{ user_id: FOREIGN }, { course_id: FOREIGN }, { status: "approved" }, { id: FOREIGN }]) {
    const f = withMaterial();
    f.store.telegram = async () => {
      f.requests.value = { ...f.requests.value!, ...patch };
      return { success: true };
    };
    const result = await (await f.invoke(saved)).json();
    assert.equal(result.notification_warning, false);
    assert.equal(result.lead_magnet.status, "failed");
    assert.equal(f.claims.has(materialKey), false);
    assert.equal(f.materials().length, 0);
  }
});

test("requires an Auth-confirmed, deliverable email even if the form and profile contain another mailbox", async () => {
  for (const patch of [
    { email: null }, { emailConfirmedAt: null }, { emailConfirmedAt: "invalid" }, { email: "qa@student.local" },
    { email: "qa@sales.sintagma.local" }, { email: "qa@example.com" }, { email: "qa@dev.example.invalid" },
    { email: "qa@example.test" }, { email: "qa@intranet.localhost" }, { email: "qa@127.0.0.1" },
    { email: "qa@example.ru\r\nBcc: other@example.ru" }, { email: "a@example.ru,b@example.ru" },
  ]) {
    const f = withMaterial();
    f.deps.authorize = async () => ({ ...verified, ...patch });
    const result = await (await f.invoke({ ...saved, email: verified.email, emailConfirmedAt: verified.emailConfirmedAt })).json();
    assert.equal(result.notification_warning, false);
    assert.deepEqual(result.lead_magnet, { status: "unverified_email", material_url: publicFile });
    assert.equal(f.claims.has(materialKey), false);
    assert.deepEqual(f.emails().map(m => m.to), ["owner@example.ru"]);
  }
});

test("the public fallback is scoped to the authenticated fresh owner and never exposed in other replies", async () => {
  const setupLocal = (url = publicStorage) => {
    const f = withMaterial(url);
    f.deps.authorize = async () => ({ ...verified, email: "qa@student.local" });
    return f;
  };
  const f = setupLocal();
  const response = await f.invoke({ ...saved, material_url: "https://forged.example.ru" });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual((await response.json()).lead_magnet, { status: "unverified_email", material_url: publicProxy });
  assert.deepEqual((await (await f.invoke(saved)).json()).lead_magnet, { status: "already_attempted" });
  assert.doesNotMatch(JSON.stringify(f.events), /lead-magnets|forged\.example/);
  for (const bad of [publicStorage.replace(ORG, FOREIGN), publicStorage.replace("/public/", "/sign/") + "?token=secret"]) {
    const denied = setupLocal(bad);
    assert.deepEqual((await (await denied.invoke(saved)).json()).lead_magnet, { status: "failed" });
  }
  for (const patch of [{ user_id: FOREIGN }, { status: "approved" }, { id: FOREIGN }, { course_id: FOREIGN }]) {
    const changed = setupLocal();
    changed.store.telegram = async () => {
      changed.requests.value = { ...changed.requests.value!, ...patch };
      return { success: true };
    };
    assert.deepEqual((await (await changed.invoke(saved)).json()).lead_magnet, { status: "failed" });
    assert.deepEqual(changed.emails().map(m => m.to), ["owner@example.ru"]);
  }
  const stale = setupLocal();
  stale.requests.value!.created_at = new Date(Date.now() - 901_000).toISOString();
  assert.deepEqual((await (await stale.invoke(saved)).json()).lead_magnet, { status: "failed" });
});

test("the current project's own public lead-magnets object uses the platform's public storage route", async () => {
  for (const url of [publicStorage, publicProxy]) {
    const f = withMaterial(url);
    assert.equal((await (await f.invoke(saved)).json()).lead_magnet.status, "sent");
    assert.ok(f.materials()[0].html.includes('href="' + publicProxy + '"'));
  }
});

test("rejects private, foreign, internal, relative and malformed links without affecting the centre", async () => {
  for (const url of [
    "javascript:alert(1)", "data:text/html,hi", "http://files.example.ru", "//files.example.ru", "/relative",
    "https://login:password@files.example.ru", "https://@files.example.ru", "https://internal", "https://host.local",
    "https://127.0.0.1", "https://[::1]/file", "https://intranet.internal/abc", "https://files.example.ru/?access_token=secret",
    "https://files.example.ru/\r\ninvalid", publicStorage.replace(ORG, FOREIGN), publicProxy.replace(ORG, FOREIGN),
    publicStorage.replace("currentproject", "otherproject"), publicStorage.replace("public", "authenticated"),
    publicStorage.replace("public", "sign") + "?token=secret", publicStorage.replace("123-intro", "%2e%2e%2fother"),
    publicStorage.replace("lead-magnets", "lessons"), publicStorage.replace("/123-intro", "/extra/../123-intro"),
    publicStorage.replace(".pdf", ".html"), publicStorage + "?download=other", publicProxy + "#query",
  ]) {
    const f = withMaterial(url);
    const result = await (await f.invoke(saved)).json();
    assert.equal(result.lead_magnet.status, "failed", url);
    assert.equal(result.notification_warning, false);
    assert.equal(f.claims.has(materialKey), false);
    assert.equal(f.materials().length, 0);
    assert.doesNotMatch(JSON.stringify(result), /https?:|secret|password/);
  }
});

test("a previous dispatch or concurrent caller cannot send the gift twice, even after an address change", async () => {
  const prior = withMaterial();
  prior.store.reserve = async () => false;
  assert.equal((await (await prior.invoke(saved)).json()).lead_magnet.status, "already_attempted");
  assert.equal(prior.emails().length, 0);
  const f = withMaterial();
  const results = await Promise.all([f.invoke(saved), f.invoke(saved), f.invoke(saved)]);
  assert.deepEqual((await Promise.all(results.map(async r => (await r.json()).lead_magnet.status))).sort(),
    ["already_attempted", "already_attempted", "sent"]);
  f.deps.authorize = async () => ({ ...verified, email: "second@example.ru" });
  await f.invoke(saved);
  assert.deepEqual(f.emails().map(m => m.to), ["owner@example.ru", verified.email]);
});

test("only a positive material claim allows SMTP; a lost SMTP response stays unknown without retry", async () => {
  for (const claim of [false, null, "true", true]) {
    const f = withMaterial();
    const original = f.store.claim;
    f.store.claim = key => key === materialKey ? Promise.resolve(claim) : original(key);
    const email = f.store.email;
    let attempts = 0;
    f.store.email = async message => {
      if (message.to !== verified.email) return email(message);
      attempts++;
      throw new Error("sensitive transport details");
    };
    const result = await (await f.invoke(saved)).json();
    assert.equal(result.notification_warning, false);
    assert.equal(result.lead_magnet.status, claim === true ? "unknown" : claim === false ? "already_attempted" : "failed");
    assert.doesNotMatch(JSON.stringify(result), /sensitive|@/);
    await f.invoke(saved);
    assert.equal(attempts, Number(claim === true));
  }
});
