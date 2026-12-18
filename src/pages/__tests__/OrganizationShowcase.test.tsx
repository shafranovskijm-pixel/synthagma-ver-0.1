import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { HelmetProvider } from "react-helmet-async";
import OrganizationShowcase from "../OrganizationShowcase";
import { publicCoursePath } from "@/lib/publicCoursePath";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from } }));

const courses = Array.from({ length: 14 }, (_, i) => ({
  id: "dfa53608-1413-44cd-b638-" + String(i + 1).padStart(12, "0"),
  title: "Программа " + (i + 1), slug: null, description: null, duration: "16 ч",
  price: i === 0 ? 100 : 0, cover_image_url: null, accent_color: null,
}));
const school = {
  public_slug: "school-1", name: "Учебный центр", description: null, logo_url: null,
  is_platform: false, courses,
};
function open() {
  render(<HelmetProvider><MemoryRouter initialEntries={["/o/school-1"]}>
    <Routes><Route path="/o/:slug" element={<OrganizationShowcase />} /></Routes>
  </MemoryRouter></HelmetProvider>);
}
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("reads one exact public school without table access and links every tenant course by ID", async () => {
  rpc.mockResolvedValue({ data: school, error: null });
  open();
  const cards = await screen.findAllByRole("link");
  expect(rpc).toHaveBeenCalledExactlyOnceWith("public_organization_showcase", { p_slug: "school-1" });
  expect(from).not.toHaveBeenCalled();
  expect(cards).toHaveLength(14);
  courses.forEach((course, index) => {
    expect(cards[index]).toHaveTextContent(course.title);
    expect(cards[index]).toHaveAttribute("href", `/course/${course.id}/landing`);
  });
  fireEvent.click(screen.getByRole("button", { name: /Платные/ }));
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

it("retains literal slugs and the existing platform edition fallback", () => {
  expect(publicCoursePath({ ...courses[0], slug: "slug-a" }, false)).toBe("/c/slug-a");
  expect(publicCoursePath(courses[0], true)).toBe("/c/" + courses[0].id);
  expect(publicCoursePath({ ...courses[0], slug: " " }, false)).toBe("/course/" + courses[0].id + "/landing");
});

it("shows missing only when lookup succeeded with no match", async () => {
  rpc.mockResolvedValue({ data: null, error: null });
  open();
  expect(await screen.findByText("Школа не найдена")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps an empty catalogue distinct from a missing school", async () => {
  rpc.mockResolvedValue({ data: { ...school, courses: [] }, error: null });
  open();
  expect(await screen.findByText(/пока нет опубликованных курсов/)).toBeVisible();
});

it.each([
  { data: null, error: { message: "private internal details" } },
  { data: { ...school, public_slug: "another" }, error: null },
  { data: { ...school, courses: [{}] }, error: null },
])("offers a safe retry on errors and never renders unrelated rows", async failure => {
  rpc.mockResolvedValueOnce(failure).mockResolvedValueOnce({ data: school, error: null });
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось загрузить каталог");
  expect(screen.queryByText(/Школа не найдена|private internal details/)).toBeNull();
  expect(screen.queryAllByRole("link")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Попробовать снова" }));
  expect(await screen.findAllByRole("link")).toHaveLength(14);
});
