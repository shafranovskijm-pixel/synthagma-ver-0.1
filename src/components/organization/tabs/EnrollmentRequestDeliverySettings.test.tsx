import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EnrollmentRequestDeliverySettings } from "./EnrollmentRequestDeliverySettings";

const state = vi.hoisted(() => ({
  actor: "owner", organizationId: "org-a", write: true, invoke: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: state.actor }, loading: false }),
}));
vi.mock("@/hooks/useStaffPermissions", () => ({
  useStaffPermissions: () => ({
    organizationId: state.organizationId,
    can: (permission: string) => state.write && permission === "settings.write",
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: state.invoke } },
}));

const response = (overrides = {}) => ({
  data: { success: true, settings: {
    organization_id: "org-a", platform_enabled: true, email_enabled: true,
    recipient_email: null, default_email: "school@example.org", ...overrides,
  } },
  error: null,
});
const form = (organizationId = "org-a") => <EnrollmentRequestDeliverySettings organizationId={organizationId} />;
const save = () => screen.getByRole("button", { name: "Сохранить доставку заявок" });
const mail = () => screen.getByRole("switch", { name: "Письмо на почту" });
const bell = () => screen.getByRole("switch", { name: "Колокольчик в кабинете" });
const input = () => screen.findByLabelText("Адрес для заявок");

describe("Настройки доставки заявок центра", () => {
  beforeEach(() => {
    Object.assign(state, { actor: "owner", organizationId: "org-a", write: true });
    state.invoke.mockReset();
  });

  it("does not call the endpoint or expose settings without write access to this organization", () => {
    state.write = false;
    const view = render(form());
    state.write = true;
    view.rerender(form("org-b"));
    state.actor = "";
    view.rerender(form());
    expect(screen.queryByText("Заявки на курсы")).toBeNull();
    expect(state.invoke).not.toHaveBeenCalled();
  });

  it("reads only when opened, saves the center's selection separately and clears the override with null", async () => {
    state.invoke
      .mockResolvedValueOnce(response())
      .mockResolvedValueOnce(response({ platform_enabled: false, recipient_email: "office@example.org" }))
      .mockResolvedValueOnce(response({ platform_enabled: false }));
    render(form());
    const field = await input();
    expect(state.invoke).toHaveBeenCalledTimes(1);
    expect(state.invoke).toHaveBeenCalledWith("notify-enrollment-request",
      { body: { action: "settings_get", organization_id: "org-a" } });
    expect(field).toHaveAttribute("placeholder", "school@example.org");
    expect(save()).toBeDisabled();
    fireEvent.click(bell());
    fireEvent.change(field, { target: { value: "office@example.org" } });
    fireEvent.click(save());
    await screen.findByText("Настройки доставки заявок сохранены.");
    expect(state.invoke).toHaveBeenNthCalledWith(2, "notify-enrollment-request", {
      body: { action: "settings_set", organization_id: "org-a", platform_enabled: false,
        email_enabled: true, recipient_email: "office@example.org" },
    });
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.click(save());
    await screen.findByText("Настройки доставки заявок сохранены.");
    expect(state.invoke).toHaveBeenNthCalledWith(3, "notify-enrollment-request", {
      body: { action: "settings_set", organization_id: "org-a", platform_enabled: false,
        email_enabled: true, recipient_email: null },
    });
    expect(state.invoke).toHaveBeenCalledTimes(3);
  });

  it("requires a valid address to enable mail and never reports success on a mismatched save", async () => {
    state.invoke.mockResolvedValueOnce(response({ email_enabled: false, default_email: null }))
      .mockResolvedValueOnce(response({ organization_id: "org-b", recipient_email: "other@example.org" }));
    render(form());
    const field = await input();
    expect(mail()).toBeDisabled();
    fireEvent.change(field, { target: { value: "wrong" } });
    expect(save()).toBeDisabled();
    fireEvent.change(field, { target: { value: "office@example.org" } });
    fireEvent.click(mail());
    fireEvent.click(save());
    await screen.findByText(/Сохранение не подтверждено/);
    expect(field).toHaveValue("office@example.org");
    expect(screen.queryByText("Настройки доставки заявок сохранены.")).toBeNull();
    expect(state.invoke).toHaveBeenCalledTimes(2);
  });

  it.each([400, 403])("offers guidance without misleading switches on HTTP %s", async status => {
    state.invoke.mockResolvedValueOnce({ error: { context: { status } }, data: null });
    render(form());
    await screen.findByText("Настройка доставки пока недоступна.");
    expect(screen.getByText(/Ученики.*Заявки/)).toBeInTheDocument();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(state.invoke).toHaveBeenCalledTimes(1);
  });

  it("requires an explicit retry after a network error and rejects malformed settings", async () => {
    state.invoke.mockRejectedValueOnce(new Error("private details"))
      .mockResolvedValueOnce(response({ email_enabled: "true" }))
      .mockResolvedValueOnce(response());
    render(form());
    await screen.findByRole("alert");
    expect(screen.queryByText(/private details/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await screen.findByRole("alert");
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await input();
    expect(state.invoke).toHaveBeenCalledTimes(3);
  });

  it("isolates in-flight reads and unsaved changes across organizations and operators", async () => {
    let complete!: (result: ReturnType<typeof response>) => void;
    state.invoke.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
      .mockResolvedValueOnce(response({ organization_id: "org-b", default_email: "second@example.org" }))
      .mockResolvedValueOnce(response({ organization_id: "org-b", default_email: "second@example.org" }));
    const view = render(form());
    state.organizationId = "org-b";
    view.rerender(form("org-b"));
    const field = await input();
    complete(response());
    fireEvent.change(field, { target: { value: "unsaved@example.org" } });
    state.actor = "another-owner";
    view.rerender(form("org-b"));
    await waitFor(() => expect(screen.getByLabelText("Адрес для заявок")).toHaveValue(""));
    expect(screen.getByLabelText("Адрес для заявок")).toHaveAttribute("placeholder", "second@example.org");
    expect(state.invoke).toHaveBeenCalledTimes(3);
  });
});
