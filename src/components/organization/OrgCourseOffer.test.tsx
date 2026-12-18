import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MARKETPLACE_ORG_ID } from "@/constants/marketplace";
import { OrgCourseOffer } from "./OrgCourseOffer";
import { OrgShowcaseAndTelegramSection } from "./OrgShowcaseAndTelegramSection";

const fx = vi.hoisted(() => ({
  manager: vi.fn(), load: vi.fn(), save: vi.fn(), mark: vi.fn(), copy: vi.fn(), canWrite: false,
}));
vi.mock("@/api/courseOffers", () => ({
  courseOfferUrl: (slug: string) => "https://example.invalid/o/" + slug + "/kp",
  loadOfferManager: fx.manager, saveCourseOffer: fx.save, markCourseQuote: fx.mark,
}));
vi.mock("@/api/organizationShowcase", () => ({ loadOrganizationShowcase: fx.load }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "user" } }) }));
vi.mock("@/hooks/useStaffPermissions", () => ({
  useStaffPermissions: () => ({
    loading: false, error: null, organizationId: "org", canSeeOrgTab: () => true,
    can: (key: string) => fx.canWrite && key === "settings.write",
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => {
    const query = {
      select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: { public_slug: "school", telegram_notify_enabled: false } }),
    };
    return query;
  },
  functions: { invoke: async () => ({ data: { username: "test_bot" } }) },
} }));

const scope = { actor: "user", organizationId: "org", slug: "school" };
const courses = [{ id: "a", title: "Метрология" }, { id: "b", title: "Аудит" }];
const catalog = { courses, is_platform: false, public_slug: "school" };
const initial = { active: false, revision: 0, course_ids: [], requests: [] };
const live = { ...initial, active: true, revision: 4, course_ids: ["a"] };
const request = {
  id: "quote", course_title: "Запрос на аудит", name: "Учебный пример", email: "test@example.invalid",
  people: 15, created_at: "2026-12-18T08:00:00Z", handled: false,
};
const button = (name: string) => screen.getByRole("button", { name });
const pick = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));
const share = () => screen.queryByRole("link", { name: "Открыть предложение" });
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

