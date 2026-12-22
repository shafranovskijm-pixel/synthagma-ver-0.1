import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CourseGenerationDialog } from "../CourseGenerationDialog";
import type { Lesson } from "../LessonTypeConfig";
import { materialFor, readSettings, sourcesFor } from "../generationPreview";

const mock = vi.hoisted(() => ({ invoke: vi.fn(), check: vi.fn(), increment: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: mock.invoke } } }));
vi.mock("@/hooks/useAiGenerationLimit", () => ({
  matchesAiLimitContext: (id: string) => id === 'qa', checkAiLimitGlobal: mock.check, incrementAiLimitGlobal: mock.increment,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn() } }));

const lesson = (id: string, type: Lesson["type"] = "text"): Lesson =>
  ({ id, title: id, type, content: "", expanded: false, metadata: { retained: id } });
const test = (id: string, count = 0): Lesson => ({
  ...lesson(id, "test"), testQuestionsToShow: 2,
  questions: Array.from({ length: count }, (_, i) => ({
    id: "old" + i, question: "Сохранённый " + i, options: [{ text: "А" }, { text: "Б" }], correct_answer: 1, order_index: i + 1,
  })),
});
const setup = (lessons: Lesson[]) => ({
  courseTitle: "Проверка", courseDescription: "", lessons, organizationId: "qa",
  isCurrent: () => true, load: vi.fn(), busy: false, scope: { kind: "course" } as const,
  onClose: vi.fn(), onApply: vi.fn(),
});
const textResponse = { data: { success: true, blocks: [{ type: "paragraph", content: "Пример практической работы" }] } };
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const apply = async () => fireEvent.click(await screen.findByRole("button", { name: /Добавить в редактор/ }));
const batch = (n: number, from = 0) => ({ data: { success: true,
  questions: Array.from({ length: n }, (_, i) => ({
    question: "Практическая задача " + (i + from), options: ["один", "два", "три", "четыре"], correctAnswer: 2,
  })) } });

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.setItem("ai_limit_org_id", "qa");
  mock.check.mockResolvedValue(true);
  mock.increment.mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); sessionStorage.clear(); });

