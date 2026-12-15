/// <reference types="node" />
import { webcrypto } from "node:crypto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AtlasQuiz } from "./AtlasQuiz";
import { lessonCards, loadQuiz } from "./quizModel";

const api = vi.hoisted(() => ({
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), in: vi.fn(), like: vi.fn(), abortSignal: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: api }));
const block = {
  id: "item", type: "quiz", quizQuestion: "Какой ответ выбрать?",
  quizOptions: [{ text: "Первый", isCorrect: false }, { text: "Второй", isCorrect: true }],
  quizExplanation: "Пояснение к выбору",
};
const lesson = (id: string, q = block.quizQuestion) => ({ id, content: JSON.stringify([
  { type: "image", imageSrc: "skip.png" }, { ...block, quizQuestion: q },
]) });
const props = {
  courseId: "course", scope: "class-a", active: 0, canOpen: (n: number) => n !== 1, onOpen: vi.fn(),
  lessons: [{ type: "text", id: "l1", title: "Раздел A" }, { type: "text", id: "l2", title: "Закрыто" },
    { type: "text", id: "l3", title: "Раздел Б" }, { type: "test", id: "test", title: "Самоконтроль" }],
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const loaded = (name = block.quizQuestion) => screen.findByRole("heading", { name });
const answer = (choice: string) => { click(choice); click("Проверить ответ"); };
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  for (const fn of Object.values(api)) fn.mockReset().mockReturnValue(api);
  api.abortSignal.mockResolvedValue({ data: [lesson("l3", "Второе задание"), lesson("l2", "Чужое"), lesson("l1")] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); localStorage.clear(); });

