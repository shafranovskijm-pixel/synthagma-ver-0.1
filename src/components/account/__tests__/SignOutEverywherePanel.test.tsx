import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AccountSettings from "@/pages/AccountSettings";

const auth = vi.hoisted(() => ({
  user: { id: "account-a", email: "qa-a@example.invalid" },
  userRole: "admin",
  signOut: vi.fn(),
  signOutEverywhere: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("@/api/selfProfile", () => ({ ensureOwnProfile: () => new Promise(() => {}) }));
vi.mock("../pendingDeletion", () => ({ loadPendingDeletion: () => null }));
vi.mock("../clearDeletedAccountSession", () => ({ clearDeletedAccountSession: vi.fn() }));
vi.mock("../AccountDeletionPanel", () => ({ AccountDeletionPanel: () => null }));
vi.mock("../PendingAccountDeletionLink", () => ({ PendingAccountDeletionLink: () => null }));

const page = () => <MemoryRouter><AccountSettings /></MemoryRouter>;
function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Выйти на всех устройствах" }));
  return screen.getByRole("alertdialog", { name: "Выйти на всех устройствах?" });
}

describe("Account settings — explicit global sign-out", () => {
  beforeEach(() => {
    auth.user = { id: "account-a", email: "qa-a@example.invalid" };
    auth.signOutEverywhere.mockReset();
    auth.signOut.mockReset();
  });
  afterEach(cleanup);

  it("explains local exit and warns about support connections before confirming, with cancel as default", () => {
    render(page());
    expect(screen.getByText(/только в этом браузере/)).toBeVisible();
    const dialog = openDialog();
    expect(dialog).toHaveTextContent(auth.user.email);
    expect(dialog).toHaveTextContent(/в том числе в этом браузере/);
    expect(dialog).toHaveTextContent(/интеграции.*службы поддержки/);
    const cancel = within(dialog).getByRole("button", { name: "Отмена" });
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.keyDown(openDialog(), { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(auth.signOutEverywhere).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("submits only once and keeps the dialog open while the sign-out is pending", async () => {
    let finish!: () => void;
    auth.signOutEverywhere.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    render(page());
    const dialog = openDialog();
    const submit = within(dialog).getByRole("button", { name: "Выйти везде" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(auth.signOutEverywhere).toHaveBeenCalledTimes(1);
    expect(auth.signOutEverywhere).toHaveBeenCalledWith();
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(submit).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Отмена" })).toBeDisabled();
    expect(within(dialog).getByRole("status")).toHaveTextContent("Завершаем сеансы");
    await act(async () => finish());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps the confirmation usable after a failure and never prints raw SDK errors", async () => {
    auth.signOutEverywhere.mockRejectedValueOnce(new Error("raw SDK failure")).mockResolvedValueOnce(undefined);
    render(page());
    const dialog = openDialog();
    const submit = within(dialog).getByRole("button", { name: "Выйти везде" });
    fireEvent.click(submit);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Не удалось подтвердить выход");
    expect(dialog).not.toHaveTextContent("raw SDK failure");
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(auth.signOutEverywhere).toHaveBeenCalledTimes(2);
  });

  it("drops the previous confirmation if the signed-in account changes", () => {
    const view = render(page());
    openDialog();
    auth.user = { id: "account-b", email: "qa-b@example.invalid" };
    view.rerender(page());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(openDialog()).toHaveTextContent("qa-b@example.invalid");
    expect(auth.signOutEverywhere).not.toHaveBeenCalled();
  });
});
