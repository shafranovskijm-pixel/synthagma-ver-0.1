import assert from "node:assert/strict";
import { test } from "node:test";
import { materialLink, publicHostname } from "../_shared/landing-material.ts";
import { handleMaterialMail } from "./handler.ts";

const input = {
  organization_id: "33333333-3333-4333-8333-333333333333",
  organization_name: "QA <b>Тест</b>", email: "fixture@school.edu",
  file_label: 'Файл <a href="#">', file_url: "https://materials.school.edu/test.pdf?a=1&b=2",
};
const sender = "synthetic-only";
const origin = "https://unit-test.supabase.co";
function scenario(send = async () => true) {
  const calls: { to: string; subject: string; html: string }[] = [];
  const submit = (body: unknown, key = sender) => handleMaterialMail(new Request("https://stub.invalid/mail", {
    method: "POST", headers: { authorization: "Bearer " + key }, body: JSON.stringify(body),
  }), { origin, service: sender, materialLink, publicHostname, send: async data => { calls.push(data); return send(); } });
  return { calls, submit };
}

test("only internal callers with a public configured file can reach the mock mailer", async () => {
  const qa = scenario();
  assert.equal((await qa.submit(input, "unrelated")).status, 401);
  for (const patch of [
    { organization_id: null }, { email: "student@student.local" }, { email: "test@example.org" },
    { file_url: "javascript:void(0)" }, { file_url: "https://localhost/d" },
    { file_url: origin + "/storage/v1/object/public/course-files/lead-magnets/other/doc.pdf" },
  ]) assert.equal((await qa.submit({ ...input, ...patch })).status, 400);
  assert.equal(qa.calls.length, 0);
});

test("one explicit success, escaped text, only public links", async () => {
  const qa = scenario();
  assert.deepEqual(await (await qa.submit(input)).json(), { ok: true });
  assert.equal(qa.calls.length, 1);
  assert.equal(qa.calls[0].to, input.email);
  assert.ok(qa.calls[0].html.includes("a=1&amp;b=2"));
  assert.ok(!qa.calls[0].html.includes("<b>"));
  assert.ok(qa.calls[0].html.includes("&lt;a href="));
});

test("relay errors do not claim success or retry", async () => {
  for (const send of [async () => false, async () => { throw new Error("transport"); }]) {
    const qa = scenario(send);
    assert.deepEqual(await (await qa.submit(input)).json(), { ok: false });
    assert.equal(qa.calls.length, 1);
  }
});
