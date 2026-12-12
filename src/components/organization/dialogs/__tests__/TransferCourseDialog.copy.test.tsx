import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TransferCourseDialog } from "../TransferCourseDialog";

const api = vi.hoisted(() => ({
  duplicate: vi.fn(), from: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn(),
  maybeSingle: vi.fn(), success: vi.fn(), error: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: api.from } }));
vi.mock("@/api/courses", () => ({ duplicateCourse: api.duplicate }));
vi.mock("sonner", () => ({ toast: { success: api.success, error: api.error } }));
vi.mock("@/components/ui/scroll-area", () => ({
  ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const onTransferred = vi.fn();
const onOpenChange = vi.fn();
const unconfirmed = "Курс скопирован, но публикация не подтверждена. Проверьте копию в организации получателя.";

beforeEach(() => {
  vi.clearAllMocks();
  const query = { update: api.update, eq: api.eq, select: api.select, maybeSingle: api.maybeSingle };
  api.from.mockImplementation((table: string) => {
    if (table === "courses") return query;
    if (table !== "organizations") throw Error("Unexpected table " + table);
    return { select: () => ({ order: async () => ({
      data: [{ id: "source", name: "Отправитель" }, { id: "target", name: "Получатель" }], error: null,
    }) }) };
  });
  api.duplicate.mockResolvedValue({ id: "copy", organization_id: "target", is_published: false });
  api.update.mockReturnValue(query);
  api.eq.mockReturnValue(query);
  api.select.mockReturnValue(query);
  api.maybeSingle.mockResolvedValue({ data: { id: "copy", is_published: true }, error: null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function submit(publish = true) {
  render(<TransferCourseDialog open courseId="original" courseTitle="Программа" currentOrganizationId="source"
    onTransferred={onTransferred} onOpenChange={onOpenChange} />);
  fireEvent.click(await screen.findByRole("button", { name: "Получатель" }));
  const checkbox = screen.getByRole("checkbox");
  expect(checkbox).not.toBeChecked();
  if (publish) fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole("button", { name: "Перенести копию" }));
  await waitFor(() => expect(api.success.mock.calls.length + api.error.mock.calls.length).toBe(1));
  expect(api.duplicate).toHaveBeenCalledExactlyOnceWith("original", "target");
}

function expectPublicationAttempt() {
  expect(api.from).toHaveBeenCalledWith("courses");
  expect(api.update).toHaveBeenCalledExactlyOnceWith({ is_published: true });
  expect(api.eq.mock.calls).toEqual([["id", "copy"], ["organization_id", "target"], ["is_published", false]]);
  expect(api.select).toHaveBeenCalledExactlyOnceWith("id,is_published");
  expect(api.maybeSingle).toHaveBeenCalledTimes(1);
}

function expectClosed() {
  expect(onTransferred).toHaveBeenCalledTimes(1);
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
}

describe("TransferCourseDialog copy and publication", () => {
  it.each([false, true])("copies once and publishes only on request (%s)", async publish => {
    await submit(publish);
    if (publish) expectPublicationAttempt();
    else expect(api.update).not.toHaveBeenCalled();
    expect(api.success).toHaveBeenCalledTimes(1);
    expect(api.error).not.toHaveBeenCalled();
    expectClosed();
  });

  it("never publishes or retries a partially copied course", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = Object.assign(new Error("Не удалось перенести вопросы теста."), { draftCreated: true });
    api.duplicate.mockRejectedValueOnce(failure);
    await submit();
    expect(api.update).not.toHaveBeenCalled();
    expect(api.error).toHaveBeenCalledExactlyOnceWith(failure.message);
    expect(api.success).not.toHaveBeenCalled();
  });

  it.each([
    { scenario: "denied", data: null, error: { message: "denied" } },
    { scenario: "empty", data: null, error: null },
    { scenario: "different course", data: { id: "original", is_published: true }, error: null },
    { scenario: "still draft", data: { id: "copy", is_published: false }, error: null },
    { scenario: "lost response", data: null, error: null },
  ])("closes after an unconfirmed publication ($scenario) without duplicating the copy", async ({ scenario, data, error }) => {
    if (scenario === "lost response") api.maybeSingle.mockRejectedValueOnce(new Error("Offline"));
    else api.maybeSingle.mockResolvedValueOnce({ data, error });
    await submit();
    expectPublicationAttempt();
    expect(api.error).toHaveBeenCalledExactlyOnceWith(unconfirmed);
    expect(api.success).not.toHaveBeenCalled();
    expectClosed();
  });
});
