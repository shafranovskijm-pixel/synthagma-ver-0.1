import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { useStudentDetailCardLogic } from "@/hooks/useStudentDetailCard";

const state = vi.hoisted(() => ({ invoke: vi.fn(), send: vi.fn(), clipboard: vi.fn(), canWrite: true }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "actor-a" }, userRole: "organization", loading: false }) }));
vi.mock("@/utils/safeInvoke", () => ({ safeInvoke: (...args: any[]) => state.invoke(...args) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useStaffPermissions", () => ({ useStaffPermissions: () => ({ can: () => state.canWrite, loading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  functions: { invoke: (...args: unknown[]) => state.send(...args) },
  rpc: async () => ({ data: null, error: null }),
  from: (table: string) => {
    if (table === "student_login_tokens") throw new Error("Direct token table access is forbidden in the UI");
    const response = async () => ({ data: table === "profiles" ? { department: null } : table === "student_frdo_data" ? null : [], error: null });
    const builder: any = { select: () => builder, eq: () => builder, is: () => builder, order: () => builder,
      limit: () => builder, maybeSingle: response, then: (resolve: any, reject: any) => response().then(resolve, reject) };
    return builder;
  },
} }));
const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;
const props = (id = "student-a") => ({ isOpen: true, organizationId: "org-1",
  student: { id, user_id: id, name: id, email: `${id}@example.invalid`, login: id } });
const response = (body: any, token: string | null) => ({ data: { token, user_id: body.user_id, organization_id: body.organization_id }, error: null });
const actions = () => state.invoke.mock.calls.map(([, options]) => options.body.action);
const mailProps = (id = "student-a", email = "learner@example.org") => ({
  ...props(id), student: { ...props(id).student, email },
});
const mailed = (id = "student-a", org = "org-1") =>
  ({ data: { ok: true, user_id: id, organization_id: org }, error: null });
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }

