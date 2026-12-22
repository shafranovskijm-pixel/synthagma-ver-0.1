import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestQuestionEditor, type TestQuestion } from "../useTestQuestionEditor";
import { loadQuestionBanks, persistQuestionChanges, toQuestionRow } from "../course-builder/questionBank";

const mock = vi.hoisted(() => ({ from: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));
vi.mock("@/hooks/useExternalStorage", () => ({ useExternalStorage: () => ({}) }));
vi.mock("@/utils/safeInvoke", () => ({ safeInvoke: vi.fn() }));
vi.mock("sonner", () => ({ toast: mock.toast }));

const lessonId = "00000000-0000-4000-8000-000000000001";
const current = () => true;
const question = (i: number): TestQuestion => ({
  id: "q" + i, question: "Задание " + i, options: [{ text: "А" }, { text: "Б" }],
  correct_answer: i % 2, order_index: 3 * i, explanation: "Моя правка " + i,
});
const row = (i: number) => ({ ...toQuestionRow(lessonId, question(i)), is_bank_question: false });
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

function setupRead() {
  const read = {
    select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn(),
  };
  mock.from.mockReturnValue(read);
  return read;
}

describe("course builder question banks", () => {
  it("reads all pages across shorter server limits in stable order", async () => {
    const read = setupRead();
    const existing = Array.from({ length: 1009 }, (_, i) => row(i));
    read.range.mockImplementation((start: number, end: number) => ({
      data: existing.slice(start, Math.min(start + 192, end + 1)), count: existing.length, error: null,
    }));
    const data = await loadQuestionBanks([lessonId], current);
    expect(data[lessonId]).toHaveLength(1009);
    expect(data[lessonId][1008]).toMatchObject(question(1008));
    expect(read.range).toHaveBeenCalledTimes(6);
    expect(read.order.mock.calls.slice(0, 3)).toEqual([["lesson_id"], ["order_index"], ["id"]]);
  });

  it.each([
    { count: null, data: [row(1)] },
    { count: 2, data: [] },
    { count: 2, data: [row(0)] },
    { count: 3, data: [row(1)] },
    { count: 2, data: [{ ...row(1), lesson_id: "other" }] },
  ])("refuses a partial or inconsistent bank", async page => {
    const read = setupRead();
    read.range.mockResolvedValueOnce({ count: 2, data: [row(0)] }).mockResolvedValueOnce(page);
    await expect(loadQuestionBanks([lessonId], current)).rejects.toThrow("загрузить все вопросы");
  });

  it.each([10, 30])("only appends the shortfall to %i and reopens with exact old keys", async target => {
    const stored = Array.from({ length: 7 }, (_, i) => row(i));
    const original = structuredClone(stored);
    const read = setupRead();
    read.range.mockImplementation(() => ({ data: stored, count: stored.length, error: null }));
    const insert = vi.fn(rows => {
      stored.push(...rows);
      return { select: () => ({ data: rows, error: null }) };
    });
    Object.assign(read, { upsert: insert });
    const bank = (await loadQuestionBanks([lessonId], current))[lessonId];
    const baseline = new Map(bank.map(q => [q.id, q]));
    const toppedUp = [...bank.map(q => ({ ...q })), ...Array.from({ length: target - 7 }, (_, i) => ({
      ...question(i + 7), isNew: true,
    }))];
    await persistQuestionChanges(lessonId, toppedUp, baseline, current);
    await persistQuestionChanges(lessonId, toppedUp, baseline, current);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0]).toHaveLength(target - 7);
    expect(stored.slice(0, 7)).toEqual(original);
    expect((await loadQuestionBanks([lessonId], current))[lessonId]).toEqual(
      Array.from({ length: target }, (_, i) => expect.objectContaining(question(i))),
    );
    expect(mock.from.mock.calls.every(([table]) => table === "test_questions")).toBe(true);
  });

  it("only acknowledges the same row after an ambiguous insert", async () => {
    const upsert = vi.fn(() => ({ select: () => ({ data: [], error: null }) }));
    const find = vi.fn().mockReturnValueOnce({ data: [row(0)] })
      .mockReturnValueOnce({ data: [{ ...row(1), correct_answer: 0 }] });
    mock.from.mockReturnValue({ upsert, select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: find });
    const baseline = new Map();
    await persistQuestionChanges(lessonId, [question(0)], baseline, current);
    expect(baseline.has("q0")).toBe(true);
    await expect(persistQuestionChanges(lessonId, [question(1)], baseline, current)).rejects.toThrow("не подтверждено");
    expect(baseline.has("q1")).toBe(false);
  });

  it("never guesses a key while compacting empty choices", () => {
    const q = { ...question(0), options: [{ text: "А" }, { text: "" }, { text: "Б" }] };
    expect(toQuestionRow(lessonId, { ...q, correct_answer: 2 }).correct_answer).toBe(1);
    expect(() => toQuestionRow(lessonId, { ...q, correct_answer: 1 })).toThrow("правильный");
  });

  it("accepts a top-up in the open editor and delegates saving to the same course writer", async () => {
    const change = vi.fn(), save = vi.fn().mockResolvedValue(true);
    const hook = renderHook((questions: TestQuestion[]) => useTestQuestionEditor({
      lessonId, courseId: "course", initialQuestions: questions, onQuestionsChange: change, onSaveQuestionBank: save,
    }), { initialProps: [] as TestQuestion[] });
    const bank = [question(0), question(1)];
    hook.rerender(bank);
    expect(hook.result.current.visibleQuestions).toEqual(bank);
    expect(change).not.toHaveBeenCalled();
    act(() => hook.result.current.updateQuestion("q1", { explanation: "Новое" }));
    const patched = change.mock.calls[0][0];
    hook.rerender([...patched, question(2)]);
    expect(hook.result.current.visibleQuestions[1].explanation).toBe("Новое");
    await act(async () => { expect(await hook.result.current.saveQuestions()).toBe(true); });
    expect(save).toHaveBeenCalledTimes(1);
    expect(mock.from).not.toHaveBeenCalled();
    act(() => hook.result.current.deleteQuestion("q0"));
    expect(change.mock.calls[1][0][0].isDeleted).toBe(true);
  });

  it("ignores a late standalone read when the parent already supplied questions", async () => {
    let finish!: (value: unknown) => void;
    const pending = new Promise(resolve => { finish = resolve; });
    mock.from.mockReturnValue({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: () => pending });
    const change = vi.fn();
    const hook = renderHook((bank: TestQuestion[] | undefined) => useTestQuestionEditor({
      lessonId, courseId: "course", initialQuestions: bank, onQuestionsChange: change,
    }), { initialProps: undefined as TestQuestion[] | undefined });
    hook.rerender([question(0)]);
    await act(async () => { finish({ data: { id: lessonId } }); await pending; });
    expect(hook.result.current.visibleQuestions).toEqual([question(0)]);
    expect(mock.from).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
  });
});
