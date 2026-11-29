import { beforeEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: transport.rpc } }));
import { getRtnAttempt } from "./rostechnadzor";

const original = "Какое требование к эксплуатации сооруж-ений указано неверно?";
const corrected = "Какое требование к эксплуатации сооружений указано неверно?";
function response(question: Record<string, unknown>) {
  return { data: { attempt_id: "attempt-old", release_id: "release-pinned", status: "active", questions: [{
    id: "source-q211", number: 211, text: original,
    options: [{ id: "a", text: "Первый вариант" }, { id: "b", text: "Второй вариант" }], ...question,
  }] }, error: null };
}

beforeEach(() => vi.resetAllMocks());

describe("reviewed display and separate training context at the attempt boundary", () => {
  it("preserves a legacy attempt with no display correction exactly", async () => {
    const raw = response({}); transport.rpc.mockResolvedValue(raw);
    const loaded = await getRtnAttempt("attempt-old");
    expect(loaded).toEqual(raw.data);
    expect(loaded.questions[0]).not.toHaveProperty("reviewed_display_text");
    expect(loaded.questions[0].text).toBe(original);
  });

  it("retains canonical text and the separately reviewed display without changing IDs or choices", async () => {
    const raw = response({ reviewed_display_text: corrected, expected_correct_count: 2, options_origin: "authorial_training" });
    transport.rpc.mockResolvedValue(raw);
    const loaded = await getRtnAttempt("attempt-old");
    expect(loaded).toEqual(raw.data);
    expect(loaded.questions[0]).toMatchObject({ id: "source-q211", text: original, reviewed_display_text: corrected, expected_correct_count: 2 });
    expect(loaded.questions[0].options).toEqual(raw.data.questions[0].options);
  });

  it("retains an explicit context independently of an OCR display correction", async () => {
    const raw = response({ training_context: "Проведение экспертизы промышленной безопасности" });
    transport.rpc.mockResolvedValue(raw);
    const loaded = await getRtnAttempt("attempt-old");
    expect(loaded.questions[0]).toMatchObject({ text: original, training_context: "Проведение экспертизы промышленной безопасности" });
    expect(loaded.questions[0]).not.toHaveProperty("reviewed_display_text");
    expect(loaded).toEqual(raw.data);
  });

  it("preserves two independent annotations without replacing canonical text", async () => {
    const raw = response({ reviewed_display_text: corrected, training_context: "Учебное уточнение вида деятельности" });
    transport.rpc.mockResolvedValue(raw);
    expect(await getRtnAttempt("attempt-old")).toEqual(raw.data);
  });

  it.each([
    ["null", null], ["boolean", false], ["number", 3], ["object", {}], ["array", []],
    ["empty", ""], ["blank", "   "], ["overlong", "a".repeat(30001)],
  ])("rejects a malformed present display field: %s", async (_label, value) => {
    transport.rpc.mockResolvedValue(response({ reviewed_display_text: value }));
    await expect(getRtnAttempt("attempt-old")).rejects.toMatchObject({ code: "invalid_response" });
  });

  it.each([
    ["null", null], ["boolean", false], ["number", 3], ["object", {}], ["array", []],
    ["empty", ""], ["blank", "   "], ["overlong", "a".repeat(1001)],
  ])("rejects a malformed present context field: %s", async (_label, value) => {
    transport.rpc.mockResolvedValue(response({ training_context: value }));
    await expect(getRtnAttempt("attempt-old")).rejects.toMatchObject({ code: "invalid_response" });
  });

  it.each(["reviewed_display_text", "training_context"])("uses the same Unicode whitespace and forbidden-control contract for %s", async field => {
    const invalid = ["\u00a0", "\u2000\u2005\u3000", "\u001f", "\t", "\r", "\n", "\u007f", "\u0085", "\u061c", "\u200b", "\u200e", "\u200f", "\u2028", "\u2029", "\u202a", "\u202e", "\u2060", "\u2066", "\u2069", "\ufeff"];
    for (const value of invalid) {
      transport.rpc.mockResolvedValue(response({ [field]: value.trim().length === 0 ? value : `Смысловой текст${value}после` }));
      await expect(getRtnAttempt("attempt-old")).rejects.toMatchObject({ code: "invalid_response" });
    }
  });

  it.each([["reviewed_display_text", 30000], ["training_context", 1000]] as const)("counts Unicode scalars at the %s boundary", async (field, limit) => {
    transport.rpc.mockResolvedValue(response({ [field]: "🙂".repeat(limit) }));
    await expect(getRtnAttempt("attempt-old")).resolves.toMatchObject({ questions: [{ [field]: "🙂".repeat(limit) }] });
    transport.rpc.mockResolvedValue(response({ [field]: "🙂".repeat(limit + 1) }));
    await expect(getRtnAttempt("attempt-old")).rejects.toMatchObject({ code: "invalid_response" });
  });

  it.each(["display_review", "context_review"])("rejects a leaked private review object: %s", async field => {
    transport.rpc.mockResolvedValue(response({ training_context: "Проведение экспертизы промышленной безопасности", [field]: {} }));
    await expect(getRtnAttempt("attempt-old")).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("still rejects leaked answer keys when a valid display correction is present", async () => {
    transport.rpc.mockResolvedValue(response({ reviewed_display_text: corrected, correct_option_ids: ["a"] }));
    await expect(getRtnAttempt("attempt-old")).rejects.toMatchObject({ code: "invalid_response" });
  });
});