describe("Генератор в конструкторе", () => {
  it("adds a detailed lesson with a picture only after review and retains the manual text", async () => {
    const l = { ...lesson("Содержание"), content: "Текст автора" };
    const props = setup([l]);
    mock.invoke.mockResolvedValueOnce(textResponse).mockResolvedValueOnce({ data: { url: "https://example.org/demo.png" } });
    render(<CourseGenerationDialog {...props} scope={{ kind: "lesson", id: l.id, mode: "image" }} />);
    click(/Подробно/);
    click("Подготовить черновик");
    await screen.findByText("Пример практической работы");
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    expect(mock.invoke.mock.calls[0][1].body.customSystemPrompt).toContain("1000–1500");
    expect(props.onApply).not.toHaveBeenCalled();
    await apply();
    await waitFor(() => expect(props.onApply).toHaveBeenCalledOnce());
    expect(mock.invoke.mock.calls[1][0]).toEqual("generate-image");
    const [next] = props.onApply.mock.calls[0][0];
    expect(next.content).toContain("Текст автора");
    expect(next.content).toContain("demo.png");
    expect(next.metadata.retained).toBe(l.id);
    expect(readSettings(next).detail).toEqual("detailed");
    expect(l.content).toBe("Текст автора");
  });

  it("generates the selected plan, sends the material to tests, retains existing questions and restores targets", async () => {
    const old = test("По теме", 7);
    const props = setup([lesson("Введение"), old, test("Экзамен")]);
    mock.invoke.mockResolvedValueOnce(textResponse).mockResolvedValueOnce(batch(3))
      .mockResolvedValueOnce(batch(10)).mockResolvedValueOnce(batch(10, 10)).mockResolvedValueOnce(batch(10, 20));
    render(<CourseGenerationDialog {...props} />);
    click(/Кратко/);
    click("Подготовить черновик");
    await apply();
    await waitFor(() => expect(props.onApply).toHaveBeenCalledOnce());
    expect(mock.invoke).toHaveBeenCalledTimes(5);
    const prompts = mock.invoke.mock.calls.map(c => c[1].body.customSystemPrompt);
    expect(prompts[0]).toContain("200–350");
    expect(prompts[1]).toContain("ровно 3");
    expect(prompts[1]).toContain("Пример практической работы");
    expect(prompts[2]).toContain("итоговый тест");
    const [, mid, final] = props.onApply.mock.calls[0][0];
    expect(mid.questions).toHaveLength(10);
    expect(mid.questions.slice(0, 7)).toEqual(old.questions);
    expect(mid.questions[7]).toMatchObject({ correct_answer: 2, order_index: 8 });
    expect(final.questions).toHaveLength(30);
    expect(final.testQuestionsToShow).toEqual(2);
    expect(final.content).toBe("");
    expect(readSettings(final)).toEqual({ intermediate: 10, final: 30, detail: "short" });
  });

  it("rejects invalid targets, retains partial draft, restores a custom goal and requests only the remainder", async () => {
    const old = test("Зачёт", 7);
    const props = setup([old]);
    const scope = { kind: "lesson", id: old.id, mode: "text" } as const;
    const view = render(<CourseGenerationDialog {...props} scope={scope} />);
    const count = screen.getByRole("spinbutton");
    for (const value of ["", "0", "1.5", "101"]) {
      fireEvent.change(count, { target: { value } });
      expect(screen.getByRole("button", { name: "Добрать до цели" })).toBeDisabled();
    }
    fireEvent.change(count, { target: { value: "12" } });
    mock.invoke.mockResolvedValueOnce(batch(2)).mockRejectedValueOnce(new TypeError("transport"));
    click("Добрать до цели");
    await screen.findByText(/Осталось добавить 3/);
    await apply();
    const [next] = props.onApply.mock.calls[0][0];
    expect(next.questions).toHaveLength(9);
    view.unmount();
    render(<CourseGenerationDialog {...props} scope={scope} lessons={[next]} />);
    expect(screen.getByRole("spinbutton")).toHaveValue(12);
    mock.invoke.mockResolvedValueOnce(batch(3, 2));
    click("Добрать до цели");
    await apply();
    expect(mock.invoke.mock.calls[2][1].body.customSystemPrompt).toContain("ровно 3");
    expect(props.onApply.mock.calls[1][0][0].questions).toHaveLength(12);
  });

  it("blocks a stale preview after a manual change", async () => {
    const props = setup([lesson("А")]);
    mock.invoke.mockResolvedValueOnce(textResponse);
    const view = render(<CourseGenerationDialog {...props} />);
    click("Подготовить черновик");
    await screen.findByText("Пример практической работы");
    view.rerender(<CourseGenerationDialog {...props} lessons={[{ ...props.lessons[0], content: "Внесена правка" }]} />);
    expect(screen.getByRole("button", { name: /Добавить в редактор/ })).toBeDisabled();
    click("Отмена");
    expect(props.onApply).not.toHaveBeenCalled();
  });

  it("does not call generation with an unresolved lazy lesson or an empty answer key", async () => {
    const pending = { ...lesson("Материал"), __contentLoaded: false };
    const props = setup([pending, test("Тест")]);
    const view = render(<CourseGenerationDialog {...props} />);
    click("Подготовить черновик");
    await screen.findByText(/Не удалось загрузить/);
    expect(props.load).toHaveBeenCalledWith("Материал");
    expect(mock.invoke).not.toHaveBeenCalled();
    view.unmount();
    const incomplete = test("Тест", 2);
    incomplete.questions![1].correct_answer = -1;
    render(<CourseGenerationDialog {...setup([incomplete])} />);
    expect(screen.getByRole("button", { name: "Добрать до цели" })).toBeDisabled();
  });

  it("does not overwrite old ambiguous blocks or incur media requests", async () => {
    const original = { ...lesson("Раздел"), content: '[{"type":"paragraph","content":"Пример без id"}]' };
    render(<CourseGenerationDialog {...setup([original])} scope={{ kind: "lesson", id: original.id, mode: "image" }} />);
    click("Подготовить черновик");
    await screen.findByText(/проверьте прежние блоки/);
    expect(mock.invoke).not.toHaveBeenCalled();
  });

  it("retains the contents of accordions and limits intermediate tests to the current module", () => {
    const first = { ...lesson("А"), module_id: "A", content: "Предыдущий" };
    const current: Lesson = { ...lesson("Б"), module_id: "B", blocks: [
      { id: "block", type: "accordion", content: "", accordionItems: [{ id: "sub", title: "Задача", content: "Рабочий пример" }] },
    ] };
    const last = { ...test("Итог"), module_id: "B" };
    const rows = [first, current, last, lesson("Затем")];
    const sources = sourcesFor({ ...last }, rows, false);
    expect(sources).toEqual([current]);
    expect(materialFor(sources, [])).toContain("Рабочий пример");
    expect(sourcesFor(last, rows, true)).toEqual([first, current]);
    expect(sourcesFor(test("Неизвестно"), rows, true)).toEqual([]);
  });
});
