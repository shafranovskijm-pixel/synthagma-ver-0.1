import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestQuestionEditor } from "../useTestQuestionEditor";

const mocks = vi.hoisted(() => ({ lesson: vi.fn(), record: vi.fn(), from: vi.fn(), saved: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/hooks/useExternalStorage", () => ({ useExternalStorage: () => ({}) }));
vi.mock("@/utils/safeInvoke", () => ({ safeInvoke: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: mocks.saved, error: mocks.error } }));

const lesson = "00000000-0000-4000-8000-000000000001";
const question = { id: "q1", question: "Тест", options: [{ text: "А" }, { text: "Б" }], correct_answer: 0, order_index: 0 };
function editor() {
  return renderHook(() => useTestQuestionEditor({ lessonId: lesson, courseId: "course", initialQuestions: [question] }));
}
describe("saving questions independently of the rest of the course", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), upsert: vi.fn().mockReturnThis(),
      maybeSingle: mocks.lesson, single: mocks.record,
    };
    mocks.from.mockReturnValue(query);
    mocks.lesson.mockResolvedValue({ data: { id: lesson }, error: null });
  });
  afterEach(cleanup);
  it("announces only the confirmed question write", async () => {
    mocks.record.mockResolvedValue({ data: { id: question.id, lesson_id: lesson }, error: null });
    const h = editor();
    await act(async () => { expect(await h.result.current.saveQuestions()).toBe(true); });
    expect(mocks.saved).toHaveBeenCalledWith("Вопросы сохранены");
  });
  it("reports an unconfirmed lesson and never reports success", async () => {
    mocks.lesson.mockResolvedValue({ data: null, error: null });
    const h = editor();
    await act(async () => { expect(await h.result.current.saveQuestions()).toBe(false); });
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.saved).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalled();
  });
  it("keeps an unconfirmed write visible as a failure", async () => {
    mocks.record.mockResolvedValue({ data: null, error: null });
    const h = editor();
    await act(async () => { expect(await h.result.current.saveQuestions()).toBe(false); });
    expect(mocks.saved).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining("не подтверждена"));
  });
});
