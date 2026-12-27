import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import HelpCenter from "@/pages/HelpCenter";

const auth = vi.hoisted(() => ({ signedIn: false }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => auth.signedIn ? { user: { id: "qa" }, userRole: "student" } : { user: null },
}));
afterEach(() => {
  auth.signedIn = false;
  cleanup();
});

function mount(embeddedFor?: "student" | "center") {
  return render(<MemoryRouter initialEntries={["/help"]}><HelpCenter embeddedFor={embeddedFor} /></MemoryRouter>);
}

describe("Help tasks and navigation", () => {
  it.each([
    ["забыл пароль", "Не могу войти или забыл пароль"],
    ["НЕ МОГУ ВОЙТИ", "Не могу войти или забыл пароль"],
    ["нет курса в кабинете", "В кабинете нет моего курса"],
    ["создать курс", "Создание курса"],
    ["как создать курс с ИИ", "Как создать курс с ИИ"],
    ["зачислить ученика", "Ученик и зачисление на курс"],
    ["документы группы", "Пакет документов учебной группы"],
    ["выдать документ", "Где работать с документами об обучении?"],
    ["ФРДО", "Как подготовить данные для ФИС ФРДО?"],
    ["не пришло письмо", "Не пришло письмо с доступом"],
  ])("returns an actionable first answer for %s", (term, expected) => {
    mount("student");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: term } });
    const panel = screen.getByRole("region", { name: "Результаты поиска" });
    expect(panel.querySelector(".row")).toHaveAccessibleName(expected);
    expect(screen.queryByText("Частые задачи")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Очистить поиск" }));
    expect(screen.getByRole("heading", { name: "Частые задачи" })).toBeVisible();
  });

  it("keeps the previous registration screenshot optional and explains guest access to company details", () => {
    mount("center");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ИНН" } });
    fireEvent.click(screen.getByRole("button", { name: "Регистрация организации" }));
    expect(screen.getByText(/заполните реквизиты вручную/)).toBeInTheDocument();
    expect(screen.getByText(/Поиск по ИНН доступен после входа/)).toBeInTheDocument();
    expect(screen.getByText("Посмотреть прежний вид формы").closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("link", { name: "Открыть регистрацию" })).toHaveAttribute("href", "/register-organization");
  });

  it("uses a single embedded reader, preserves query and provides the working recovery route", () => {
    mount("student");
    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.queryByRole("contentinfo")).toBeNull();
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "забыл пароль" } });
    fireEvent.click(screen.getByRole("button", { name: "Не могу войти или забыл пароль" }));
    expect(screen.getByRole("link", { name: "Восстановить пароль" })).toHaveAttribute("href", "/login?recovery=1");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Закрыть материал" }));
    expect(screen.getByRole("searchbox")).toHaveValue("забыл пароль");
  });

  it("avoids guest-only redirects from a signed-in profile", () => {
    auth.signedIn = true;
    mount("student");
    fireEvent.click(screen.getByRole("button", { name: "Войти или восстановить пароль" }));
    expect(screen.getByText(/Смена пароля/)).toHaveTextContent("другом профиле браузера");
    expect(screen.queryByRole("link", { name: "Восстановить пароль" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Перейти ко входу" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Закрыть материал" }));
    fireEvent.click(screen.getByRole("button", { name: "Регистрация организации" }));
    expect(screen.getByText(/зарегистрировать другую организацию/)).toHaveTextContent("без входа");
    expect(screen.queryByRole("link", { name: "Открыть регистрацию" })).toBeNull();
  });

  it("preserves tutorials, questions and distinct legal links on the standalone page", () => {
    mount();
    expect(screen.getByRole("banner")).toBeVisible();
    expect(screen.getByRole("contentinfo")).toBeVisible();
    const tabs = screen.getByRole("group", { name: "Вид материалов" });
    const section = tabs.parentElement!;
    expect(within(section).getByRole("button", { name: "Регистрация организации" })).toBeVisible();
    expect(within(section).getByRole("button", { name: "От курса до выпуска группы" })).toBeVisible();
    expect(section.querySelectorAll(".liblist button")).toHaveLength(9);
    fireEvent.click(within(tabs).getByText("Вопросы"));
    expect(section.querySelectorAll(".liblist button")).toHaveLength(21);
    fireEvent.click(within(tabs).getByText("Документы"));
    const addresses = Array.from(section.querySelectorAll(".liblist a"), a => a.getAttribute("href"));
    expect(addresses).toHaveLength(6);
    expect(new Set(addresses).size).toBe(6);
    expect(addresses).toContain("/documents/personal-data-policy");
    expect(screen.getByRole("link", { name: "Стоимость" })).toHaveAttribute("href", "/#pricing");
    expect(screen.queryByRole("link", { name: /924/ })).toBeNull();
  });

  it("distinguishes question banks from a single attempt without generating content", () => {
    mount("center");
    fireEvent.click(screen.getByRole("button", { name: "Создать курс с ИИ" }));
    expect(screen.getByText(/10 для промежуточного теста и 30 для итогового/)).toHaveTextContent("за одну попытку задаётся отдельно");
    fireEvent.click(screen.getByRole("button", { name: "Создание курса" }));
    expect(screen.getByText(/courses\.write/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Назад" }));
    expect(screen.getByText(/10 для промежуточного теста и 30 для итогового/)).toBeVisible();
  });
});
