import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UsersManager } from "../UsersManager";

const port = vi.hoisted(() => ({ read: vi.fn(), rpc: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: port.rpc,
    from: (table: string) => {
      let columns: string;
      let offset = 0;
      const query = {
        select(value: string) { columns = value; return query; },
        order() { return query; },
        range(from: number) { offset = from; return query; },
        then(resolve: (value: unknown) => void, reject: (reason: unknown) => void) {
          return Promise.resolve(port.read(table, columns, offset)).then(resolve, reject);
        },
      };
      return query;
    },
  },
}));
const start = () => render(<MemoryRouter><UsersManager /></MemoryRouter>);
const profile = { id: "p1", user_id: "u1", full_name: "Л-01", created_at: "2026-12-01", organization_id: "o1" };
const fixtures = {
  profiles: [profile],
  user_roles: [{ user_id: "u1", role: "student" }],
  organizations: [{ id: "o1", name: "Учебный пример" }],
};
const ok = (table: keyof typeof fixtures) => ({ data: fixtures[table], error: null });
const failure = { data: null, error: { code: "42501", message: "private_internal_details" } };

describe("UsersManager directory loading", () => {
  beforeEach(() => { port.read.mockReset().mockImplementation(ok); port.rpc.mockReset(); });

  it.each([failure, {data:null,error:null}, {data:{profiles:[]},error:null}])("does not fall back after a private index error and supports retry", async response => {
    port.rpc.mockResolvedValueOnce(response).mockResolvedValueOnce({
      data: {
        profiles: [{ ...profile, email: null, login: null, avatar_url: null, company_id: null }],
        roles: fixtures.user_roles, organizations: fixtures.organizations,
      },
      error: null,
    });
    render(<MemoryRouter><UsersManager director /></MemoryRouter>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось загрузить пользователей");
    expect(port.rpc).toHaveBeenCalledWith("director_user_index");
    expect(screen.queryByText("Всего")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"Повторить загрузку"}));
    expect(await screen.findByText("Л-01")).toBeInTheDocument();
    expect(port.read).not.toHaveBeenCalled();
    expect(port.rpc).toHaveBeenCalledTimes(2);
  });

  it("keeps an inaccessible list distinct from an empty list, then retries", async () => {
    port.read.mockReturnValueOnce(failure);
    start();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Недостаточно прав");
    expect(alert).not.toHaveTextContent("private_internal_details");
    expect(screen.queryByText("Всего")).not.toBeInTheDocument();
    expect(screen.queryByText("Пользователи не найдены")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Повторить загрузку" }));
    expect(await screen.findByText("Л-01")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(port.read.mock.calls.every(([, fields]) => !fields.includes("generated_password"))).toBe(true);
    expect(port.rpc).not.toHaveBeenCalled();
  });

  it.each(["user_roles", "organizations"])("shows profiles read-only if %s fails", async failed => {
    port.read.mockImplementation((table: keyof typeof fixtures) => table === failed ? failure : ok(table));
    start();
    expect(await screen.findByRole("alert")).toHaveTextContent(failed === "user_roles" ? "загрузить роли" : "загрузить организации");
    expect(screen.getByText("Л-01")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Удалить профиль/ })).not.toBeInTheDocument();
    if (failed === "user_roles") expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("loads the rest of an API-capped response before computing totals", async () => {
    port.read.mockImplementation((table: keyof typeof fixtures, _: string, from: number) =>
      table !== "profiles" ? ok(table) : { count: 2, error: null, data: from === 0
        ? [profile] : [{ ...profile, id: "p2", user_id: "u2", full_name: "Л-02" }] });
    start();
    expect(await screen.findByText("Л-02")).toBeInTheDocument();
    expect(screen.getByText("Показано 2 из 2")).toBeInTheDocument();
  });

  it("does not count an incomplete second page", async () => {
    port.read.mockReturnValueOnce({ data: [profile], error: null, count: 2 })
      .mockReturnValueOnce({ data: [], error: null });
    start();
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось подтвердить данные");
    expect(screen.queryByText("Всего")).not.toBeInTheDocument();
  });

  it("finds the last profile past a thousand rows with independently paged roles", async () => {
    const profiles = Array.from({ length: 4670 }, (_, i) => ({
      ...profile, id: "p" + i, user_id: "u" + i, full_name: "Профиль " + i,
    }));
    const roles = profiles.map(p => ({ user_id: p.user_id, role: "student" }));
    roles.push(...roles.slice(0, 97).map(r => ({ ...r, role: "admin" })));
    port.read.mockImplementation((table: keyof typeof fixtures, _: string, from: number) => {
      if (table === "organizations") return ok(table);
      const source = table === "profiles" ? profiles : roles;
      return { data: source.slice(from, from + 250), error: null, count: from ? null : source.length };
    });
    start();
    fireEvent.change(await screen.findByPlaceholderText("Поиск по имени или email..."), { target: { value: "Профиль 4669" } });
    expect(screen.getByText("Профиль 4669")).toBeInTheDocument();
    expect(screen.getByText("97")).toBeInTheDocument();
    expect(screen.getByText("4573")).toBeInTheDocument();
  });
});
