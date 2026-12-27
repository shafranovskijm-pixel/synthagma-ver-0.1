import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import Blog from "../Blog";
import BlogPost from "../BlogPost";
import Roadmap from "../RoadmapPage";

const calls = vi.hoisted(() => ({ index: vi.fn(), post: vi.fn(), counter: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select() { return this; },
      eq() { return this; },
      single: calls.post,
      order: calls.index,
      update: () => ({ eq: calls.counter }),
    }),
  },
}));
vi.mock("@/components/landing/Footer", () => ({ Footer: () => <footer /> }));
vi.mock("@/components/landing/LandingHeader", () => ({ LandingHeader: () => <header /> }));
vi.mock("@/components/ui/ScrollToTop", () => ({ ScrollToTop: () => null }));

function page(path: string) {
  return render(<HelmetProvider>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/blog" element={<Blog />} />
        <Route path="/blog/:slug" element={<BlogPost />} />
        <Route path="/roadmap" element={<Roadmap />} />
      </Routes>
    </MemoryRouter>
  </HelmetProvider>);
}

const example = {
  slug: "first", title: "Тестовая публикация", id: "local", category: "Гайды",
  content: "Текст для проверки.", created_at: "2026-12-27", published_at: "2026-12-27",
  author: "Редакция", image_url: "/journey/test.jpg",
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (entries: { target: Element; isIntersecting: boolean }[]) => void) {}
    observe(target: Element) { this.callback([{ target, isIntersecting: true }]); }
    unobserve() {}
    disconnect() {}
  });
  calls.index.mockReset();
  calls.post.mockReset();
  calls.counter.mockReset();
});

describe("Public updates", () => {
  it("only links to published data after a retry", async () => {
    calls.index.mockResolvedValueOnce({ error: { message: "offline" } })
      .mockResolvedValueOnce({ data: [example] });
    page("/blog");
    const retry = await screen.findByRole("button", { name: "Загрузить ещё раз" });
    expect(document.querySelector('a[href^="/blog/"]')).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole("heading", { name: example.title })).toBeVisible());
    expect(document.querySelector('a[href="/blog/first"]')).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Тренды" }));
    expect(screen.getByRole("button", { name: "Тренды" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Все статьи" }));
    expect(screen.getByRole("heading", { name: example.title })).toBeInTheDocument();
  });

  it("does not present placeholder articles when the list is empty", async () => {
    calls.index.mockResolvedValue({ data: [] });
    page("/blog");
    expect(await screen.findByRole("link", { name: "Открыть справку" })).toHaveAttribute("href", "/help");
    expect(document.querySelector('a[href^="/blog/"]')).toBeNull();
  });

  it("keeps a readable article when counting a view fails", async () => {
    calls.post.mockResolvedValueOnce({ error: { message: "offline" } }).mockResolvedValueOnce({ data: example });
    calls.counter.mockRejectedValue(new Error("offline counter"));
    page("/blog/first");
    fireEvent.click(await screen.findByRole("button", { name: "Загрузить ещё раз" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: example.title })).toBeVisible());
    expect(screen.queryByText("Статья не найдена")).toBeNull();
    expect(calls.counter).toHaveBeenCalledOnce();
  });

  it("distinguishes an unpublished article from a connectivity failure", async () => {
    calls.post.mockResolvedValue({ error: { code: "PGRST116" } });
    page("/blog/first");
    expect(await screen.findByRole("heading", { name: "Статья не найдена" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Вернуться к блогу" })).toHaveAttribute("href", "/blog");
    expect(screen.queryByText("Загрузить ещё раз")).toBeNull();
    expect(calls.counter).not.toHaveBeenCalled();
  });

  it("separates released changes, plans and support without expired calendar promises", () => {
    page("/roadmap");
    expect(screen.getByRole("heading", { level: 1, name: "Дорожная карта" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Что уже вышло" })).toHaveAttribute("href", "/whats-new");
    expect(screen.getByRole("link", { name: "Предложить улучшение" })).toHaveAttribute("href", "/help?chat=support");
    expect(screen.queryByText(/Q[1-4] 2026/)).toBeNull();
  });
});
