import { createContext, useContext } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SupportChatWidget } from "./SupportChatWidget";
import { CONVERSATION_ID_KEY, GUEST_TOKEN_KEY, type SupportMessage, type SupportStatus } from "./utils";

type Listener = (payload: { new: SupportMessage & { conversation_id: string } }) => void;
const mock = vi.hoisted(() => ({
  user: null as { id: string } | null,
  expectedThread: "",
  invoke: vi.fn(),
  lookup: vi.fn(),
  onInsert: new Set<Listener>(),
}));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
const Identity = createContext<{ id: string } | null>(null);
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => {
    const user = useContext(Identity);
    return { user, userRole: user ? "admin" : null, loading: false };
  },
}));
vi.mock("@/hooks/useChatTheme", () => ({ useChatTheme: () => ({ theme: { accent: "230 60% 50%" } }) }));
vi.mock("@/components/support/HeaderBackground", () => ({ HeaderBackground: () => null }));
vi.mock("@/components/support/VersionFooter", () => ({ VersionFooter: () => null }));
vi.mock("@/components/ui/SigmaLogo", () => ({ SigmaLogo: () => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: mock.invoke },
    from: () => ({
      select() { return this; }, eq() { return this; }, neq() { return this; },
      order() { return this; }, limit() { return this; }, maybeSingle: mock.lookup,
    }),
    channel: () => {
      let listener: Listener | undefined;
      return {
        on(_: string, filter: { event: string; table: string; filter: string }, callback: Listener) {
          if (filter.event === "INSERT" && filter.table === "support_messages" &&
            filter.filter === "conversation_id=eq." + mock.expectedThread) listener = callback;
          return this;
        },
        subscribe() { if (listener) mock.onInsert.add(listener); return this; },
        remove() { if (listener) mock.onInsert.delete(listener); },
      };
    },
    removeChannel: (channel: { remove: () => void }) => channel.remove(),
  },
}));

const uuid = (n: number) => "13000000-0000-4000-8000-" + String(n).padStart(12, "0");
const conversationId = uuid(100);
const row = (n: number, role: SupportMessage["role"], content: string): SupportMessage => ({
  id: uuid(n), role, content, created_at: new Date(Date.UTC(2026, 11, 27, 8, 0, n)).toISOString(),
});
const first = row(1, "ai", "Чем помочь?");
const question = row(2, "user", "оператор");
const handoff = row(3, "system", "Ваш вопрос сохранён в чате СИНТАГМЫ. Ответ оператора можно проверить здесь.");
const operator = row(4, "operator", "Уточните название раздела.");
const history = (messages: SupportMessage[], status: SupportStatus = "human") => ({
  data: { conversationId, status, unread_for_user: 0, messages }, error: null,
});
// The HTTP acknowledgement has no message UUID. Only history and Realtime carry persisted IDs.
const acknowledgement = { data: { conversationId, status: "human", aiResponse: handoff.content }, error: null };
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, finish: (value: T) => act(async () => { resolve(value); await promise; }) };
}
const input = () => screen.getByLabelText("Сообщение в поддержку");
const count = (message: SupportMessage) => screen.queryAllByText(message.content, { exact: true })
  .filter(node => node.tagName !== "TEXTAREA").length;
function emit(message: SupportMessage) {
  expect(mock.onInsert.size).toBe(1);
  act(() => mock.onInsert.forEach(fn => fn({ new: { ...message, conversation_id: mock.expectedThread } })));
}
function send(value: string) {
  fireEvent.change(input(), { target: { value } });
  fireEvent.keyDown(input(), { key: "Enter" });
}
const sends = () => mock.invoke.mock.calls.filter(([, args]) => args.body.action !== "history");
const app = () => (
  <Identity.Provider value={mock.user}>
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      initialEntries={[mock.user ? "/admin" : "/help?chat=support"]}><SupportChatWidget /></MemoryRouter>
  </Identity.Provider>
);
async function openExisting(initial = [first], guest = false) {
  if (guest) {
    mock.user = null;
    localStorage.setItem(CONVERSATION_ID_KEY, conversationId);
    localStorage.setItem(GUEST_TOKEN_KEY, "synthetic-guest");
  }
  const response = pending<typeof acknowledgement | { data: null; error: Error }>();
  const refresh = pending<ReturnType<typeof history> | { data: null; error: Error }>();
  let reads = 0;
  mock.invoke.mockImplementation((name, { body }) => {
    if (name !== "support-chat") throw new Error("Unexpected function");
    if (body.action !== "history") return response.promise;
    return ++reads === 1 ? Promise.resolve(history(initial, "ai")) : refresh.promise;
  });
  const root = render(app());
  if (!guest) {
    await waitFor(() => expect(mock.onInsert.size).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "Открыть чат поддержки" }));
  }
  expect(await screen.findByText(first.content)).toBeVisible();
  expect(input()).toBeEnabled();
  return { response, refresh, reads: () => reads, root };
}

