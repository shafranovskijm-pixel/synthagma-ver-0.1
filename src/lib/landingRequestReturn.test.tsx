import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Login from "@/pages/Login";
import { selectedCoursePricing } from "./courseLandingInquiry";
import { LANDING_REQUEST_ANCHOR, landingRequestLoginHref, takeLandingRequestPricing } from "./landingRequestReturn";

const auth = vi.hoisted(() => ({
  user: null as { id: string } | null,
  signIn: vi.fn(), rpc: vi.fn(), invoke: vi.fn(), from: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: auth.user, userRole: auth.user ? "student" : null, loading: false, signIn: auth.signIn }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: auth.rpc, from: auth.from } }));
vi.mock("@/utils/safeInvoke", () => ({ safeInvoke: auth.invoke }));
vi.mock("@/utils/credentialPrivacy", () => ({ consumeLegacyLoginPrefill: () => null }));
vi.mock("@/api/courseReviewer", () => ({ fetchCourseReviewSnapshot: vi.fn() }));

const route = { courseId: "aaaaaaaa-1111-4000-8000-000000000001", slug: "qa-course" };
const tiers = [{ name: "Обычный", price: 0 }, { name: "Практика", price: 7300 }];
const chosen = selectedCoursePricing(tiers, 1)!;
const href = (path: string) => new URL(path, "https://example.invalid");

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = null;
  auth.signIn.mockResolvedValue({ error: null });
  auth.rpc.mockResolvedValue({ data: [{}], error: null });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

function RouteProbe() {
  const { pathname, search, hash } = useLocation();
  return <output>{pathname + search + hash}</output>;
}

describe("Guest course request return", () => {
  it.each([
    { target: route, path: "/c/qa-course", login: "qa-user" },
    { target: { courseId: route.courseId }, path: "/course/" + route.courseId + "/landing", login: "qa@example.invalid" },
  ])("returns via the actual login page to $path without sending a request", async ({ target, path, login }) => {
    const link = landingRequestLoginHref(target, chosen);
    const page = () => (
      <MemoryRouter initialEntries={[link]}><Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/c/:slug" element={<RouteProbe />} />
        <Route path="/course/:courseId/landing" element={<RouteProbe />} />
      </Routes></MemoryRouter>
    );
    const view = render(page());
    expect(screen.getByRole("link", { name: /Зарегистрировать организацию/ })).toHaveAttribute("href", "/register-organization");
    expect(auth.signIn).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Почта или логин"), { target: { value: login } });
    fireEvent.change(screen.getByLabelText("Пароль"), { target: { value: "synthetic-only" } });
    fireEvent.click(screen.getByRole("button", { name: "Войти" }));
    await waitFor(() => expect(auth.signIn).toHaveBeenCalledOnce());
    auth.user = { id: "qa" };
    view.rerender(page());
    expect(await screen.findByText(path + "#" + LANDING_REQUEST_ANCHOR)).toBeVisible();
    expect(takeLandingRequestPricing(target, tiers)).toEqual(chosen);
    expect(takeLandingRequestPricing(target, tiers)).toBeNull();
    expect(auth.from).not.toHaveBeenCalled();
    expect(auth.invoke).not.toHaveBeenCalled();
  });

  it("carries no visitor fields, contact details or price in next and persists only the public tier preference", () => {
    const input = { ...chosen, phone: "qa-phone", email: "private@example.invalid", comment: "qa-comment" };
    const link = href(landingRequestLoginHref({ ...route, email: input.email } as typeof route, input));
    expect(link.pathname).toBe("/login");
    expect([...link.searchParams]).toEqual([["next", "/c/qa-course#course-request"]]);
    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.getItem(sessionStorage.key(0)!)).not.toMatch(/qa-phone|private@example|qa-comment/);
    expect(takeLandingRequestPricing(route, tiers)).toEqual(chosen);
  });

  it("round trips a non-Latin slug and a zero price without inventing a paid tier", () => {
    const free = selectedCoursePricing(tiers, 0);
    const localized = { ...route, slug: "основы-2026" };
    const url = href(landingRequestLoginHref(localized, free));
    expect(url.searchParams.get("next")).toBe("/c/" + encodeURIComponent(localized.slug) + "#course-request");
    expect(takeLandingRequestPricing(localized, tiers)).toEqual(free);
  });

  it.each([
    { updated: [tiers[0], { ...tiers[1], price: 7100 }] },
    { updated: [tiers[0], { ...tiers[1], name: "Другая программа" }] },
    { updated: [...tiers].reverse() }, { updated: null }, { updated: [] },
  ])("rejects a changed, reordered or unavailable tier", ({ updated }) => {
    landingRequestLoginHref(route, chosen);
    expect(takeLandingRequestPricing(route, updated)).toBeNull();
    expect(takeLandingRequestPricing(route, tiers)).toBeNull();
  });

  it.each([{ ...route, slug: "other" }, { ...route, courseId: "bbbbbbbb-1111-4000-8000-000000000002" }])(
    "does not transfer a preference across public URLs or course editions", other => {
      landingRequestLoginHref(route, chosen);
      expect(takeLandingRequestPricing(other, tiers)).toBeNull();
    },
  );

  it("replacing or omitting the choice clears an older preference", () => {
    landingRequestLoginHref(route, chosen);
    landingRequestLoginHref(route, null);
    expect(takeLandingRequestPricing(route, tiers)).toBeNull();
  });

  it("discards expired choices, even if the course and its prices match", () => {
    const time = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(time);
    landingRequestLoginHref(route, chosen);
    vi.mocked(Date.now).mockReturnValue(time + 30 * 60_000);
    expect(takeLandingRequestPricing(route, tiers)).toBeNull();
  });

  it("keeps a safe login destination when storage is disabled", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("disabled"); });
    const link = href(landingRequestLoginHref(route, chosen));
    expect(link.searchParams.get("next")).toBe("/c/qa-course#course-request");
    expect(takeLandingRequestPricing(route, tiers)).toBeNull();
  });
});
