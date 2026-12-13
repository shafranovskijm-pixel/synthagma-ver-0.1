import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseIndex } from "@/lib/practiceReleaseIndex";
import { WORKBOOK_TYPE } from "@/lib/practiceWorkbook";
import { OwnPracticeShortcut } from "../OwnPracticeShortcut";

const mock = vi.hoisted(() => ({ from: vi.fn(), auth: vi.fn(), permissions: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: mock.auth }));
vi.mock("@/hooks/useStaffPermissions", () => ({ useStaffPermissions: mock.permissions }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));

const org = "cdd87239-1b04-47c9-8cd6-7ad57af4c54b";
const access = { organizationId: org, loading: false, error: null, isOrgOwner: true,
  can: () => true, canSeeOrgTab: () => true, canSeeAdminTab: () => true };
const open = vi.fn();
const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
  abortSignal: vi.fn().mockReturnThis(), maybeSingle: vi.fn() };
const props = { userId: "owner", organizationId: org, requestVersion: 1, area: "Б.9.3", onOpen: open };
const view = (changes: Partial<typeof props> & {isAdminView?: boolean;confirmedAdminOrgId?: string | null} = {}) =>
  <OwnPracticeShortcut {...props} {...changes}>Обычный поиск</OwnPracticeShortcut>;
function course(area = props.area) {
  const releases = releaseIndex.filter(r => r.code === area);
  const title = area === "Б.1.1" ? "Требования промышленной безопасности в химической, нефтехимической и нефтеперерабатывающей промышленности"
    : area === "Б.2.1" ? "Требования промышленной безопасности в нефтяной и газовой промышленности"
    : "Требования промышленной безопасности к подъёмным сооружениям";
  return { id: releases[0].course, organization_id: org, title, is_published: true, source_course_id: null, source_order_id: null,
    practice: releases.map(r => ({ id: r.document, name: r.label, course_id: r.course, type: WORKBOOK_TYPE,
      visible_to_students: true, module_id: null, file_url: null, library_category: null,
      library_document_id: null, allow_download: false })) };
}
const settle = () => act(async () => {
  await vi.advanceTimersByTimeAsync(300);
  await vi.dynamicImportSettled();
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-13T08:00:00Z"));
  vi.clearAllMocks();
  mock.auth.mockReturnValue({ user: { id: "owner" }, userRole: "organization", loading: false });
  mock.permissions.mockReturnValue(access);
  mock.from.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({ data: course() });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Поиск тренажёра своей организации", () => {
  it.each(["Б.1.1", "Б.2.1", "Б.9.1", "Б.9.3", "Б.9.5", "Б.9.6", "Б.9.8"])("открывает свою программу по %s", async area => {
    const data = course(area);
    query.maybeSingle.mockResolvedValue({ data });
    render(view({ area }));
    await settle();
    expect(mock.from).toHaveBeenCalledTimes(1);
    expect(mock.from).toHaveBeenCalledWith("courses");
    expect(query.select.mock.calls[0][0]).not.toMatch(/description|\*|questions|answers/);
    expect(query.eq).toHaveBeenCalledWith("organization_id", org);
    expect(query.eq).toHaveBeenCalledWith("id", data.id);
    expect(query.in).toHaveBeenCalledWith("practice.id", data.practice.map(d => d.id));
    fireEvent.click(screen.getByRole("button", { name: "Открыть свой курс " + area.slice(0, 3) }));
    expect(open).toHaveBeenCalledWith(data.id);
  });

  it("не делает запрос при переборе, неполном шифре, смене организации или недостатке прав", async () => {
    const { rerender } = render(view());
    rerender(view({ area: "Б.9.8" }));
    for (const change of [{ area: "" }, { area: "Б.9" }, { area: "Б.9.30" }, { organizationId: "other" }, { userId: "other" }]) {
      rerender(view(change));
      await settle();
    }
    mock.permissions.mockReturnValue({ ...access, can: (p: string) => p !== "courses.write" });
    rerender(view());
    await settle();
    expect(mock.from).not.toHaveBeenCalled();
    expect(screen.getByText("Обычный поиск")).toBeTruthy();
  });

  it("различает разрешённый админпросмотр и обычный вход", async () => {
    mock.auth.mockReturnValue({ user: { id: "owner" }, userRole: "admin", loading: false });
    mock.permissions.mockReturnValue({ ...access, organizationId: null });
    const { rerender } = render(view());
    await settle();
    expect(mock.from).not.toHaveBeenCalled();
    rerender(view({ isAdminView: true, confirmedAdminOrgId: org }));
    await settle();
    expect(screen.getByRole("button")).toBeTruthy();
    for (const confirmedAdminOrgId of [null,undefined,"other"]) {
      rerender(view({isAdminView:true,confirmedAdminOrgId}));
      expect(screen.queryByRole("button")).toBeNull();
      await settle();
    }
    expect(mock.from).toHaveBeenCalledTimes(1);
    mock.permissions.mockReturnValue({ ...access, organizationId: null, canSeeAdminTab: () => false });
    rerender(view({ isAdminView: true, confirmedAdminOrgId: org }));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("не предлагает другой курс, черновик, копию, скрытый или чужой документ, архив и ошибку чтения", async () => {
    const data = course();
    const doc = data.practice[0];
    const oil = course("Б.2.1");
    const { rerender } = render(view({ area: "" }));
    const cases = [{ organization_id: "other" }, { id: "other" }, { title: "Б.9.3" }, { is_published: false },
      { source_course_id: "original" }, { source_order_id: "order" }, { practice: [] }, { practice: [doc, doc] },
      ...[{ name: "other" }, { type: "pdf" }, { visible_to_students: false }, { allow_download: true },
        { file_url: "foreign" }, { course_id: "other" }, { id: "other" }, { module_id: "other" }]
        .map(change => ({ practice: [{ ...doc, ...change }] }))];
    for (const [i, change] of cases.entries()) {
      query.maybeSingle.mockResolvedValue({ data: { ...data, ...change } });
      rerender(view({ requestVersion: 10 + i }));
      await settle();
      expect(screen.queryByRole("button")).toBeNull();
    }
    query.maybeSingle.mockResolvedValue({ data: { ...oil, practice: oil.practice.slice(0, 1) } });
    rerender(view({ area: "Б.2.1" }));
    await settle();
    expect(screen.queryByRole("button")).toBeNull();
    query.maybeSingle.mockRejectedValueOnce(new Error("offline"));
    rerender(view());
    await settle();
    expect(screen.getByText("Обычный поиск")).toBeTruthy();
  });

  it("сразу убирает прежний результат и игнорирует запоздалый ответ", async () => {
    const { rerender } = render(view());
    await settle();
    expect(screen.getByRole("button")).toBeTruthy();
    let finish!: () => void;
    query.maybeSingle.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ data: course() }); }));
    rerender(view({ requestVersion: 2 }));
    expect(screen.queryByRole("button")).toBeNull();
    await settle();
    rerender(view({ userId: "other" }));
    expect(query.abortSignal.mock.calls[1][0].aborted).toBe(true);
    await act(async () => { finish(); });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("снимает ссылку по истечении срока редакции", async () => {
    vi.setSystemTime(new Date("2026-12-31T20:59:59Z"));
    render(view());
    await settle();
    expect(screen.getByRole("button")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(700); });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