const originalScroll = Element.prototype.scrollIntoView;
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  mock.user = { id: uuid(101) };
  mock.expectedThread = conversationId;
  mock.lookup.mockResolvedValue({ data: { id: conversationId, status: "ai" }, error: null });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network disabled in widget tests")));
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  mock.onInsert.clear();
  localStorage.clear();
  Element.prototype.scrollIntoView = originalScroll;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("support chat reconciliation in an existing conversation", () => {
  it("shows a single admin question even when its INSERT arrives before invoke and repeats after history", async () => {
    const f = await openExisting();
    send(question.content);
    expect(sends()[0][1].body).toMatchObject({ source: "admin", conversationId, message: question.content });
    expect(count(question)).toBe(1);
    emit(question);
    expect(count(question)).toBe(1);
    emit(handoff);
    await f.response.finish(acknowledgement);
    expect(f.reads()).toBe(2);
    await f.refresh.finish(history([first, question, handoff]));
    emit(question);
    emit(handoff);
    expect(count(question)).toBe(1);
    expect(count(handoff)).toBe(1);
    expect(screen.getByText("Оператор отвечает")).toBeVisible();
    expect(sends()).toHaveLength(1);
  });

  it("reconciles from history without Realtime, then ignores late INSERTs with the same IDs", async () => {
    const f = await openExisting();
    send(question.content);
    await f.response.finish(acknowledgement);
    expect(f.reads()).toBe(2);
    await f.refresh.finish(history([first, question, handoff]));
    expect(count(question)).toBe(1);
    expect(count(handoff)).toBe(1);
    emit(handoff);
    emit(question);
    expect(count(question)).toBe(1);
    expect(count(handoff)).toBe(1);
  });

  it("keeps an operator reply that arrives during a delayed history read", async () => {
    const f = await openExisting();
    send(question.content);
    await f.response.finish(acknowledgement);
    expect(f.reads()).toBe(2);
    emit(operator);
    expect(count(operator)).toBe(1);
    await f.refresh.finish(history([first, question, handoff]));
    expect(count(operator)).toBe(1);
    expect(count(question)).toBe(1);
    expect(count(handoff)).toBe(1);
    emit(operator);
    expect(count(operator)).toBe(1);
  });

  it("retains two distinct persisted questions with identical content", async () => {
    const prior = row(0, "user", question.content);
    const f = await openExisting([prior, first]);
    send(question.content);
    emit(prior);
    expect(count(question)).toBe(2);
    emit(question);
    expect(count(question)).toBe(2);
    await f.response.finish(acknowledgement);
    await f.refresh.finish(history([prior, first, question, handoff]));
    emit(prior);
    emit(question);
    expect(count(question)).toBe(2);
    expect(sends()).toHaveLength(1);
  });

  it("does not consume a typed draft when the separate operator button is used", async () => {
    const f = await openExisting();
    const draft = "Несохранённые подробности";
    fireEvent.change(input(), { target: { value: draft } });
    fireEvent.click(screen.getByRole("button", { name: "Связаться с оператором" }));
    const request = row(2, "user", "Прошу связать с оператором поддержки.");
    expect(sends()[0][1].body.message).toBe(request.content);
    emit(request);
    await f.response.finish(acknowledgement);
    await f.refresh.finish(history([first, request, handoff]));
    expect(input()).toHaveValue(draft);
    expect(count(request)).toBe(1);
    expect(sends()).toHaveLength(1);
  });

  it("refreshes a guest's protected history without any authenticated subscription", async () => {
    const f = await openExisting([first], true);
    send(question.content);
    await f.response.finish(acknowledgement);
    expect(f.reads()).toBe(2);
    await f.refresh.finish(history([first, question, handoff]));
    expect(mock.onInsert.size).toBe(0);
    expect(mock.lookup).not.toHaveBeenCalled();
    expect(mock.invoke.mock.calls.at(-1)?.[1]).toMatchObject({
      headers: { Authorization: "" }, body: { action: "history", conversationId, guestToken: "synthetic-guest" },
    });
    expect(count(question)).toBe(1);
    expect(count(handoff)).toBe(1);
    expect(sends()).toHaveLength(1);
  });

  it("does not resend or duplicate a confirmed INSERT after a lost HTTP response", async () => {
    const f = await openExisting();
    send(question.content);
    emit(question);
    await f.response.finish({ data: null, error: new Error("network unavailable") });
    await f.refresh.finish(history([first, question]));
    expect(count(question)).toBe(1);
    expect(input()).toHaveValue("");
    expect(sends()).toHaveLength(1);
  });

  it("keeps an unconfirmed draft editable when the send failed before the insert", async () => {
    const f = await openExisting();
    send(question.content);
    await f.response.finish({ data: null, error: new Error("offline") });
    await f.refresh.finish(history([first], "ai"));
    expect(input()).toBeEnabled();
    expect(input()).toHaveValue(question.content);
    expect(count(question)).toBe(0);
    expect(sends()).toHaveLength(1);
  });

  it("retries only history after a successful send and retains the next unsent draft", async () => {
    const f = await openExisting();
    send(question.content);
    await f.response.finish(acknowledgement);
    await f.refresh.finish({ data: null, error: new Error("read unavailable") });
    const retry = screen.getByRole("button", { name: "Обновить переписку" });
    expect(count(question)).toBe(1);
    expect(input()).toBeEnabled();
    const draft = "К этому вопросу ещё уточнение";
    fireEvent.change(input(), { target: { value: draft } });
    mock.invoke.mockResolvedValueOnce(history([first, question, handoff, operator]));
    fireEvent.click(retry);
    expect(await screen.findByText(operator.content)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Обновить переписку" })).toBeNull();
    expect(input()).toHaveValue(draft);
    expect(count(question)).toBe(1);
    expect(count(handoff)).toBe(1);
    expect(sends()).toHaveLength(1);
    expect(mock.invoke.mock.calls.map(([, { body }]) => body.action ?? "send"))
      .toEqual(["history", "send", "history", "history"]);
  });

  it("starts a guest thread once, then reads by the returned id and the same guest capability", async () => {
    mock.user = null;
    mock.invoke.mockResolvedValueOnce(acknowledgement).mockResolvedValueOnce(history([question, handoff]));
    render(app());
    await waitFor(() => expect(input()).toBeEnabled());
    expect(mock.invoke).not.toHaveBeenCalled();
    expect(localStorage.getItem(CONVERSATION_ID_KEY)).toBeNull();
    send(question.content);
    expect(await screen.findByText(handoff.content)).toBeVisible();
    const token = localStorage.getItem(GUEST_TOKEN_KEY);
    expect(token).toBeTruthy();
    expect(localStorage.getItem(CONVERSATION_ID_KEY)).toBe(conversationId);
    expect(mock.invoke).toHaveBeenCalledTimes(2);
    const [post, read] = mock.invoke.mock.calls.map(([, args]) => args);
    expect(post).toMatchObject({ headers: { Authorization: "" }, body: { guestToken: token, message: question.content } });
    expect(post.body.conversationId ?? null).toBeNull();
    expect(read).toMatchObject({ headers: { Authorization: "" }, body: { action: "history", conversationId, guestToken: token } });
    expect(count(question)).toBe(1);
    expect(mock.onInsert.size).toBe(0);
    expect(mock.lookup).not.toHaveBeenCalled();
  });

  it("rejects foreign inserts and isolates old drafts, late events and pending history on identity change", async () => {
    const f = await openExisting();
    const otherId = uuid(200);
    const oldChannel = [...mock.onInsert][0];
    const draft = "Черновик первого администратора";
    fireEvent.change(input(), { target: { value: draft } });
    act(() => oldChannel({ new: { ...operator, conversation_id: otherId } }));
    expect(count(operator)).toBe(0);
    expect(input()).toHaveValue(draft);
    fireEvent.click(screen.getByRole("button", { name: "Связаться с оператором" }));
    await f.response.finish(acknowledgement);
    expect(f.reads()).toBe(2);

    const other = row(10, "ai", "История второго администратора");
    mock.user = { id: uuid(201) };
    mock.expectedThread = otherId;
    mock.lookup.mockResolvedValueOnce({ data: { id: otherId, status: "ai" }, error: null });
    mock.invoke.mockResolvedValueOnce({ data: { ...history([other], "ai").data, conversationId: otherId }, error: null });
    f.root.rerender(app());
    await waitFor(() => expect(mock.invoke.mock.calls.at(-1)?.[1].body).toMatchObject({ action: "history", conversationId: otherId }));
    fireEvent.click(screen.getByRole("button", { name: "Открыть чат поддержки" }));
    expect(await screen.findByText(other.content)).toBeVisible();
    expect(mock.onInsert.has(oldChannel)).toBe(false);
    act(() => oldChannel({ new: { ...operator, conversation_id: conversationId } }));
    const newReply = row(11, "operator", "Ответ второму администратору");
    emit(newReply);
    await f.refresh.finish(history([first, handoff, operator]));
    expect(input()).toHaveValue("");
    expect(count(first) + count(handoff) + count(operator)).toBe(0);
    expect(count(other)).toBe(1);
    expect(count(newReply)).toBe(1);
    expect(sends()).toHaveLength(1);
  });

  it("preserves two deliberate identical sends and deduplicates only their repeated server IDs", async () => {
    const f = await openExisting();
    send(question.content);
    await f.response.finish(acknowledgement);
    await f.refresh.finish(history([first, question, handoff]));
    expect(input()).toBeEnabled();
    const second = row(5, "user", question.content);
    const ack = pending<{ data: { conversationId: string; status: string; aiResponse: null }; error: null }>();
    mock.invoke.mockReturnValueOnce(ack.promise).mockResolvedValueOnce(history([first, question, handoff, second]));
    send(second.content);
    emit(question);
    emit(second);
    expect(count(question)).toBe(2);
    await ack.finish({ data: { conversationId, status: "human", aiResponse: null }, error: null });
    emit(question);
    emit(second);
    expect(count(question)).toBe(2);
    expect(count(handoff)).toBe(1);
    expect(sends().map(([, args]) => args.body.message)).toEqual([question.content, second.content]);
    expect(mock.invoke.mock.calls.at(-1)?.[1].body).toMatchObject({ action: "history", conversationId });
  });
});
