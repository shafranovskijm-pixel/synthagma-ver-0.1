import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import { registerApplicationWorker } from "../applicationUpdatePrompt";

const skipWaiting = vi.hoisted(() => vi.fn());
vi.mock("workbox-window", () => ({
  Workbox: class {
    addEventListener() {}
    async register() { return { waiting: {}, active: null, update: async () => {} }; }
    messageSkipWaiting = skipWaiting;
  },
}));

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shows a worker already waiting at startup once the real Sonner subscriber mounts", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("navigator", { serviceWorker: {} });
  await registerApplicationWorker();
  render(<><Toaster /><input aria-label="Ответ" defaultValue="Черновик" /></>);
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });

  const action = screen.getByRole("button", { name: "Обновить" });
  expect(action.closest("[data-sonner-toast]")).toHaveClass("sintagma-update-notice");
  expect(screen.getByText("Доступна новая версия")).toBeVisible();
  expect(screen.getByLabelText("Ответ")).toHaveValue("Черновик");
  expect(skipWaiting).not.toHaveBeenCalled();
  fireEvent.click(action);
  expect(skipWaiting).toHaveBeenCalledTimes(1);
});
