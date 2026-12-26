import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ADMIN_THEMES, storeThemeId } from "@/constants/admin-themes";
import { useSwipeGesture } from "@/hooks/useSwipeGesture";
import { applySharedTheme, DEFAULT_THEME_PREFERENCES, restorePersonalTheme } from "@/lib/themePreferences";
import { WorkspaceHero } from "./WorkspaceHero";

vi.mock("@/utils/proxyFetch", () => ({ proxiedAssetUrl: (url: string) => url }));

const props = { workspaceKey: "organization:alice:one", eyebrow: "Учебный центр", title: "Задачи центра" };
const button = (name: string) => screen.getByRole("button", { name });
const chosen = () => screen.getByRole("button", { pressed: true }).getAttribute("aria-label");
function swipe(element: HTMLElement, x: number, y = 60) {
  const end = { clientX: x, clientY: y };
  fireEvent.touchStart(element, { touches: [{ clientX: 180, clientY: 60 }] });
  fireEvent.touchMove(element, { touches: [end] });
  fireEvent.touchEnd(element, { touches: [], changedTouches: [end] });
}

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); localStorage.clear(); });

it("keeps background choices separate from UI mode, personal theme, other centres and users", () => {
  storeThemeId(ADMIN_THEMES[4].id);
  localStorage.setItem(props.workspaceKey, "modern");
  const { rerender } = render(<WorkspaceHero {...props} />);
  expect(chosen()).toBe(ADMIN_THEMES[4].label);
  fireEvent.click(button("Фирменный фон"));
  expect(localStorage.getItem(props.workspaceKey + ":hero")).toBe("brand");
  expect(localStorage.getItem(props.workspaceKey)).toBe("modern");
  expect(localStorage.getItem("visual-theme")).toBe(ADMIN_THEMES[4].id);
  rerender(<WorkspaceHero {...props} workspaceKey="organization:alice:two" />);
  expect(chosen()).toBe(ADMIN_THEMES[4].label);
  rerender(<WorkspaceHero {...props} workspaceKey="organization:bob:one" />);
  expect(chosen()).toBe(ADMIN_THEMES[4].label);
  rerender(<WorkspaceHero {...props} />);
  expect(chosen()).toBe("Фирменный фон");
  rerender(<WorkspaceHero {...props} workspaceKey="" />);
  expect(screen.queryByRole("group")).toBeNull();
});

it("keeps a custom cover first and reachable after paging, preserves fit and position", () => {
  storeThemeId(ADMIN_THEMES[2].id);
  const { container, rerender } = render(
    <WorkspaceHero {...props} coverUrl="/one.jpg" coverPosition="center bottom" coverFit="contain" />,
  );
  expect(chosen()).toBe("Обложка организации");
  expect(container.querySelector("img")?.style.objectPosition).toBe("center bottom");
  expect(container.querySelector("img")?.style.objectFit).toBe("contain");
  fireEvent.click(button("Предыдущий фон"));
  expect(chosen()).toBe(ADMIN_THEMES[ADMIN_THEMES.length - 1].label);
  fireEvent.click(button("Фирменный фон"));
  expect(container.querySelector("img")).toBeNull();
  fireEvent.click(button("Обложка организации"));
  rerender(<WorkspaceHero {...props} coverUrl="/two.jpg" coverPosition="top" />);
  expect(container.querySelector("img")?.style.objectPosition).toBe("center top");
  fireEvent.error(container.querySelector("img")!);
  expect(container.querySelector(".ws-hero-wave")).not.toBeNull();
});

it("keeps swiping available in private browsing without leaking the fallback choice to another centre", () => {
  const unavailable = () => { throw new Error("storage disabled"); };
  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(unavailable);
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(unavailable);
  try {
    const { rerender } = render(<WorkspaceHero {...props} />);
    swipe(screen.getByText(props.title), 15);
    expect(chosen()).toBe(ADMIN_THEMES[0].label);
    rerender(<WorkspaceHero {...props} workspaceKey="organization:alice:two" />);
    expect(chosen()).toBe("Фирменный фон");
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});

it("respects enforced theme and restores the local background without overwriting personal choices", () => {
  const { container } = render(<WorkspaceHero {...props} />);
  fireEvent.click(button("Следующий фон"));
  expect(chosen()).toBe(ADMIN_THEMES[0].label);
  act(() => applySharedTheme({ ...DEFAULT_THEME_PREFERENCES, themeId: ADMIN_THEMES[2].id }));
  expect(screen.queryByRole("group")).toBeNull();
  expect(container.querySelector("img")?.getAttribute("src")).toBe(ADMIN_THEMES[2].bannerUrl);
  swipe(screen.getByText(props.title), 15);
  expect(localStorage.getItem(props.workspaceKey + ":hero")).toBe(ADMIN_THEMES[0].id);
  act(() => restorePersonalTheme());
  expect(chosen()).toBe(ADMIN_THEMES[0].label);
  expect(localStorage.getItem("visual-theme")).toBeNull();
});

it("swipes the hero without navigating, while outside swipes and CTA clicks still work", () => {
  const navigate = vi.fn();
  const action = vi.fn();
  function Page() {
    const ref = useSwipeGesture<HTMLDivElement>({ onSwipeLeft: navigate, onSwipeRight: navigate });
    return <div ref={ref}>
      <WorkspaceHero {...props}><button onClick={action}>Создать курс</button></WorkspaceHero>
      <div>Разделы</div>
    </div>;
  }
  render(<Page />);
  swipe(screen.getByText(props.title), 50);
  expect(chosen()).toBe(ADMIN_THEMES[0].label);
  swipe(screen.getByText(props.title), 280);
  swipe(screen.getByText(props.title), 60, 300);
  swipe(button("Создать курс"), 10);
  fireEvent.click(button("Создать курс"));
  expect(action).toHaveBeenCalledOnce();
  expect(chosen()).toBe("Фирменный фон");
  expect(navigate).not.toHaveBeenCalled();
  swipe(screen.getByText("Разделы"), 50);
  expect(navigate).toHaveBeenCalledOnce();
});
