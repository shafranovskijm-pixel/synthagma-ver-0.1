import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAiLimitContext } from "@/hooks/useAiGenerationLimit";
import { addDraftMedia, generateDraft, type GenerationInput } from "../courseGeneration";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(), check: vi.fn(), increment: vi.fn(), fetch: vi.fn(),
  upload: vi.fn(), getPublicUrl: vi.fn(), from: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: mocks.invoke }, storage: { from: mocks.from } },
}));
vi.mock("@/hooks/useAiGenerationLimit", async importOriginal => ({
  ...await importOriginal<typeof import("@/hooks/useAiGenerationLimit")>(),
  checkAiLimitGlobal: mocks.check, incrementAiLimitGlobal: mocks.increment,
}));

const sample = (i: number) => ({
  question: `Чему равно ${i} + 1?`, options: [i + 1, i, i + 2, i + 3].map(String), correctAnswer: 0,
});
const portion = (start: number, size: number) => Array.from({ length: size }, (_, i) => sample(i + start));
const ok = <T extends Record<string, unknown>>(payload: T) => ({ data: { success: true, ...payload }, error: null });
const batch = (start: number, size: number) => ok({ questions: portion(start, size) });
const lessonBlocks = ok({ blocks: [{ type: "paragraph", content: "Контроль качества готовой детали после сварки." }] });
const testInput = (existing: number, target: number): GenerationInput => ({
  lesson: {
    id: "test", type: "test", title: "Тест", content: "Пособие", expanded: true,
    questions: portion(1, existing).map((q, i) => ({
      question: q.question, options: q.options.map(text => ({ text })),
      order_index: i, correct_answer: q.correctAnswer, id: "existing-" + i,
    })),
    testQuestionsToShow: 5, testPassingScore: 80, metadata: { manual: true },
  },
  courseTitle: "Рабочее место", courseDescription: "Пример курса",
  detail: "standard", mode: "text", target, material: "Материал модуля",
});
const textInput = (): GenerationInput => ({
  ...testInput(0, 10), lesson: {
    id: "manual", type: "text", title: "Сварка", content: "Ручной материал", expanded: true,
    blocks: [{ type: "paragraph", id: "manual-block", content: "Ручной материал" }],
  },
});
const prompt = (i = 0): string => mocks.invoke.mock.calls[i][1].body.customSystemPrompt;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.check.mockResolvedValue(true);
  mocks.increment.mockResolvedValue(undefined);
  mocks.from.mockReturnValue({ upload: mocks.upload, getPublicUrl: mocks.getPublicUrl });
});
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.removeItem("ai_limit_org_id");
  sessionStorage.removeItem("ai_limit_plan");
});

