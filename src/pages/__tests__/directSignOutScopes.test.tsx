import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TwoFactorChallenge } from "@/components/auth/TwoFactorChallenge";
import AcceptInvitation from "@/pages/AcceptInvitation";
import DemoStudentLogin from "@/pages/DemoStudentLogin";

const controls = vi.hoisted(() => ({
  signOut: vi.fn(), invoke: vi.fn(), error: vi.fn(), challenge: vi.fn(),
  onAuth: vi.fn((_listener: (event: string) => void) => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
}));

vi.mock("sonner", () => ({ toast: { error: controls.error, success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: [{ email: "invited@example.test", expires_at: "2099-01-01" }] }),
    functions: { invoke: controls.invoke },
    auth: {
      getSession: async () => ({ data: { session: { user: { email: "other@example.test" } } } }),
      onAuthStateChange: controls.onAuth,
      signOut: controls.signOut,
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal2" } }),
        listFactors: async () => ({ data: { totp: [{ id: "test", status: "verified" }] } }),
        challenge: controls.challenge,
      },
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  controls.signOut.mockResolvedValue({ error: null });
});
afterEach(cleanup);

describe("local sign-out outside the dashboard menu", () => {
  it("keeps the current account on failure and switches only after a successful local sign-out", async () => {
    controls.signOut.mockResolvedValueOnce({ error: new Error("offline") });
    render(
      <MemoryRouter initialEntries={["/accept-invitation?token=invitation"]}>
        <Routes>
          <Route path="/accept-invitation" element={<AcceptInvitation />} />
          <Route path="/login" element={<p>Login page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const button = await screen.findByRole("button", { name: "Войти другим аккаунтом" });
    fireEvent.click(button);
    await waitFor(() => expect(controls.error).toHaveBeenCalledOnce());
    expect(screen.queryByText("Login page")).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByText("Login page")).toBeInTheDocument();
    expect(controls.signOut.mock.calls).toEqual([[{ scope: "local" }], [{ scope: "local" }]]);
  });

  it("never starts the demo with a previous session after a failed sign-out", async () => {
    controls.signOut.mockRejectedValueOnce(new Error("offline"));
    render(<MemoryRouter><DemoStudentLogin /></MemoryRouter>);
    expect(await screen.findByText(/Не удалось выйти из текущего аккаунта/)).toBeInTheDocument();
    expect(controls.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(controls.invoke).not.toHaveBeenCalled();
  });

  it("leaves the second factor visible until an actual sign-out event", async () => {
    controls.signOut.mockResolvedValueOnce({ error: new Error("offline") });
    render(<TwoFactorChallenge />);
    const button = await screen.findByRole("button", { name: "Выйти" });
    fireEvent.click(button);
    await waitFor(() => expect(controls.error).toHaveBeenCalledOnce());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => { fireEvent.click(button); });
    expect(controls.signOut.mock.calls).toEqual([[{ scope: "local" }], [{ scope: "local" }]]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    act(() => controls.onAuth.mock.calls[0][0]("SIGNED_OUT"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("allows cancellation after a network failure during the second-factor challenge", async () => {
    controls.challenge.mockRejectedValueOnce(new Error("offline"));
    render(<TwoFactorChallenge />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Подтвердить" }));
    await waitFor(() => expect(controls.error).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Выйти" })).toBeEnabled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
