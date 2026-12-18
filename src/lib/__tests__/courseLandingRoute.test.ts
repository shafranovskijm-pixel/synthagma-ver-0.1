import { beforeEach, describe, expect, it, vi } from "vitest";
import { MARKETPLACE_ORG_ID as owner } from "@/constants/marketplace";
import { resolveCourseLanding } from "../courseLandingRoute";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
const id = (n: number) => "70000000-0000-4000-8000-" + String(n).padStart(12, "0");
const slug = "sintagma-new-dpo-2026-09-pk-01";
const listing = (n: number) => ({ id: id(n + 100), course_id: id(n), organization_id: owner, is_active: true, is_validated: true });
const course = (n: number, previous?: number) => ({
  id: id(n), title: "Одинаковое название", organization_id: owner, is_published: true,
  slug: n === 1 ? slug : null, hidden_from_catalog: false, category: { hidden_from_catalog: false },
  landing_content: previous ? { platform_edition: {
    version: 1, previous_course_id: id(previous), previous_marketplace_id: listing(previous).id,
  } } : null,
});
const learner = (n: number) => ({ course_id: id(n), user_id: id(99), status: "pending" });
let courses: ReturnType<typeof course>[], active: ReturnType<typeof listing>[];
let enrollments: ReturnType<typeof learner>[], requests: ReturnType<typeof learner>[];
let failLookup: boolean;

beforeEach(() => {
  vi.clearAllMocks();
  courses = [course(1), course(2, 1), course(3)];
  active = [listing(2), listing(3)];
  enrollments = []; requests = []; failLookup = false;
  from.mockImplementation((table: string) => {
    const rows = { courses, marketplace_courses: active, enrollments, enrollment_requests: requests }[table];
    const criteria = new Map<string, string | boolean>();
    const filtered = () => rows.filter(row => [...criteria].every(([key, value]) =>
      (key === "landing_content->platform_edition->>previous_course_id"
        ? ("landing_content" in row ? row.landing_content?.platform_edition?.previous_course_id : undefined)
        : row[key]) === value));
    const query = {
      select: () => query,
      eq(key: string, value: string | boolean) { criteria.set(key, value); return query; },
      async in(key: string, values: string[]) { return { data: filtered().filter(row => values.includes(row[key])), error: null }; },
      async maybeSingle() {
        const matches = filtered();
        if (matches.length > 1 || (failLookup && criteria.has("slug"))) return { data: null, error: new Error("unavailable") };
        return { data: matches[0] ?? null, error: null };
      },
    };
    return query;
  });
});

describe("public platform edition landing links", () => {
  it("resolves exact tenant landing links for guests without widening the platform fallback", async () => {
    courses = Array.from({ length: 14 }, (_, i) => ({
      ...course(10 + i), organization_id: id(81), slug: null, title: "Programme " + i,
    }));
    for (const row of courses) {
      expect((await resolveCourseLanding(row.id))?.course).toMatchObject({ id: row.id, title: row.title });
      expect(await resolveCourseLanding(undefined, row.id)).toBeNull();
    }
    expect(from).not.toHaveBeenCalledWith("enrollments");
    expect(from).not.toHaveBeenCalledWith("marketplace_courses");
  });
  it("opens the published edition from /c/UUID with a missing slug", async () => {
    expect((await resolveCourseLanding(undefined, id(2)))?.course.id).toBe(id(2));
  });
  it.each([slug, id(1)])("follows the explicit previous ID for %s without guessing by title", async alias => {
    expect((await resolveCourseLanding(undefined, alias))?.course.id).toBe(id(2));
    active = [listing(1), listing(3)];
    expect((await resolveCourseLanding(undefined, alias))?.course.id).toBe(id(1));
    expect(await resolveCourseLanding(undefined, id(2))).toBeNull();
  });
  it("uses the latest active edition through several releases", async () => {
    courses.push(course(4, 2)); active = [listing(4)];
    expect((await resolveCourseLanding(undefined, slug))?.course.id).toBe(id(4));
  });
  it("preserves assignments, pending requests and an exact preview", async () => {
    enrollments = [learner(1)];
    expect(await resolveCourseLanding(undefined, slug, id(99))).toMatchObject({ enrolled: true, course: { id: id(1) } });
    enrollments = []; requests = [learner(1)];
    expect(await resolveCourseLanding(undefined, slug, id(99))).toMatchObject({ pending: true, course: { id: id(1) } });
    expect((await resolveCourseLanding(id(1)))?.course.id).toBe(id(1));
    expect(from).not.toHaveBeenCalledWith("marketplace_courses");
  });
  it("checks enrollment again on the actual replacement", async () => {
    enrollments = [learner(2)];
    expect(await resolveCourseLanding(undefined, slug, id(99))).toMatchObject({ enrolled: true, course: { id: id(2) } });
  });
  it("preserves literal UUID-shaped tenant slugs and never follows tenant markers", async () => {
    courses.push({ ...course(4, 1), organization_id: id(81), slug: id(2) });
    expect((await resolveCourseLanding(undefined, id(2)))?.course.id).toBe(id(4));
    expect(from).not.toHaveBeenCalledWith("marketplace_courses");
  });
  it("rejects unpublished editions, foreign successors and unvalidated listings", async () => {
    courses[1].is_published = false;
    expect(await resolveCourseLanding(undefined, id(2))).toBeNull();
    courses[1] = { ...course(2, 1), organization_id: id(81) };
    expect((await resolveCourseLanding(undefined, slug))?.course.id).toBe(id(1));
    expect(await resolveCourseLanding(undefined, id(2))).toBeNull();
    courses[1] = course(2, 1); active = [{ ...listing(2), is_validated: false }];
    expect(await resolveCourseLanding(undefined, slug)).toBeNull();
  });
  it("fails closed for cycles and does not retry failed slug lookups as IDs", async () => {
    courses[0] = course(1, 2);
    expect(await resolveCourseLanding(undefined, slug)).toBeNull();
    failLookup = true;
    await expect(resolveCourseLanding(undefined, id(2))).rejects.toThrow("unavailable");
  });
});
