import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { releaseIndex } from "@/lib/practiceReleaseIndex";
import { matchesEnrollmentCourse, useEnrollmentPractice } from "../EnrollmentPractice";
import { EnrollDialog } from "../EnrollDialog";
import { StudentCoursesEnrollDialog } from "../StudentCoursesEnrollDialog";

const api = vi.hoisted(() => ({
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), in: vi.fn(), abortSignal: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: api }));

const edition = releaseIndex.find(r => r.code === "Б.9.3")!;
const copy = {
  id: "copy", title: "Требования промышленной безопасности к подъемным сооружениям (копия)",
  source_course_id: edition.course, is_published: true,
};
const doc = {
  id: "local", course_id: copy.id, type: "practice_workbook_v1", name: edition.label,
  visible_to_students: true, file_url: null, library_document_id: null, library_category: null,
};
const row = { ...copy, organization_id: "org", practice: [doc] };
const response = { data: [row], error: null };
const opts = {
  open: true, organizationId: "org", courses: [copy], onOpenChange: vi.fn(),
  isEnrolling: false, getCategoryById: () => undefined, onEnroll: vi.fn(),
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-14T08:00:00Z"));
  for (const method of [api.from, api.select, api.eq, api.in]) method.mockReturnValue(api);
  api.abortSignal.mockResolvedValue(response);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("labels the copy and sends its own ID from the learner card", async () => {
  render(<StudentCoursesEnrollDialog {...opts} results={[]} />);
  await screen.findByText("Тренажёр · Б.9.3");
  const search = screen.getByRole("textbox");
  fireEvent.change(search, { target: { value: "Б.9.1" } });
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.change(search, { target: { value: "B 9 3" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: /Добавить выбранные/ }));
  expect(opts.onEnroll).toHaveBeenCalledExactlyOnceWith(["copy"]);
  expect(api.abortSignal).toHaveBeenCalledTimes(1);
  expect(api.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(api.eq).toHaveBeenCalledWith("is_published", true);
  expect(api.in).toHaveBeenCalledWith("id", ["copy"]);
  expect(api.select.mock.calls[0][0]).not.toContain("description");
});

it("a selection in the multi-learner picker cannot submit a course hidden by a new area search", async () => {
  render(<EnrollDialog {...opts} selectedCount={2} categories={[]} />);
  const label = await screen.findByText("Тренажёр · Б.9.3");
  fireEvent.click(label);
  const submit = screen.getByRole("button", { name: "Зачислить на курс" });
  expect(submit).toBeEnabled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Б.9.8" } });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Б.9.3" } });
  fireEvent.click(screen.getByText("Тренажёр · Б.9.3"));
  fireEvent.click(submit);
  expect(opts.onEnroll).toHaveBeenCalledExactlyOnceWith("copy");
});

it("does not fetch on closed or ordinary courses and ignores late results across organizations", async () => {
  let finish!: (value: typeof response) => void;
  api.abortSignal.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const h = renderHook(({ open, org, title }) => useEnrollmentPractice(open, org, [{ ...copy, title }]),
    { initialProps: { open: false, org: "org", title: copy.title } });
  h.rerender({ open: true, org: "org", title: "Новая программа" });
  expect(api.from).not.toHaveBeenCalled();
  h.rerender({ open: true, org: "org", title: copy.title });
  await waitFor(() => expect(api.abortSignal).toHaveBeenCalledTimes(1));
  h.rerender({ open: true, org: "other", title: copy.title });
  await waitFor(() => expect(h.result.current.notice).toBeNull());
  expect(api.abortSignal.mock.calls[0][0].aborted).toBe(true);
  await act(async () => { finish(response); });
  expect(h.result.current.codes.size).toBe(0);
});

it.each([
  { organization_id: "other" }, { source_course_id: null }, { is_published: false }, { title: "Изменён" },
  { practice: [] }, { practice: [doc, { ...doc, id: "duplicate" }] },
  { practice: [{ ...doc, visible_to_students: false }] }, { practice: [{ ...doc, course_id: edition.course }] },
  { practice: [{ ...doc, library_document_id: "external" }] }, { practice: [{ ...doc, file_url: "file" }] },
])("does not derive a training area from invalid local evidence %#", async patch => {
  api.abortSignal.mockResolvedValue({ data: [{ ...row, ...patch }] });
  const h = renderHook(() => useEnrollmentPractice(true, "org", [copy]));
  await waitFor(() => expect(h.result.current.notice).toBeNull());
  expect(matchesEnrollmentCourse(copy, "Б.9.3", h.result.current.codes)).toBe(false);
  expect(matchesEnrollmentCourse(copy, "Б.9", h.result.current.codes)).toBe(true);
});

it("keeps regular course search on header error and omits expired codes", async () => {
  api.abortSignal.mockResolvedValueOnce({ error: new Error("test"), data: null });
  const h = renderHook(({ open }) => useEnrollmentPractice(open, "org", [copy]), { initialProps: { open: true } });
  await waitFor(() => expect(h.result.current.notice).toMatch(/Не удалось/));
  expect(matchesEnrollmentCourse(copy, "сооружениям", h.result.current.codes)).toBe(true);
  h.rerender({ open: false });
  vi.mocked(Date.now).mockReturnValue(Date.parse("2027-01-02T00:00:00Z"));
  h.rerender({ open: true });
  await waitFor(() => expect(h.result.current.notice).toBeNull());
  expect(h.result.current.codes.get(copy.id)).toEqual([]);
});
