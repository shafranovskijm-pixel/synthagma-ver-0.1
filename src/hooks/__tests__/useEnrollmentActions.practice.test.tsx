import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useEnrollmentActions } from "../useEnrollmentActions";

const state = vi.hoisted(() => ({
  select: vi.fn(), eq: vi.fn(), in: vi.fn(), maybeSingle: vi.fn(), insert: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => state } }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }));
vi.mock("@/api/students", () => ({
  deleteStudent: vi.fn(),
  fetchStudentsByUserIds: async () => ({ students: [{ user_id: "learner", name: "Ученик" }] }),
}));
vi.mock("@/api/enrollments", () => ({
  insertEnrollmentsVerified: state.insert, EnrollmentPersistenceError: class extends Error {},
}));

const copy = {
  id: "copy", organization_id: "org", title: "Требования промышленной безопасности к подъёмным сооружениям (копия)",
  source_course_id: "3ef04715-2be1-4981-a5c1-c84e6b57087c", is_published: true, description: null, created_at: "",
};
beforeEach(() => {
  vi.resetAllMocks();
  state.select.mockReturnValue(state);
  state.eq.mockReturnValue(state);
  state.in.mockResolvedValue({ data: [], error: null });
});

async function submit(data: unknown) {
  state.maybeSingle.mockResolvedValue({ data, error: null });
  const view = renderHook(() => useEnrollmentActions("org", "Организация", vi.fn(), vi.fn()));
  await act(async () => { await view.result.current.bulkEnroll(copy.id, ["learner"], [copy]); });
}

it.each([null, { ...copy, source_course_id: null }, { ...copy, id: copy.source_course_id },
  { ...copy, is_published: false }, { ...copy, title: "Изменено" }, { ...copy, organization_id: "other" }])
("does not enroll on changed or missing practice course %#", async row => {
  await submit(row);
  expect(state.maybeSingle).toHaveBeenCalledTimes(1);
  expect(state.insert).not.toHaveBeenCalled();
});

it("verifies the current published copy, not the source programme", async () => {
  await submit(copy);
  expect(state.eq).toHaveBeenCalledWith("id", copy.id);
  expect(state.eq).toHaveBeenCalledWith("organization_id", copy.organization_id);
  expect(state.eq).toHaveBeenCalledWith("is_published", true);
  expect(state.insert).toHaveBeenCalledWith([
    { course_id: "copy", user_id: "learner", status: "active", progress: 0 },
  ]);
});