describe("Организация и лимит генерации", () => {
  it.each([
    { course: "org-a", active: "org-b" }, { course: "org-a", active: null },
    { course: "", active: "org-a" }, { course: " ", active: " " },
  ])("не делает запрос для $course при активной организации $active", async ({ course, active }) => {
    setAiLimitContext(active, "start");
    const draft = await generateDraft({ ...testInput(0, 10), organizationId: course });
    expect(draft.stopBatch).toBe(true);
    expect(draft.warnings.join(" ")).toContain("организацию");
    expect(mocks.check).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.increment).not.toHaveBeenCalled();
  });

  it("останавливается, если организация изменилась во время проверки лимита", async () => {
    setAiLimitContext("org-a", "free");
    mocks.check.mockImplementationOnce(async () => {
      setAiLimitContext("org-b", "start");
      return true;
    });
    const draft = await generateDraft({ ...testInput(0, 10), organizationId: "org-a" });
    expect(draft.stopBatch).toBe(true);
    expect(draft.calls).toBe(0);
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.increment).not.toHaveBeenCalled();
  });

  it("не относит позднюю порцию к новому центру и сохраняет предыдущую", async () => {
    setAiLimitContext("org-a", "free");
    mocks.invoke.mockResolvedValueOnce(batch(1, 10)).mockImplementationOnce(async () => {
      setAiLimitContext("org-b", "start");
      return batch(11, 10);
    });
    const draft = await generateDraft({ ...testInput(0, 30), organizationId: "org-a" });
    expect(draft.stopBatch).toBe(true);
    expect(draft.questions).toEqual(portion(1, 10));
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(mocks.increment).toHaveBeenCalledTimes(1);
  });

  it("не начинает медиа при смене организации после предпросмотра", async () => {
    setAiLimitContext("org-a", "free");
    const input = { ...textInput(), mode: "full" as const, organizationId: "org-a" };
    mocks.invoke.mockResolvedValueOnce(lessonBlocks);
    const preview = await generateDraft(input);
    setAiLimitContext("org-b", "start");
    const applied = await addDraftMedia(input, preview);
    expect(applied.stopBatch).toBe(true);
    expect(applied.blocks).toEqual(preview.blocks);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.increment).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("не загружает озвучку и не учитывает её для другой организации", async () => {
    setAiLimitContext("org-a", "free");
    const input = { ...textInput(), mode: "full" as const, organizationId: "org-a" };
    mocks.invoke.mockResolvedValueOnce(lessonBlocks).mockResolvedValueOnce(ok({ url: "https://example.org/image.jpg" }));
    mocks.fetch.mockImplementationOnce(async () => {
      setAiLimitContext(null, "free");
      return { ok: true, blob: async () => new Blob(["OggS"], { type: "audio/ogg" }) };
    });
    const applied = await addDraftMedia(input, await generateDraft(input));
    expect(applied.stopBatch).toBe(true);
    expect(applied.blocks.map(b => b.type)).toEqual(["image", "paragraph"]);
    expect(mocks.increment).toHaveBeenCalledTimes(2);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});

describe("Подготовка банка к подтверждению", () => {
  it.each([0, 101, -1, 2.5, NaN, Infinity])("не вызывает ИИ при ошибочном количестве %s", async count => {
    await expect(generateDraft(testInput(0, count))).rejects.toThrow(/1 до 100/);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("останавливается до запроса, когда урок ещё загружается", async () => {
    const input = testInput(0, 10);
    input.lesson.__contentLoaded = false;
    await expect(generateDraft(input)).rejects.toThrow(/загрузите материалы/);
    expect(mocks.check).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("отклоняет неизвестный формат и подробность до генерации", async () => {
    const input = textInput();
    await expect(generateDraft({ ...input, mode: "auto" as GenerationInput["mode"] })).rejects.toThrow(/формат/);
    await expect(generateDraft({ ...input, detail: "auto" as GenerationInput["detail"] })).rejects.toThrow(/подробность/);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("добавляет только 3 к 7, не уменьшает банк и не меняет показ на попытку", async () => {
    const input = testInput(7, 10);
    const before = JSON.stringify(input);
    mocks.invoke.mockResolvedValueOnce(batch(8, 10));
    const draft = await generateDraft(input);
    expect(mocks.invoke).toHaveBeenCalledWith("generate-lesson-content", expect.objectContaining({
      body: expect.objectContaining({ lessonType: "test", ai_provider: "gigachat", courseTitle: input.courseTitle }),
    }));
    expect(prompt()).toMatch(/промежуточный/);
    expect(prompt()).toMatch(/ровно 3 /);
    expect(prompt()).toContain(input.material);
    expect(prompt()).toContain(sample(1).question);
    expect(draft.questions).toEqual(portion(8, 3));
    expect(JSON.stringify(input)).toBe(before);
    const full = await generateDraft(testInput(12, 10));
    expect(full.calls).toBe(0);
    expect(full.questions).toHaveLength(0);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it("набирает итоговые 30 из 7 порциями 10, 10, 3 с прогрессом на каждую", async () => {
    const onProgress = vi.fn();
    mocks.invoke.mockResolvedValueOnce(batch(8, 10)).mockResolvedValueOnce(batch(18, 10)).mockResolvedValueOnce(batch(28, 3));
    const draft = await generateDraft({ ...testInput(7, 30), onProgress, isFinal: true });
    expect(draft.questions).toEqual(portion(8, 23));
    expect(prompt()).toContain("итоговый тест");
    expect(prompt()).toContain("ровно 10 ");
    expect(prompt(1)).toContain(sample(17).question);
    expect(prompt(2)).toContain("ровно 3 ");
    expect(mocks.check).toHaveBeenCalledTimes(3);
    expect(mocks.increment).toHaveBeenCalledTimes(3);
    expect(onProgress.mock.calls).toEqual([[7, 30], [17, 30], [27, 30], [30, 30]]);
  });

  it("сохраняет правильный индекс, отсеивает повторы и некорректные ответы до добора", async () => {
    const input = testInput(1, 3);
    input.lesson.questions![0].question = "Где   чертёж?";
    const first = { ...sample(2), options: ["1", "2", "4", "3"], correctAnswer: 3, explanation: "Обоснование" };
    mocks.invoke.mockResolvedValueOnce(ok({ questions: [
      { ...sample(1), question: " 1. ГДЕ чертеж! " }, { ...sample(1), question: "Вопрос № 2. Где чертёж?" },
      { ...sample(3), options: ["Да", "Нет", "да!", "Не знаю"] },
      { ...sample(4), correctAnswer: 4 }, { ...sample(5), correctAnswer: null },
      { ...sample(6), correctAnswer: "2" }, { ...sample(7), question: "" },
      { ...sample(8), options: ["", "Два", "Три", "Четыре"] }, null, first, first,
    ] })).mockResolvedValueOnce(ok({ questions: [first, sample(9)] }));
    const draft = await generateDraft(input);
    expect(draft.questions).toEqual([first, sample(9)]);
    expect(prompt(1)).toContain("ровно 1 ");
    expect(draft.warnings.join(" ")).toMatch(/повторов/);
  });

  it("не учитывает удалённые вопросы и останавливается при недоборе", async () => {
    const input = testInput(4, 17);
    input.lesson.questions![3].isDeleted = true;
    mocks.invoke.mockResolvedValue(batch(4, 2));
    const draft = await generateDraft(input);
    expect(draft.questions).toEqual(portion(4, 2));
    expect(draft.calls).toBe(4);
    expect(draft.stopBatch).toBeFalsy();
    expect(draft.warnings.join(" ")).toContain("Осталось добавить 12");
  });

  it("останавливается при отказе в лимите до следующего запроса", async () => {
    mocks.check.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    mocks.invoke.mockResolvedValueOnce(batch(1, 8));
    const draft = await generateDraft(testInput(0, 30));
    expect(draft.questions).toHaveLength(8);
    expect(draft.stopBatch).toBe(true);
    expect(draft.calls).toBe(1);
    expect(mocks.increment).toHaveBeenCalledTimes(1);
    expect(draft.warnings.join(" ")).toMatch(/лимит/);
  });

  it("не повторяет сбой доставки, оставляет удачную порцию и скрывает техническую ошибку", async () => {
    mocks.invoke.mockResolvedValueOnce(batch(1, 6)).mockRejectedValueOnce(new Error("not-public"));
    const draft = await generateDraft(testInput(0, 30));
    expect(draft.calls).toBe(2);
    expect(draft.questions).toHaveLength(6);
    expect(draft.stopBatch).toBe(true);
    expect(draft.warnings.join(" ")).not.toContain("not-public");
    expect(draft.warnings.join(" ")).toContain("Осталось добавить 24");
    expect(mocks.increment).toHaveBeenCalledTimes(1);
  });

  it.each([401, 402, 403, 429])("не запускает новую порцию после HTTP %i", async status => {
    mocks.invoke.mockResolvedValue({ error: new Error("blocked"), response: { status } });
    const draft = await generateDraft(testInput(0, 30));
    expect(draft.calls).toBe(1);
    expect(draft.stopBatch).toBe(true);
    expect(draft.warnings.join(" ")).toMatch(/Слишком много запросов|Лимит генерации|Проверьте вход/);
    expect(mocks.increment).not.toHaveBeenCalled();
  });

  it.each([{ questions: undefined }, { questions: [] }, { questions: "не список" }])("останавливает пакет при отсутствии списка %j, сохраняя первую порцию", async ({ questions }) => {
    mocks.invoke.mockResolvedValueOnce(batch(1, 10)).mockResolvedValueOnce(ok({ questions }));
    const draft = await generateDraft(testInput(0, 30));
    expect(draft.stopBatch).toBe(true);
    expect(draft.questions).toEqual(portion(1, 10));
    expect(draft.calls).toBe(2);
    expect(draft.warnings.join(" ")).toContain("без списка вопросов");
  });

  it("отбрасывает опоздавший ответ после смены контекста", async () => {
    const controller = new AbortController();
    mocks.invoke.mockImplementationOnce(async () => { controller.abort(); return batch(1, 10); });
    await expect(generateDraft({ ...testInput(0, 30), signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke.mock.calls[0][1].signal).toBe(controller.signal);
    expect(mocks.increment).not.toHaveBeenCalled();
  });
});

describe("Содержание, иллюстрация и озвучка урока", () => {
  it.each([["short", "200–350"], ["standard", "500–800"], ["detailed", "1000–1500"]] as const)(
    "передаёт подробность %s и сохраняет ручной текст", async (detail, words) => {
      const input = textInput();
      mocks.invoke.mockResolvedValueOnce(lessonBlocks);
      const draft = await generateDraft({ ...input, detail, instructions: "Разберите пример с участка." });
      expect(prompt()).toContain(words);
      expect(prompt()).toContain("пример с участка");
      expect(prompt()).toContain("Ручной материал");
      expect(draft.blocks.map(b => b.content)).toEqual([lessonBlocks.data.blocks[0].content]);
      expect(input.lesson.blocks![0].content).toBe("Ручной материал");
      expect(await addDraftMedia(input, draft)).toBe(draft);
    },
  );

  it("отбрасывает пустые, исполняемые и посторонние блоки", async () => {
    mocks.invoke.mockResolvedValue(ok({ blocks: [
      { type: "paragraph", content: "<img src='x' onerror='alert(1)'>" },
      { type: "embed", content: "не нужен" }, { type: "heading1", content: "Заголовок" },
    ] }));
    const draft = await generateDraft(textInput());
    expect(draft.blocks).toHaveLength(0);
    expect(draft.warnings).toHaveLength(1);
  });

  it("передаёт практикум как отдельный тип и не вызывает медиа до подтверждения", async () => {
    const input = textInput();
    input.lesson.type = "practice";
    input.mode = "image";
    mocks.invoke.mockResolvedValueOnce(lessonBlocks).mockResolvedValueOnce(ok({ url: "https://example.org/image.jpg" }));
    const preview = await generateDraft(input);
    expect(prompt()).toMatch(/практикум/);
    expect(mocks.invoke.mock.calls[0][1].body.lessonType).toBe("practice");
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.from).not.toHaveBeenCalled();
    const applied = await addDraftMedia(input, preview);
    expect(applied.blocks.map(b => b.type)).toEqual(["image", "paragraph"]);
    expect(preview.blocks.map(b => b.type)).toEqual(["paragraph"]);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("добавляет иллюстрацию и исходные байты озвучки после подтверждения", async () => {
    const input = { ...textInput(), mode: "full" as const };
    mocks.invoke.mockResolvedValueOnce(lessonBlocks).mockResolvedValueOnce(ok({ url: "https://example.org/image.jpg" }));
    const blob = new Blob(["OggS"], { type: "audio/ogg" });
    mocks.fetch.mockResolvedValueOnce({ ok: true, blob: async () => blob });
    mocks.upload.mockResolvedValueOnce({ error: null });
    mocks.getPublicUrl.mockReturnValue({ data: { publicUrl: "https://example.org/audio.ogg" } });
    const preview = await generateDraft(input);
    expect(mocks.fetch).not.toHaveBeenCalled();
    const applied = await addDraftMedia(input, preview);
    expect(applied.blocks.map(b => b.type)).toEqual(["image", "audio", "paragraph"]);
    expect(mocks.upload).toHaveBeenCalledWith(expect.stringMatching(/\.ogg$/), blob, expect.objectContaining({ upsert: false }));
    expect(applied.calls).toBe(3);
    expect(mocks.check).toHaveBeenCalledTimes(3);
  });

  it.each([401, 402, 403, 429, "сеть", "лимит"])("после ошибки иллюстрации (%s) не запускает озвучку", async reason => {
    const input = { ...textInput(), mode: "full" as const };
    mocks.invoke.mockResolvedValueOnce(lessonBlocks);
    const preview = await generateDraft(input);
    if (reason === "лимит") mocks.check.mockResolvedValueOnce(false);
    else if (reason === "сеть") mocks.invoke.mockRejectedValueOnce(new Error("network"));
    else mocks.invoke.mockResolvedValueOnce({ error: new Error("blocked"), response: { status: reason } });
    const applied = await addDraftMedia(input, preview);
    expect(applied.blocks).toEqual(preview.blocks);
    expect(applied.stopBatch).toBe(true);
    expect(preview.stopBatch).toBeFalsy();
    expect(applied.warnings.join(" ")).toMatch(/Иллюстрация не создана/);
    expect(await addDraftMedia(input, applied)).toBe(applied);
    expect(mocks.invoke).toHaveBeenCalledTimes(reason === "лимит" ? 1 : 2);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("останавливает пакет после 429 при озвучке, оставляет иллюстрацию и текст", async () => {
    const input = { ...textInput(), mode: "full" as const };
    mocks.invoke.mockResolvedValueOnce(lessonBlocks).mockResolvedValueOnce(ok({ url: "https://example.org/image.jpg" }));
    mocks.fetch.mockResolvedValueOnce({ ok: false, status: 429 });
    const applied = await addDraftMedia(input, await generateDraft(input));
    expect(applied.blocks.map(b => b.type)).toEqual(["image", "paragraph"]);
    expect(applied.stopBatch).toBe(true);
    expect(applied.warnings.join(" ")).toContain("Слишком много запросов");
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});