beforeEach(() => {
  vi.resetAllMocks();
  fx.canWrite = false;
  fx.manager.mockResolvedValue(initial);
  fx.load.mockResolvedValue(catalog);
  fx.save.mockResolvedValue(1);
  fx.mark.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText: fx.copy }, configurable: true });
});
afterEach(() => {
  cleanup();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

describe("Управление подборкой организации", () => {
  it("shows the manager below the existing storefront only with settings access", async () => {
    const client = new QueryClient();
    const panel = () => <QueryClientProvider client={client}>
      <OrgShowcaseAndTelegramSection organizationId="org" />
    </QueryClientProvider>;
    const { rerender } = render(panel());
    expect(await screen.findByText("Публичная витрина школы")).toBeVisible();
    expect(fx.manager).not.toHaveBeenCalled();
    fx.canWrite = true;
    rerender(panel());
    expect(await screen.findByText("Метрология")).toBeVisible();
    expect(fx.manager).toHaveBeenCalledWith("org");
    expect(fx.load).toHaveBeenCalledWith("school");
    fx.canWrite = false;
    rerender(panel());
    await screen.findByText("Публичная витрина школы");
    expect(screen.queryByText("Коммерческое предложение")).toBeNull();
  });

  it("does not read or manage platform offers, missing slugs or unauthorised scopes", () => {
    const { rerender } = render(<OrgCourseOffer {...scope} organizationId={MARKETPLACE_ORG_ID} />);
    rerender(<OrgCourseOffer {...scope} actor="" />);
    rerender(<OrgCourseOffer {...scope} slug="" />);
    expect(fx.manager).not.toHaveBeenCalled();
    expect(fx.load).not.toHaveBeenCalled();
  });

  it("selects from visible courses, searches, orders and shares only after a confirmed save", async () => {
    render(<OrgCourseOffer {...scope} />);
    const search = await screen.findByRole("searchbox");
    expect(button("Опубликовать подборку")).toBeDisabled();
    expect(share()).toBeNull();
    pick("Метрология");
    fireEvent.change(search, { target: { value: "АУД" } });
    expect(screen.queryByText("Метрология")).toBeNull();
    pick("Аудит");
    fireEvent.click(button("Порядок показа"));
    fireEvent.click(button("Выше — Аудит"));
    expect(button("Выше — Аудит")).toBeDisabled();
    fireEvent.click(button("Опубликовать подборку"));
    expect(share()).toBeNull();
    await screen.findByText("Подборка опубликована.");
    expect(fx.save).toHaveBeenCalledExactlyOnceWith("org", ["b", "a"], true, 0);
    expect(share()).toHaveAttribute("href", "https://example.invalid/o/school/kp");
    fireEvent.click(button("Копировать ссылку"));
    await screen.findByText("Ссылка на предложение скопирована.");
    expect(fx.copy).toHaveBeenCalledWith("https://example.invalid/o/school/kp");

    fireEvent.click(button("Убрать — Аудит"));
    expect(share()).toBeNull();
    fireEvent.click(button("Обновить подборку"));
    expect(fx.save).toHaveBeenLastCalledWith("org", ["a"], true, 1);
    await screen.findByText("Подборка опубликована.");
    expect(share()).toHaveAttribute("href", "https://example.invalid/o/school/kp");
    fireEvent.click(button("Очистить выбор"));
    expect(button("Обновить подборку")).toBeDisabled();
    expect(share()).toBeNull();
    fireEvent.click(button("Отменить изменения"));
    expect(share()).toBeVisible();
  });

  it("blocks a 101st course and permits removing an existing item", async () => {
    const many = Array.from({ length: 101 }, (_, i) => ({ id: String(i), title: "Курс " + i }));
    fx.load.mockResolvedValue({ ...catalog, courses: many });
    fx.manager.mockResolvedValue({ ...live, course_ids: many.slice(0, 100).map(c => c.id) });
    render(<OrgCourseOffer {...scope} />);
    await screen.findByText("Выбрано 100 из 100");
    expect(screen.getByLabelText("Курс 100")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Курс 1"));
    expect(screen.getByLabelText("Курс 100")).toBeEnabled();
  });

  it("turns off the saved selection without persisting a pending draft", async () => {
    fx.manager.mockResolvedValue(live);
    fx.save.mockResolvedValue(5);
    render(<OrgCourseOffer {...scope} />);
    await screen.findByText("Метрология");
    pick("Аудит");
    fireEvent.click(button("Отключить ссылку"));
    expect(fx.save).not.toHaveBeenCalled();
    fireEvent.click(button("Подтвердить отключение"));
    await screen.findByText("Ссылка отключена. Запросы сохранены.");
    expect(fx.save).toHaveBeenCalledWith("org", ["a"], false, 4);
    expect(share()).toBeNull();
    expect(screen.getByLabelText("Аудит")).toBeChecked();
  });

  it("can disable an offer when all selected courses have been withdrawn", async () => {
    fx.manager.mockResolvedValue({ ...live, course_ids: ["hidden"] });
    render(<OrgCourseOffer {...scope} />);
    await screen.findByText(/Скрытых или снятых с публикации курсов — 1/);
    expect(share()).toBeNull();
    fireEvent.click(button("Отключить ссылку"));
    fireEvent.click(button("Подтвердить отключение"));
    await screen.findByText("Ссылка отключена. Запросы сохранены.");
    expect(fx.save).toHaveBeenCalledWith("org", [], false, 4);
  });

  it("never overwrites another editor on a stale revision and offers an explicit reload", async () => {
    fx.manager.mockResolvedValueOnce(live).mockResolvedValue({ ...live, revision: 5, course_ids: ["b"] });
    fx.save.mockRejectedValue(new Error("Подборка изменилась."));
    render(<OrgCourseOffer {...scope} />);
    await screen.findByText("Метрология");
    pick("Аудит");
    fireEvent.click(button("Обновить подборку"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Подборка изменилась.");
    expect(share()).toBeNull();
    fireEvent.click(button("Загрузить сохранённую версию"));
    expect(await screen.findByLabelText("Аудит")).toBeChecked();
    expect(screen.getByLabelText("Метрология")).not.toBeChecked();
    expect(fx.save).toHaveBeenCalledTimes(1);
  });

  it("limits requests to the active workspace and ignores a delayed response", async () => {
    let resolve: (value: unknown) => void;
    fx.manager.mockReturnValueOnce(new Promise(r => { resolve = r; }));
    const { rerender } = render(<OrgCourseOffer {...scope} />);
    rerender(<OrgCourseOffer {...scope} organizationId="other" />);
    await screen.findByText("Метрология");
    resolve({ ...live, requests: [request] });
    await waitFor(() => expect(fx.manager).toHaveBeenLastCalledWith("other"));
    expect(screen.queryByText(request.email)).toBeNull();
    expect(share()).toBeNull();
  });

  it("filters out a failed read, retries and handles and reopens individual requests", async () => {
    fx.load.mockRejectedValueOnce(new Error("raw transport data"));
    fx.manager.mockResolvedValue({ ...live, requests: [request] });
    const { rerender } = render(<OrgCourseOffer {...scope} />);
    await screen.findByRole("alert");
    expect(screen.queryByText(request.email)).toBeNull();
    expect(screen.queryByText("raw transport data")).toBeNull();
    fireEvent.click(button("Повторить загрузку"));
    await screen.findByText(request.email);
    expect(screen.getByText("Учебный пример · 15 чел.")).toBeVisible();
    expect(screen.getByText(request.course_title)).toBeVisible();
    fireEvent.click(button("Обработано"));
    await screen.findByRole("button", { name: "Вернуть в новые" });
    expect(fx.mark).toHaveBeenCalledWith("org", "quote", true);
    fireEvent.click(button("Вернуть в новые"));
    await screen.findByRole("button", { name: "Обработано" });
    expect(fx.mark).toHaveBeenLastCalledWith("org", "quote", false);
    fx.mark.mockRejectedValueOnce(new Error("Transport error"));
    fireEvent.click(button("Обработано"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось изменить статус");
    expect(button("Обработано")).toBeEnabled();
    rerender(<OrgCourseOffer {...scope} actor="other" />);
    expect(screen.queryByText(request.email)).toBeNull();
    await screen.findByText(request.email);
  });

  it("refreshes the inbox without discarding edits or giving them another revision", async () => {
    fx.manager.mockResolvedValueOnce(live).mockResolvedValueOnce({ ...live, requests: [request] })
      .mockResolvedValueOnce({ ...live, revision: 5 });
    render(<OrgCourseOffer {...scope} />);
    await screen.findByText("Метрология");
    pick("Аудит");
    fireEvent.click(button("Обновить запросы"));
    await screen.findByText(request.email);
    expect(screen.getByLabelText("Аудит")).toBeChecked();
    fireEvent.click(button("Обновить запросы"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Другой сотрудник изменил предложение");
    expect(screen.queryByText(request.email)).toBeNull();
    expect(fx.save).not.toHaveBeenCalled();
  });
});
