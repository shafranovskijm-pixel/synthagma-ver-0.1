import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useCompanyStudentsManager } from "../useCompanyStudentsManager";

const { from, insert } = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("@/api/enrollments", () => ({
  insertEnrollmentsVerified: insert, EnrollmentPersistenceError: class extends Error {},
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));

const company = { id: "co", name: "Компания", created_at: "", inn: null, kpp: null,
  ogrn: null, address: null, director: null, email: null };
const copy = { id: "copy", title: "Подъёмные сооружения (копия)", organization_id: "org",
  source_course_id: "parent", category_id: "category", is_published: true };
const draft = { ...copy, is_published: false };
const other = { ...copy, id: "other", organization_id: "second" };
const mount = () => renderHook((org: string) => useCompanyStudentsManager(org), { initialProps: "org" });

function reply(rows: unknown[] | Promise<unknown[]>) {
  const response = Promise.resolve(rows).then(data => ({ data, error: null }));
  const chain = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), then: response.then.bind(response) };
  from.mockReturnValueOnce(chain);
  return chain;
}
function delayed() {
  let resolve!: (rows: unknown[]) => void;
  reply(new Promise<unknown[]>(done => { resolve = done; }));
  return resolve;
}
async function selectedCopy() {
  const view = mount();
  const list = reply([copy, { ...draft, id: "draft" }, other]);
  await act(async () => view.result.current.openBulkEnrollDialog(company));
  expect(list.select).toHaveBeenCalledWith(expect.stringContaining("source_course_id"));
  expect(list.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(list.eq).toHaveBeenCalledWith("is_published", true);
  expect(view.result.current.availableCourses).toEqual([copy]);
  act(() => { for (const id of ["draft", other.id, copy.id]) view.result.current.toggleCourseSelection(id); });
  expect(view.result.current.selectedCourseIds).toEqual([copy.id]);
  return view;
}

describe("company enrollment by local course ID", () => {
  beforeEach(() => { from.mockReset(); insert.mockReset(); vi.mocked(toast.info).mockClear(); });

  it("discards a previous organization's late course list", async () => {
    const { result, rerender } = mount();
    const resolve = delayed();
    let pending!: Promise<void>;
    act(() => { pending = result.current.openBulkEnrollDialog(company); });
    rerender("second");
    expect(result.current.showBulkEnrollDialog).toBe(false);
    reply([other]);
    await act(async () => result.current.openBulkEnrollDialog({ ...company, id: "second-co" }));
    await act(async () => { resolve([copy]); await pending; });
    expect(result.current.availableCourses).toEqual([other]);
    expect(result.current.selectedCompanyForEnroll?.id).toBe("second-co");
  });

  it("stops before reading students if the selected copy becomes a draft", async () => {
    const { result } = await selectedCopy();
    const recheck = reply([]);
    reply([]);
    await act(async () => result.current.enrollCompanyToCourses());
    expect(recheck.in).toHaveBeenCalledWith("id", [copy.id]);
    expect(recheck.eq).toHaveBeenCalledWith("is_published", true);
    expect(from).not.toHaveBeenCalledWith("profiles");
    expect(result.current.selectedCourseIds).toEqual([]);
    expect(result.current.availableCourses).toEqual([]);
    expect(insert).not.toHaveBeenCalled();
  });

  it("adds only missing users once to the copy, preserving existing progress", async () => {
    const { result } = await selectedCopy();
    reply([copy]);
    const profiles = reply([{ user_id: "old" }, { user_id: "new" }, { user_id: "new" }]);
    const existing = reply([{ user_id: "old", status: "active", progress: 80 }]);
    await act(async () => result.current.enrollCompanyToCourses());
    expect(profiles.eq).toHaveBeenCalledWith("organization_id", "org");
    expect(profiles.eq).toHaveBeenCalledWith("company_id", company.id);
    expect(existing.eq).toHaveBeenCalledWith("course_id", copy.id);
    expect(insert).toHaveBeenCalledExactlyOnceWith([
      { course_id: copy.id, user_id: "new", status: "active", progress: 0 },
    ]);
  });

  it("reports inaccessible assignments without reactivating them or resetting progress", async () => {
    const { result } = await selectedCopy();
    reply([copy]);
    reply([{ user_id: "expired" }, { user_id: "cancelled" }, { user_id: "active" }]);
    reply([
      { user_id: "expired", status: "active", expires_at: "2021-01-01", progress: 80 },
      { user_id: "cancelled", status: "cancelled" },
      { user_id: "active", status: "cancelled" }, { user_id: "active", status: "active" },
    ]);
    await act(async () => result.current.enrollCompanyToCourses());
    expect(insert).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("карточках учеников: 2"));
  });

  it("does not write after the organization changes during the existing-enrollments read", async () => {
    const { result, rerender } = await selectedCopy();
    reply([copy]);
    reply([{ user_id: "new" }]);
    const resolve = delayed();
    let pending!: Promise<void>;
    act(() => { pending = result.current.enrollCompanyToCourses(); });
    await waitFor(() => expect(from).toHaveBeenCalledWith("enrollments"));
    rerender("second");
    await act(async () => { resolve([]); await pending; });
    expect(insert).not.toHaveBeenCalled();
    expect(result.current.selectedCourseIds).toEqual([]);
  });
});
