import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ snapshot: vi.fn() }));
vi.mock("@/api/courseReviewer", () => ({ fetchCourseReviewSnapshot: mocks.snapshot }));
import { resolveLoginDestination } from "@/utils/loginDestination";

describe("administrator login with an organization return URL", () => {
  beforeEach(() => mocks.snapshot.mockReset());

  it.each([
    "/organization",
    "/organization?tab=courses",
    "/organization?tab=student-details&studentId=qa#documents",
    "/organization/driving-school?view=students",
    "/organization/",
    "/organization//driving-school",
    "/organization/../organization?tab=courses",
    "/Organization?tab=courses",
    "/organiz%61tion?tab=courses",
    "/organization%2Fdriving-school?view=students",
    "/%6frganization?tab=courses",
  ])("opens the admin panel instead of the organization workspace: %s", async (next) => {
    await expect(resolveLoginDestination("admin-user", "admin", next)).resolves.toBe("/admin");
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });

  it.each([
    "/admin",
    "/admin?tab=organizations#selected",
    "/admin/billing?period=2026-12",
    "/course/11111111-1111-4111-8111-111111111111/learn?lesson=3",
    "/review/course/11111111-1111-4111-8111-111111111111",
    "/student?tab=profile&section=documents",
    "/driving-school?invite=existing-invitation",
    "/organization-directory?tab=courses",
  ])("preserves another explicit safe destination: %s", async (next) => {
    await expect(resolveLoginDestination("admin-user", "admin", next)).resolves.toBe(next);
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });

  it.each([
    null,
    "https://outside.example/organization",
    "//outside.example/organization",
    "/%2Foutside.example/organization",
    "/login?next=%2Forganization",
    "/organization%ZZ",
  ])("uses the normal admin destination when no safe next survives: %s", async (next) => {
    await expect(resolveLoginDestination("admin-user", "admin", next)).resolves.toBe("/admin");
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });

  it.each(["organization", "student", "company", "sales_manager"])(
    "leaves an explicit organization return URL unchanged for role %s", async (role) => {
      const next = "/organization?tab=courses&courseWorkspace=rtn";
      await expect(resolveLoginDestination("non-admin-user", role, next)).resolves.toBe(next);
      expect(mocks.snapshot).not.toHaveBeenCalled();
    },
  );
});
