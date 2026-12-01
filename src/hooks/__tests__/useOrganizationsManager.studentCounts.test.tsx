import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), error: vi.fn(), xlsx: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
vi.mock("@/hooks/useUrlNavigation", () => ({ useUrlQueryState: () => ["", vi.fn()] }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: vi.fn() } }));
vi.mock("@/utils/xlsxHelper", () => ({ getXLSX: mocks.xlsx }));
import { useOrganizationsManager } from "../useOrganizationsManager";
const org = (id: string) => ({ id, name: id, email: id + "@example.invalid", phone: null, inn: null, contact_name: null, created_at: "2026-01-01T00:00:00Z" });
let roster: Array<ReturnType<typeof org>>;
let courseResult: { data: Array<{ organization_id: string }> | null; error: unknown };
beforeEach(() => {
  vi.clearAllMocks(); roster = [org("large"), org("small"), org("empty")];
  courseResult = { data: [{ organization_id: "large" }, { organization_id: "small" }], error: null };
  mocks.from.mockImplementation(table => {
    if (table === "organizations") return { select: () => ({ order: async () => ({ data: roster, error: null }) }) };
    if (table === "courses") return { select: () => ({ in: async () => courseResult }) };
    throw new Error("Unexpected row download or write: " + table);
  });
  mocks.rpc.mockImplementation(async (name, args) => name === "get_decrypted_org_credentials_batch"
    ? { data: [], error: null }
    : { data: [{ active_count: args.p_organization_id === "large" ? 1675 : args.p_organization_id === "small" ? 2 : 0, archived_count: args.p_organization_id === "large" ? 2 : 0, total_count: args.p_organization_id === "large" ? 1677 : args.p_organization_id === "small" ? 2 : 0 }], error: null });
});
describe("admin organization counters integration", () => {
  it("uses authorized roster counts as active badge values, without downloading profiles or counting owners", async () => {
    const { result } = renderHook(() => useOrganizationsManager());
    await waitFor(() => expect(result.current.organizations[0]?.users_count).toBe(1675));
    expect(result.current.organizations.map(o => [o.id, o.users_count, o.archived_users_count])).toEqual([["large", 1675, 2], ["small", 2, 0], ["empty", 0, 0]]);
    expect(mocks.from.mock.calls.map(call => call[0])).toEqual(["organizations", "courses"]);
    expect(mocks.rpc.mock.calls.filter(call => call[0] === "get_organization_students_counts")).toHaveLength(3);
    expect(result.current.organizations[0].courses_count).toBe(1);
  });

  it("retains unknown during load and on forbidden response; retry restores only server-confirmed data", async () => {
    let release!: () => void;
    let failed = true;
    const original = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name, args) => name === "get_organization_students_counts" && args.p_organization_id === "large"
      ? new Promise(resolve => { release = () => resolve(failed ? { data: null, error: { code: "42501" } } : { data: [{ active_count: 1675, archived_count: 2, total_count: 1677 }], error: null }); })
      : original(name, args));
    const { result } = renderHook(() => useOrganizationsManager());
    await waitFor(() => expect(result.current.detailsLoading).toBe(true));
    expect(result.current.organizations[0].users_count).toBeUndefined();
    await act(async () => { release(); });
    await waitFor(() => expect(result.current.detailsLoading).toBe(false));
    expect(result.current.organizations[0].users_count).toBeUndefined();
    expect(result.current.organizations[1].users_count).toBe(2);
    const retry = mocks.error.mock.calls.find(call => call[0] === "Не удалось проверить число учеников")?.[1].action.onClick;
    expect(retry).toBeTypeOf("function");
    failed = false;
    act(() => { retry(); });
    await waitFor(() => expect(result.current.detailsLoading).toBe(true));
    await act(async () => { release(); });
    await waitFor(() => expect(result.current.organizations[0].users_count).toBe(1675));
  });

  it("does not turn a failed course count request into a confirmed zero", async () => {
    courseResult = { data: null, error: { code: "42501" } };
    const { result } = renderHook(() => useOrganizationsManager());
    await waitFor(() => expect(result.current.organizations[0]?.users_count).toBe(1675));
    expect(result.current.organizations.every(o => o.courses_count === undefined)).toBe(true);
  });

  it("exports active pupils with the corrected label and keeps an unavailable count explicit", async () => {
    const original = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name, args) => name === "get_organization_students_counts" && args.p_organization_id === "empty"
      ? Promise.resolve({ data: [], error: null }) : original(name, args));
    const toSheet = vi.fn((_rows: Array<Record<string, unknown>>) => ({}));
    mocks.xlsx.mockResolvedValue({ utils: { json_to_sheet: toSheet, book_new: () => ({}), book_append_sheet: vi.fn() }, writeFile: vi.fn() });
    const { result } = renderHook(() => useOrganizationsManager());
    await waitFor(() => expect(result.current.organizations[0]?.users_count).toBe(1675));
    await act(async () => { await result.current.exportToExcel(); });
    const rows = toSheet.mock.calls[0][0];
    expect(rows[0]["Активных учеников"]).toBe(1675);
    expect(rows[0]).not.toHaveProperty("Сотрудников");
    expect(rows[2]["Активных учеников"]).toBe("Не подтверждено");
  });
});