describe("student login links", () => {
  beforeEach(() => {
    state.canWrite = true;
    state.send.mockReset().mockResolvedValue(mailed());
    state.invoke.mockReset().mockImplementation(async (_name, { body }) => response(body, body.action === "get" ? null : "created-token"));
    state.clipboard.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: state.clipboard } });
    vi.mocked(toast.error).mockClear(); vi.mocked(toast.success).mockClear();
  });
  it("sends one scoped email on double click, with a unique request ID and no browser-supplied recipient", async () => {
    const pending = deferred<ReturnType<typeof mailed>>();
    state.send.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useStudentDetailCardLogic(mailProps()), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const click = result.current.sendLoginLinkEmail;
    let first!: Promise<void>;
    act(() => { first = click(); });
    await act(async () => { await click(); });
    expect(result.current.isLoginLinkBusy).toBe(true);
    expect(state.send).toHaveBeenCalledWith("send-student-login-link", {
      body: { user_id: "student-a", organization_id: "org-1", request_id: expect.stringMatching(/^[\da-f-]{36}$/i) },
      timeout: 60_000,
    });
    await act(async () => { pending.resolve(mailed()); await first; await click(); });
    expect(state.send).toHaveBeenCalledOnce();
    expect(actions()).toEqual(["get", "get"]);
    expect(result.current.isLoginLinkBusy).toBe(false);
    expect(result.current.loginEmailNotice).toMatch(/через минуту/);
    expect(toast.success).toHaveBeenCalledOnce();
  });
  it("never retries a lost response and permits a deliberate new attempt only after a minute", async () => {
    state.send.mockRejectedValueOnce(new Error("private transport details"));
    const { result } = renderHook(() => useStudentDetailCardLogic(mailProps()), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    vi.useFakeTimers();
    try {
      await act(async () => { await result.current.sendLoginLinkEmail(); });
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^Отправка не подтверждена/));
      act(() => { vi.advanceTimersByTime(59_999); });
      await act(async () => { await result.current.sendLoginLinkEmail(); });
      expect(state.send).toHaveBeenCalledOnce();
      act(() => { vi.advanceTimersByTime(1); });
      expect(result.current.loginEmailNotice).toBeNull();
      await act(async () => { await result.current.sendLoginLinkEmail(); });
      expect(state.send).toHaveBeenCalledTimes(2);
      expect(state.send.mock.calls[1][1].body.request_id).not.toBe(state.send.mock.calls[0][1].body.request_id);
      expect(toast.success).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });
  it.each([
    [400, "no_email", /действующий email/],
    [401, "", /Сессия/],
    [403, "archived", /в архиве/],
    [403, "forbidden", /Недостаточно прав/],
    [403, "revoked", /отозван/],
    [403, "", /Доступ ограничен/],
    [404, "", /не найден/],
    [409, "already_requested", /через минуту/],
    [429, "recently_requested", /через минуту/],
    [502, "delivery_unknown", /через минуту/],
    [503, "check_failed", /проверить доступ/],
  ] as const)("handles %i %s without raw messages or false success", async (status, code, expected) => {
    state.send.mockResolvedValue({ data: null, error: { context: Response.json({ code, error: "private" }, { status }) } });
    const { result } = renderHook(() => useStudentDetailCardLogic(mailProps()), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => { await result.current.sendLoginLinkEmail(); });
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(expected));
    expect(JSON.stringify(vi.mocked(toast.error).mock.calls)).not.toContain("private");
    expect(toast.success).not.toHaveBeenCalled();
    expect(state.send).toHaveBeenCalledOnce();
    expect(!!result.current.loginEmailNotice).toBe([409, 429, 502].includes(status));
  });
  it("ignores a stale handler and cannot apply A's response to B or unlock B's action", async () => {
    const a = deferred<ReturnType<typeof mailed>>();
    const b = deferred<ReturnType<typeof mailed>>();
    state.send.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const { result, rerender } = renderHook(({ id }) => useStudentDetailCardLogic(mailProps(id)), { initialProps: { id: "a" }, wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const old = result.current.sendLoginLinkEmail;
    let first!: Promise<void>, second!: Promise<void>;
    act(() => { first = old(); });
    rerender({ id: "b" });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => { await old(); });
    act(() => { second = result.current.sendLoginLinkEmail(); });
    await act(async () => { a.resolve(mailed("a")); await first; });
    expect(result.current.isLoginLinkBusy).toBe(true);
    expect(result.current.loginEmailNotice).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    expect(state.send).toHaveBeenCalledTimes(2);
    await act(async () => { b.resolve(mailed("b", "wrong-org")); await second; });
    expect(toast.success).not.toHaveBeenCalled();
    expect(result.current.loginEmailNotice).toMatch(/не подтверждена/);
  });
  it("does not send for read-only staff or to absent and synthetic addresses", async () => {
    state.canWrite = false;
    const { result, rerender } = renderHook(({ email }) => useStudentDetailCardLogic(mailProps("a", email)), {
      initialProps: { email: "learner@example.org" }, wrapper,
    });
    await act(async () => { await result.current.sendLoginLinkEmail(); });
    state.canWrite = true;
    for (const email of ["", "a@student.local", "a@example.invalid"]) {
      rerender({ email });
      await act(async () => { await result.current.sendLoginLinkEmail(); });
      expect(result.current.loginEmailNotice).toMatch(/действующий email/);
    }
    expect(state.send).not.toHaveBeenCalled();
  });
  it("creates through the dedicated endpoint and never invokes email sending", async () => {
    const { result } = renderHook(() => useStudentDetailCardLogic(props()), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => { await result.current.copyAutoLoginLink(); });
    expect(actions()).toEqual(["get", "create"]);
    expect(state.invoke.mock.calls.every(([name]) => name === "student-login-link")).toBe(true);
    expect(state.clipboard).toHaveBeenCalledOnce();
    expect(state.clipboard).toHaveBeenCalledWith(expect.stringContaining("/auto-login?token=created-token"));
  });
  it("waits for the original read and coalesces repeated clicks without creating another token", async () => {
    const pending = deferred<any>();
    state.invoke.mockImplementation(() => pending.promise);
    const { result } = renderHook(() => useStudentDetailCardLogic(props()), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let copy!: Promise<void>;
    act(() => { copy = result.current.copyAutoLoginLink(); });
    await act(async () => { await result.current.copyAutoLoginLink(); });
    await act(async () => { pending.resolve(response({ user_id: "student-a", organization_id: "org-1" }, "existing-token")); await copy; });
    expect(actions()).toEqual(["get"]);
    expect(state.clipboard).toHaveBeenCalledOnce();
    expect(state.clipboard).toHaveBeenCalledWith(expect.stringContaining("existing-token"));
  });
  it("does not turn an initial read failure into a create while the click is waiting", async () => {
    const pending = deferred<any>(); state.invoke.mockImplementation(() => pending.promise);
    const { result } = renderHook(() => useStudentDetailCardLogic(props()), { wrapper });
    let copy!: Promise<void>;
    act(() => { copy = result.current.copyAutoLoginLink(); });
    await act(async () => { pending.resolve({ data: null, error: new Error("Чтение недоступно") }); await copy; });
    expect(actions()).toEqual(["get"]);
    expect(state.clipboard).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Чтение недоступно");
  });
  it("shows a selectable fallback when clipboard access is denied", async () => {
    state.clipboard.mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    const { result } = renderHook(() => useStudentDetailCardLogic(props()), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => { await result.current.copyAutoLoginLink(); });
    expect(result.current.autoLoginCopyFallback).toContain("created-token");
    expect(result.current.isLoginLinkBusy).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("clears the fallback on identity change and ignores a stale handler", async () => {
    state.clipboard.mockRejectedValue(new Error("Denied"));
    const { result, rerender } = renderHook(({ id }) => useStudentDetailCardLogic(props(id)), { initialProps: { id: "student-a" }, wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => { await result.current.copyAutoLoginLink(); });
    const staleCopy = result.current.copyAutoLoginLink;
    rerender({ id: "student-b" });
    expect(result.current.autoLoginCopyFallback).toBeNull();
    state.clipboard.mockClear();
    await act(async () => { await staleCopy(); });
    expect(state.clipboard).not.toHaveBeenCalled();
  });
  it("does not copy A's token when selection changes before creation completes", async () => {
    const pending = deferred<any>();
    state.invoke.mockImplementation(async (_name, { body }) => body.action === "create" ? pending.promise : response(body, null));
    const { result, rerender } = renderHook(({ id }) => useStudentDetailCardLogic(props(id)), { initialProps: { id: "student-a" }, wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let copy!: Promise<void>; act(() => { copy = result.current.copyAutoLoginLink(); });
    rerender({ id: "student-b" });
    await act(async () => { pending.resolve(response({ user_id: "student-a", organization_id: "org-1" }, "token-a")); await copy; });
    expect(state.clipboard).not.toHaveBeenCalled();
    expect(result.current.autoLoginToken).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("refuses a mismatched response and reports server creation failure without clipboard success", async () => {
    state.invoke.mockImplementation(async (_name, { body }) => body.action === "get" ? response(body, null) : response({ ...body, user_id: "wrong" }, "secret"));
    const { result } = renderHook(() => useStudentDetailCardLogic(props()), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => { await result.current.copyAutoLoginLink(); });
    expect(state.clipboard).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Не удалось подтвердить ссылку ученика");
    state.invoke.mockResolvedValue({ data: null, error: new Error("Недостаточно прав") });
    await act(async () => { await result.current.copyAutoLoginLink(); });
    expect(toast.error).toHaveBeenCalledWith("Недостаточно прав");
  });
  it("ignores an old creation after navigating A → B → A", async () => {
    const pending = deferred<any>();
    state.invoke.mockImplementation(async (_name, { body }) => body.action === "create" ? pending.promise : response(body, null));
    const { result, rerender } = renderHook(({ id }) => useStudentDetailCardLogic(props(id)), { initialProps: { id: "student-a" }, wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let copy!: Promise<void>; act(() => { copy = result.current.copyAutoLoginLink(); });
    await waitFor(() => expect(actions()).toContain("create"));
    rerender({ id: "student-b" });
    rerender({ id: "student-a" });
    await act(async () => { pending.resolve(response({ user_id: "student-a", organization_id: "org-1" }, "old-token-a")); await copy; });
    expect(state.clipboard).not.toHaveBeenCalled();
    expect(result.current.autoLoginToken).toBeNull();
    expect(result.current.autoLoginCopyFallback).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });
  it("does not read or create credentials for read-only staff", async () => {
    state.canWrite = false;
    const { result } = renderHook(() => useStudentDetailCardLogic(props()), { wrapper });
    await act(async () => { await result.current.copyAutoLoginLink(); });
    expect(state.invoke).not.toHaveBeenCalled(); expect(state.clipboard).not.toHaveBeenCalled();
  });
  it("uses a scoped revoke action and preserves the token if revocation is unconfirmed", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    state.invoke.mockImplementation(async (_name, { body }) => response(body, "existing-token"));
    const { result } = renderHook(() => useStudentDetailCardLogic(props()), { wrapper });
    await waitFor(() => expect(result.current.autoLoginToken).toBe("existing-token"));
    await act(async () => { await result.current.revokeAutoLoginToken(); });
    expect(result.current.autoLoginToken).toBe("existing-token");
    expect(state.invoke).toHaveBeenLastCalledWith("student-login-link", { body: { action: "revoke", user_id: "student-a", organization_id: "org-1", token: "existing-token" } });
    state.invoke.mockResolvedValue({ data: { revoked: true, user_id: "student-a", organization_id: "org-1" }, error: null });
    await act(async () => { await result.current.revokeAutoLoginToken(); });
    expect(result.current.autoLoginToken).toBeNull();
    vi.mocked(window.confirm).mockRestore();
  });
});