describe("Вопросы из доступных занятий", () => {
  it("only requests filtered text lesson rows, never opens or writes the course test", async () => {
    render(<AtlasQuiz {...props} />);
    await loaded();
    expect(api.from.mock.calls).toEqual([["lessons"]]);
    expect(api.select).toHaveBeenCalledWith("id,content");
    expect(api.eq.mock.calls).toEqual([["course_id", "course"], ["type", "text"]]);
    expect(api.in).toHaveBeenCalledWith("id", ["l1", "l3"]);
    expect(api.like).toHaveBeenCalledWith("content", '%"quiz"%');
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByText("Чужое")).toBeNull();
    expect(button("Проверить ответ")).toBeDisabled();
    click("Далее"); await loaded("Второе задание");
    click(/К занятию/);
    expect(props.onOpen.mock.calls).toEqual([[2]]);
  });
  it("keeps only single-answer questions and supports valid editor aliases", () => {
    expect(lessonCards("l", JSON.stringify([null, { type: "test" }, { ...block, quizQuestion: "" },
      { ...block, correctIndex: 0 }, { ...block, quizOptions: block.quizOptions.map(o => ({ ...o, isCorrect: true })) },
      { ...block, quizOptions: block.quizOptions.map(o => ({ ...o, text: "тот же вариант" })) },
      { ...block, quizOptions: [{ text: "a" }, { text: "b", isCorrect: true }] },
    ]))).toHaveLength(0);
    expect(lessonCards("l", JSON.stringify([{ id: "alias", type: "quiz", question: "?", options: ["A", "B"], correctIndex: 0 }]))[0].answer).toBe(0);
    expect(lessonCards("l", "malformed")).toHaveLength(0);
  });
  it("hides earlier feedback during retry, preserves first try and resolves the last error", async () => {
    render(<AtlasQuiz {...props} />); await loaded();
    answer("Первый");
    expect(screen.getByText(block.quizExplanation)).toBeInTheDocument();
    click(/Повторить ошибки/);
    expect(screen.queryByText(block.quizExplanation)).toBeNull();
    expect(button("Первый")).toHaveAttribute("aria-pressed", "false");
    expect(button("Проверить ответ")).toBeDisabled();
    answer("Второй");
    expect(screen.getByText("Все ошибки исправлены.")).toBeInTheDocument();
    expect(screen.getByText(/С первого раза верно 0 из 1/)).toBeInTheDocument();
    expect(screen.queryByText(/Повторить ошибки/)).toBeNull();
    expect(props.onOpen).not.toHaveBeenCalled();
    expect(api.from).toHaveBeenCalledTimes(1);
  });
  it("resumes the same card, pending choice and bookmarks without persisting question text", async () => {
    const first = render(<AtlasQuiz {...props} />); await loaded();
    click("Далее"); click("В закладки"); click("Первый"); first.unmount();
    expect(localStorage.length).toBe(1);
    expect(JSON.stringify(localStorage)).not.toMatch(/Второе задание|Первый|Второй|isCorrect|Пояснение/);
    render(<AtlasQuiz {...props} />); await loaded("Второе задание");
    expect(button("В закладках")).toHaveAttribute("aria-pressed", "true");
    expect(button("Первый")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByText("Поиск и фильтры"));
    click("Закладки · 1"); click("В закладках");
    expect(screen.getByText(/больше не входит/)).toBeInTheDocument();
    click("Сбросить фильтры");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ВЫБРАТЬ" } });
    await loaded();
  });
  it("isolates progress by learner and content revision and preserves previous version", async () => {
    const ui = render(<AtlasQuiz {...props} />); await loaded();
    answer("Второй"); click("В закладки");
    ui.rerender(<AtlasQuiz {...props} scope="other" />); await loaded();
    expect(button("Проверить ответ")).toBeDisabled();
    api.abortSignal.mockResolvedValueOnce({ data: [lesson("l1", "Новая редакция")] });
    ui.rerender(<AtlasQuiz {...props} />); await loaded("Новая редакция");
    expect(button("Проверить ответ")).toBeDisabled();
    click("В закладки"); ui.unmount();
    render(<AtlasQuiz {...props} />); await loaded();
    expect(screen.getByText(block.quizExplanation)).toBeInTheDocument();
    expect(button("В закладках")).toBeInTheDocument();
  });
  it("does not read hidden lessons or start a test when practice is empty", async () => {
    const ui = render(<AtlasQuiz {...props} canOpen={i => i === 3} />);
    await screen.findByText(/пока нет вопросов/);
    expect(api.from).not.toHaveBeenCalled(); expect(props.onOpen).not.toHaveBeenCalled();
    click("К условиям теста"); expect(props.onOpen.mock.calls).toEqual([[3]]);
    ui.rerender(<AtlasQuiz {...props} canOpen={() => false} />);
    expect(screen.queryByText("Самоконтроль")).toBeNull();
  });
  it("discards stale requests after access changes and distinguishes read errors", async () => {
    api.abortSignal.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce({ error: { code: "read-failed" } });
    const ui = render(<AtlasQuiz {...props} />);
    const signal = api.abortSignal.mock.calls[0][0];
    ui.rerender(<AtlasQuiz {...props} canOpen={i => i === 2} />);
    expect(signal.aborted).toBe(true); await screen.findByRole("alert");
    click("Повторить загрузку"); await loaded("Второе задание");
    expect(screen.queryByText(block.quizQuestion)).toBeNull();
  });
  it("keeps the previous local record after a conflicting write", async () => {
    render(<AtlasQuiz {...props} />); await loaded();
    click("В закладки");
    const key = localStorage.key(0)!;
    localStorage.setItem(key, "other");
    click("Первый"); await screen.findByText(/другой вкладке/);
    expect(localStorage.getItem(key)).toBe("other");
    click("Проверить ответ"); expect(screen.getByText(block.quizExplanation)).toBeInTheDocument();
  });
  it("rejects unscoped loads, keeps batches bounded and handles disabled storage", async () => {
    await expect(loadQuiz(" ", "course", ["l1"], new AbortController().signal)).rejects.toThrow();
    expect(api.from).not.toHaveBeenCalled();
    await loadQuiz("ok", "course", Array.from({ length: 33 }, (_, i) => String(i)), new AbortController().signal);
    expect(api.in.mock.calls.map(c => c[1].length)).toEqual([32, 1]);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    render(<AtlasQuiz {...props} />); await loaded();
    await waitFor(() => expect(screen.getByText(/только до закрытия/)).toBeInTheDocument());
    answer("Второй");
    expect(screen.getByText(block.quizExplanation)).toBeInTheDocument();
  });
});
