// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { webcrypto } from "node:crypto";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import * as capacity from "../../../supabase/functions/_shared/student-capacity-claim";
import * as quota from "../../../supabase/functions/_shared/course-quota-error";
import * as telegram from "../../../supabase/functions/_shared/telegram-html";

// Run the actual Deno entrypoint. Remote imports resolve only to these local
// adapters; the VM has no network, environment, filesystem or delivery client.
const source = readFileSync("supabase/functions/landing-self-enroll/index.ts", "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const student = "10000000-0000-4000-8000-000000000001";
const course = "20000000-0000-4000-8000-000000000002";
const org = "30000000-0000-4000-8000-000000000003";
const email = "qa-student@example.org";
const pdf = "https://example.org/course.pdf";
const pair = { user_id: student, course_id: course };
const auth = "Bearer synthetic-test";
const failure = { data: null, error: { message: "simulated failure" } };
const ok = (data: unknown) => ({ data, error: null });

type Fixture = {
  fields?: Record<string, unknown>[];
  mode?: string; existing?: boolean; enrolled?: boolean; profileError?: boolean;
  role?: "absent" | "error"; actor?: "different" | "error"; archived?: boolean;
  assignment?: "conflict" | "error" | "read-error";
  delivery?: "error" | "negative" | "empty" | "throw" | "skipped";
  claim?: "declined" | "error" | "appeared" | "read-error";
  credentialsError?: boolean;
};

function setup(options: Fixture = {}) {
  let profile = options.existing !== false;
  let assigned = options.enrolled === true;
  let reserved = false;
  const reads: { table: string; filters: Record<string, unknown> }[] = [];
  const insert = vi.fn<(table: string, value: Record<string, unknown>) => void>();
  const unexpected = vi.fn((name: string) => { throw new Error("Unmocked operation: " + name); });
  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    let write = false;
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { filters[key] = value; return query; },
      ilike: (key: string, value: unknown) => { filters["ilike:" + key] = value; return query; },
      insert: (value: Record<string, unknown>) => {
        if (table !== "student_consents" && table !== "enrollments") return unexpected(table);
        write = true;
        insert(table, value);
        return query;
      },
      maybeSingle: async () => {
        if (!write) reads.push({ table, filters });
        switch (table) {
          case "courses": return ok({
            id: course, is_published: true, organization_id: org,
            landing_content: { enrollment: { mode: options.mode ?? "instant", fields: options.fields,
              lead_magnet_url: pdf, lead_magnet_label: "Памятка", send_credentials_email: true, notify_telegram: true } },
          });
          case "organizations": return ok({ name: "QA", telegram_notify_enabled: true, telegram_notify_chat_id: "fake" });
          case "profiles":
            if ("login" in filters) return ok(null);
            if (options.profileError || (reserved && options.claim === "read-error")) return failure;
            return ok(profile ? { user_id: student, organization_id: org, archived_at: options.archived ? "2026-01-01" : null } : null);
          case "user_roles":
            if (options.role === "error") return failure;
            return ok(options.role === "absent" ? null : { role: "student" });
          case "enrollments":
            if (options.assignment === "read-error") return failure;
            if (write) {
              if (options.assignment === "error") return failure;
              assigned = true;
              if (options.assignment === "conflict") return { data: null, error: { code: "23505" } };
            }
            return ok(assigned ? { id: "assignment", ...pair } : null);
          default: return unexpected(table);
        }
      },
    };
    return query;
  };

  const createUser = vi.fn(async () => ok({ user: { id: student } }));
  const getUser = vi.fn(async () => options.actor === "error" ? failure :
    ok({ user: { id: options.actor === "different" ? "another-learner" : student } }));
  const rpc = vi.fn(async (name: string) => {
    if (name === "claim_notification_dedup") {
      reserved = true;
      if (options.claim === "appeared") profile = true;
      return options.claim === "error" ? failure : ok(options.claim !== "declined");
    }
    if (name !== "create_student_profile_with_capacity") return unexpected(name);
    profile = true;
    return ok({ success: true, is_existing: false });
  });
  const invoke = vi.fn(async (name: string) => {
    if (name === "send-credentials" && options.credentialsError) return ok({ success: false });
    if (name === "send-lead-magnet") {
      if (options.delivery === "throw") throw new Error("Simulated missing response");
      if (options.delivery === "error") return { data: { ok: true }, error: failure.error };
      if (options.delivery === "negative") return ok({ ok: false });
      if (options.delivery === "empty") return ok(null);
      if (options.delivery === "skipped") return ok({ ok: true, skipped: true });
    } else if (name !== "send-credentials" && name !== "send-telegram-notification") return unexpected(name);
    return ok({ ok: true, success: true });
  });
  const client = { from, auth: { getUser, admin: { createUser } }, functions: { invoke }, rpc };
  type Handler = (req: Request) => Promise<Response>;
  let handler!: Handler;
  const modules: Record<string, unknown> = {
    "https://deno.land/std@0.168.0/http/server.ts": { serve: (fn: Handler) => { handler = fn; } },
    "https://esm.sh/@supabase/supabase-js@2": { createClient: () => client },
    "../_shared/course-quota-error.ts": quota,
    "../_shared/student-capacity-claim.ts": capacity,
    "../_shared/telegram-html.ts": telegram,
    "../_shared/billing-access.ts": { organizationBillingHoldResponse: async () => null },
    "../_shared/rate-limiter.ts": { checkRateLimit: () => ({ allowed: true }) },
  };
  runInNewContext(compiled, {
    exports: {}, Response, Request, Headers, URL, crypto: webcrypto, TextEncoder,
    require: (id: string) => Object.prototype.hasOwnProperty.call(modules, id) ? modules[id] : unexpected(id),
    Deno: { env: { get: () => "synthetic-only" } }, fetch: () => unexpected("fetch"),
  });

  async function post(token: string | null = auth, payload: Record<string, unknown> = {}) {
    const headers = new Headers({ "content-type": "application/json" });
    if (token) headers.set("authorization", token);
    const response = await handler(new Request("https://example.invalid/self-enroll", {
      method: "POST", headers,
      body: JSON.stringify({ course_id: course, full_name: "Тестовый слушатель", email, consent: true, ...payload }),
    }));
    expect(unexpected).not.toHaveBeenCalled();
    return { status: response.status, body: await response.json() };
  }
  function noSideEffects() {
    expect(insert).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  }
  return { post, noSideEffects, insert, createUser, getUser, rpc, invoke, reads };
}

