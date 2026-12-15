import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AtlasNotebook } from "./AtlasNotebook";
import { ATLAS_NOTE_LIMIT, atlasNoteKey, readAtlasNote, writeAtlasNote } from "./atlasNotes";

const lessons = [
  { id: "A", title: "Введение", type: "text" },
  { id: "B", title: "Задание мастера", type: "homework" },
  { id: "C", title: "Закрытый урок", type: "homework" },
  { id: "D", title: "Проверка знаний", type: "test" },
];
const parts = ["org", "learner", "course", "enrolment", "0"];
const scope = JSON.stringify(parts);
const props = { scope, lessons, active: 0, canOpen: (index: number) => index !== 2, onOpen: vi.fn() };
const textbox = () => screen.getByRole("textbox");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const type = (value: string) => fireEvent.change(textbox(), { target: { value } });
const save = () => fireEvent.click(button("Сохранить запись"));
const raw = (id = "A") => localStorage.getItem(atlasNoteKey(scope, id));
const event = (id = "A") => fireEvent(window, new StorageEvent("storage", { key: atlasNoteKey(scope, id) }));
const seed = (text: string, id = "A") => writeAtlasNote(scope, id, raw(id), text, () => true);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

describe("Моя тетрадь", () => {
  it("saves only on click, restores the lesson and opens the actual lesson through its index", async () => {
    const ui = render(<AtlasNotebook {...props} />);
    expect(screen.getByText(/только в этом браузере/)).toBeInTheDocument();
    type("Личная заметка");
    expect(raw()).toBeNull();
    expect(button("Сохранить запись")).toBeEnabled();
    save();
    await screen.findByText(/Сохранено в браузере/);
    expect(props.onOpen).not.toHaveBeenCalled();
    ui.unmount();
    render(<AtlasNotebook {...props} active={3} />);
    expect(textbox()).toHaveValue("");
    fireEvent.click(button(/Читать запись/));
    expect(textbox()).toHaveValue("Личная заметка");
    fireEvent.click(button("1. Введение"));
    expect(props.onOpen).toHaveBeenCalledWith(0);
  });
  it("opens only actual accessible homework, does not submit, requests no network", () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    render(<AtlasNotebook {...props} />);
    expect(screen.queryByText(/Закрытый урок/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Проверка знаний/ })).not.toBeInTheDocument();
    fireEvent.click(button("2. Задание мастера"));
    expect(props.onOpen).toHaveBeenCalledWith(1);
    expect(request).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });
  it("uses stable lesson IDs after reorder and rechecks access on click", async () => {
    await seed("Заметка");
    let allow = true;
    const ui = render(<AtlasNotebook {...props} canOpen={() => allow} />);
    ui.rerender(<AtlasNotebook {...props} lessons={[lessons[1], lessons[0]]} canOpen={() => allow} />);
    expect(textbox()).toHaveValue("");
    fireEvent.click(button(/Читать запись/));
    expect(textbox()).toHaveValue("Заметка");
    allow = false;
    fireEvent.click(button("2. Введение"));
    expect(props.onOpen).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
  it("never enumerates unrelated storage or reads locked lessons, missing scope or duplicate IDs", async () => {
    await seed("Скрыто", "C");
    const get = vi.spyOn(Storage.prototype, "getItem");
    const key = vi.spyOn(Storage.prototype, "key");
    const ui = render(<AtlasNotebook {...props} scope="" />);
    ui.rerender(<AtlasNotebook {...props} lessons={[lessons[0], lessons[0]]} />);
    expect(get).not.toHaveBeenCalled();
    ui.rerender(<AtlasNotebook {...props} active={2} />);
    expect(get).not.toHaveBeenCalledWith(atlasNoteKey(scope, "C"));
    expect(key).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue("Скрыто")).not.toBeInTheDocument();
  });
  it.each(parts.map((name, i) => [name, i] as const))("isolates saved and unsaved text on changing %s", async (_, n) => {
    await seed("Сохранено");
    const ui = render(<AtlasNotebook {...props} />);
    type("Черновик");
    ui.rerender(<AtlasNotebook {...props} scope={JSON.stringify(parts.map((v,i) => i === n ? "other" : v))} />);
    expect(textbox()).toHaveValue("");
    expect(screen.queryByRole("button", { name: /Читать запись/ })).not.toBeInTheDocument();
    ui.rerender(<AtlasNotebook {...props} />);
    expect(textbox()).toHaveValue("Сохранено");
  });
  it("retains unsaved edits and blocks accidental navigation", () => {
    render(<AtlasNotebook {...props} />);
    type("Проверить сведения");
    fireEvent.click(button("2. Задание мастера"));
    expect(screen.getByRole("alert")).toHaveTextContent(/Сначала сохраните/);
    expect(props.onOpen).not.toHaveBeenCalled();
    expect(textbox()).toHaveValue("Проверить сведения");
    fireEvent.click(button("Отменить правки"));
    expect(textbox()).toHaveValue("");
    expect(raw()).toBeNull();
  });
  it("requires an explicit decision and a separate save for concurrent edits without an event", async () => {
    render(<AtlasNotebook {...props} />);
    type("Текст здесь");
    await seed("Параллельная правка");
    save();
    await screen.findByText(/Запись изменилась/);
    expect(button("Сохранить запись")).toBeDisabled();
    expect(textbox()).toHaveValue("Текст здесь");
    fireEvent.click(screen.getByText("Посмотреть сохранённую версию"));
    expect(screen.getByText("Параллельная правка")).toBeVisible();
    fireEvent.click(button("Продолжить с моим текстом"));
    expect(raw()).toContain("Параллельная правка");
    save();
    await screen.findByText(/Сохранено в браузере/);
    expect(raw()).toContain("Текст здесь");
  });
  it("refreshes untouched notes and presents both versions on an external edit", async () => {
    render(<AtlasNotebook {...props} />);
    await seed("Новая запись");
    event();
    expect(textbox()).toHaveValue("Новая запись");
    type("В процессе");
    await seed("Другая вкладка");
    event();
    expect(textbox()).toHaveValue("В процессе");
    fireEvent.click(button("Принять другую версию"));
    expect(textbox()).toHaveValue("Другая вкладка");
  });
  it("does not delete a newer version with stale confirmation", async () => {
    await seed("Первая");
    render(<AtlasNotebook {...props} />);
    fireEvent.click(button("Удалить запись"));
    await seed("Вторая");
    event();
    expect(screen.queryByRole("button", { name: "Да, удалить" })).not.toBeInTheDocument();
    expect(raw()).toContain("Вторая");
    fireEvent.click(button("Удалить запись"));
    fireEvent.click(button("Да, удалить"));
    await waitFor(() => expect(textbox()).toHaveValue(""));
    expect(raw()).toBeNull();
  });
  it("cannot complete a queued save after the learner has switched", async () => {
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    vi.stubGlobal("navigator", { locks: { request: async (_: string, fn: () => unknown) => { await wait; return fn(); } } });
    const ui = render(<AtlasNotebook {...props} />);
    type("Мой текст");
    save();
    ui.rerender(<AtlasNotebook {...props} scope="other" />);
    await act(async () => { release(); await wait; });
    expect(localStorage.length).toBe(0);
    expect(textbox()).toHaveValue("");
  });
  it("does not claim success on quota errors, retains edits and permits retry", async () => {
    render(<AtlasNotebook {...props} />);
    type("Не потерять");
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new DOMException("", "QuotaExceededError"); });
    save();
    await screen.findByText(/Недостаточно места/);
    expect(raw()).toBeNull();
    expect(textbox()).toHaveValue("Не потерять");
    save();
    await screen.findByText(/Сохранено в браузере/);
  });
  it("does not overwrite invalid or foreign envelopes, handles unavailable storage", async () => {
    const key = atlasNoteKey(scope, "A");
    const foreign = JSON.stringify({ scope: "other", lessonId: "A", version: 1, savedAt: Date.now(), text: "Секрет" });
    for (const value of ["{", foreign]) {
      localStorage.setItem(key, value);
      expect(readAtlasNote(scope, "A").status).toBe("invalid");
      expect(await seed("Изменение")).toBe("invalid");
      expect(raw()).toBe(value);
    }
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("", "SecurityError"); });
    render(<AtlasNotebook {...props} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/запретил/);
    get.mockRestore();
    fireEvent.click(button("Повторить чтение"));
    expect(screen.getByRole("alert")).toHaveTextContent(/формат записи/);
    expect(textbox()).toHaveValue("");
    expect(raw()).toBe(foreign);
  });
  it("rejects invalid text and ambiguous key concatenation", async () => {
    expect(atlasNoteKey("a:b","c")).not.toBe(atlasNoteKey("a","b:c"));
    expect(await seed(" ")).toBe("invalid");
    expect(await seed("x".repeat(ATLAS_NOTE_LIMIT + 1))).toBe("invalid");
    expect(localStorage.length).toBe(0);
  });
  it("drops access to a pending write when the same student's lesson becomes closed", async () => {
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    vi.stubGlobal("navigator", { locks: { request: async (_: string, fn: () => unknown) => { await wait; return fn(); } } });
    const ui = render(<AtlasNotebook {...props} />);
    type("Недоступное занятие");
    save();
    ui.rerender(<AtlasNotebook {...props} canOpen={i => i === 1} />);
    await act(async () => { release(); await wait; });
    expect(localStorage.length).toBe(0);
    expect(textbox()).toHaveValue("");
    expect(screen.queryByText(/Введение/)).not.toBeInTheDocument();
  });
  it("uses the selected lesson and preserves unrelated notes when an empty edit is cancelled", async () => {
    await seed("Первое занятие");
    render(<AtlasNotebook {...props} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    type("Запись к работе");
    save();
    await screen.findByText(/Сохранено в браузере/);
    expect(raw("B")).toContain("Запись к работе");
    type(" ");
    expect(button("Сохранить запись")).toBeDisabled();
    expect(screen.getByText(/Чтобы удалить запись/)).toBeVisible();
    fireEvent.click(button("Отменить правки"));
    expect(textbox()).toHaveValue("Запись к работе");
    expect(raw()).toContain("Первое занятие");
  });
});