describe("landing-self-enroll · isolated entrypoint", () => {
  it("uses the instant identity fields even with legacy widget types and still checks required custom fields", async () => {
    const app = setup({ fields: [
      { key: "email", type: "select", required: true }, { key: "name", type: "checkbox" },
      { key: "phone", type: "text", required: true }, { key: "field_4", type: "select", options: ["A"], required: true },
    ] });
    const phone = "+7 000 000 0000";
    expect((await app.post(null, { phone })).status).toBe(400);
    expect((await app.post(null, { extra: { field_4: "A" } })).status).toBe(400);
    expect((await app.post(null, { phone, extra: { field_4: "A" } })).status).toBe(401);
    app.noSideEffects();
  });
  it("denies request-mode self-enrollment before any writes or notifications", async () => {
    const app = setup({ mode: "request", existing: false });
    expect((await app.post(null)).status).toBe(403);
    app.noSideEffects();
  });

  it.each([undefined, null, false, "false", 1])("requires explicit consent, received %s", async consent => {
    const app = setup({ existing: false });
    expect((await app.post(null, { consent })).status).toBe(400);
    app.noSideEffects();
  });

  it("requires sign-in for an existing profile without a user session", async () => {
    const app = setup();
    expect(await app.post(null)).toMatchObject({ status: 401, body: { code: "SIGN_IN_REQUIRED" } });
    app.noSideEffects();
  });

  it("uses a literal case-insensitive email match scoped to the course owner", async () => {
    const app = setup();
    expect((await app.post(null, { email: "QA_Test%100@example.org" })).status).toBe(401);
    expect(app.reads).toContainEqual({ table: "profiles", filters: {
      organization_id: org, "ilike:email": "qa\\_test\\%100@example.org",
    } });
    app.noSideEffects();
  });

  it("does not re-send or re-record an existing assignment", async () => {
    const app = setup({ enrolled: true });
    expect(await app.post()).toMatchObject({ status: 200, body: {
      ok: true, enrolled: false, email_sent: false, lead_magnet: { status: "already_attempted" },
    } });
    app.noSideEffects();
  });

  it.each([
    { actor: "different" }, { actor: "error" }, { role: "absent" }, { role: "error" },
  ] as const)("checks the signed-in identity and its student role before assignment: %o", async options => {
    const app = setup(options);
    const result = await app.post();
    expect(result.status).toBe("actor" in options ? 401 : 403);
    expect(app.getUser).toHaveBeenCalledWith("synthetic-test");
    app.noSideEffects();
  });

  it("never creates a new account following a failed profile lookup", async () => {
    const app = setup({ profileError: true });
    expect(await app.post(null)).toMatchObject({ status: 503, body: { recovery_required: true } });
    app.noSideEffects();
  });

  it("keeps an archived learner blocked", async () => {
    const app = setup({ archived: true });
    expect((await app.post()).status).toBe(403);
    app.noSideEffects();
  });

  it("assigns the authenticated learner once and reports a confirmed acknowledgement", async () => {
    const app = setup();
    expect(await app.post()).toMatchObject({ status: 200, body: {
      ok: true, enrolled: true, created_new: false, lead_magnet: { status: "sent" },
    } });
    expect(app.getUser).toHaveBeenCalledWith("synthetic-test");
    expect(app.reads).toContainEqual({ table: "profiles", filters: { organization_id: org, "ilike:email": email } });
    expect(app.reads).toContainEqual({ table: "user_roles", filters: { user_id: student, role: "student" } });
    expect(app.reads).toContainEqual({ table: "enrollments", filters: pair });
    expect(app.createUser).not.toHaveBeenCalled();
    expect(app.insert).toHaveBeenCalledWith("enrollments", expect.objectContaining(pair));
    expect(app.invoke).toHaveBeenCalledWith("send-lead-magnet", expect.objectContaining({
      body: expect.objectContaining({ email, file_url: pdf }),
    }));
    expect(app.invoke.mock.calls.filter(([name]) => name === "send-lead-magnet")).toHaveLength(1);
    expect(app.invoke.mock.calls.some(([name]) => name === "send-credentials")).toBe(false);
    app.invoke.mockClear();
    expect(await app.post()).toMatchObject({ status: 200, body: { enrolled: false, lead_magnet: { status: "already_attempted" } } });
    expect(app.invoke).not.toHaveBeenCalled();
    expect(app.insert.mock.calls.filter(([table]) => table === "enrollments")).toHaveLength(1);
  });

  it("creates a synthetic learner and confirms the PDF separately from the account", async () => {
    const app = setup({ existing: false });
    const result = await app.post(null);
    expect(result).toMatchObject({ status: 200, body: { ok: true, enrolled: true, created_new: true, lead_magnet: { status: "sent" } } });
    expect(app.createUser).toHaveBeenCalledOnce();
    expect(app.rpc).toHaveBeenNthCalledWith(1, "claim_notification_dedup", {
      _key: expect.stringMatching(/^landing-profile:v1:\d{4}-\d{2}-\d{2}:[a-f0-9]{64}$/),
    });
    expect(app.reads.filter(r => r.table === "profiles" && "ilike:email" in r.filters)).toHaveLength(2);
    expect(app.rpc).toHaveBeenCalledWith("create_student_profile_with_capacity", expect.objectContaining({
      p_organization_id: org, p_user_id: student, p_email: email,
    }));
    expect(app.invoke.mock.calls.map(([name]) => name)).toContain("send-credentials");
    expect(app.invoke.mock.calls.filter(([name]) => name === "send-lead-magnet")).toHaveLength(1);
    expect(result.body).not.toHaveProperty("password");
  });

  it.each(["declined", "error", "appeared", "read-error"] as const)("blocks unconfirmed profile creation on %s", async claim => {
    const app = setup({ existing: false, claim });
    expect(await app.post(null)).toMatchObject({ status: 409, body: { recovery_required: true } });
    expect(app.rpc).toHaveBeenCalledTimes(1);
    expect(app.createUser).not.toHaveBeenCalled();
    expect(app.insert).not.toHaveBeenCalled();
    expect(app.invoke).not.toHaveBeenCalled();
  });

  it("keeps a successful new enrollment separate from two unconfirmed notifications", async () => {
    const app = setup({ existing: false, delivery: "negative", credentialsError: true });
    expect(await app.post(null)).toMatchObject({ status: 200, body: {
      ok: true, created_new: true, enrolled: true, email_sent: false, lead_magnet: { status: "unknown" },
    } });
    app.invoke.mockClear();
    expect(await app.post()).toMatchObject({ status: 200, body: { created_new: false, enrolled: false } });
    expect(app.createUser).toHaveBeenCalledTimes(1);
    expect(app.invoke).not.toHaveBeenCalled();
  });

  it.each(["negative", "error", "empty", "throw", "skipped"] as const)("does not claim delivery on %s and never retries a duplicate", async delivery => {
    const app = setup({ delivery });
    expect(await app.post()).toMatchObject({ status: 200, body: { ok: true, enrolled: true, lead_magnet: { status: "unknown" } } });
    expect(app.invoke.mock.calls.filter(([name]) => name === "send-lead-magnet")).toHaveLength(1);
    app.invoke.mockClear();
    expect(await app.post()).toMatchObject({ status: 200, body: { enrolled: false } });
    expect(app.invoke).not.toHaveBeenCalled();
  });

  it("does not deliver on a confirmed concurrent assignment of the same pair", async () => {
    const app = setup({ assignment: "conflict" });
    expect(await app.post()).toMatchObject({ status: 200, body: { enrolled: false } });
    expect(app.invoke).not.toHaveBeenCalled();
  });

  it.each(["error", "read-error"] as const)("does not send after an assignment %s", async assignment => {
    const app = setup({ assignment });
    expect((await app.post()).body).toMatchObject({ ok: false, enrolled: false });
    expect(app.invoke).not.toHaveBeenCalled();
  });
});
