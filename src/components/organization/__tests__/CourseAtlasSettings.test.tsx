import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { conflictMessage, editCourseLanding } from "@/api/courseLandingContent";
import { CourseAtlasSettings } from "../CourseAtlasSettings";

const from = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
const id = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const org = "20000000-0000-4000-8000-000000000001";
const stamp = "2026-11-01T11:30:01.154812+00:00";
const old = { hero: { title: "До" }, copy_protection: true };
const base = { id, organization_id: org, updated_at: stamp, landing_content: old, is_published: true };
const target = { id, organizationId: org };
const onSaved = vi.fn();
const writeText = vi.fn();
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

function query() {
  return {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(), maybeSingle: vi.fn(),
  };
}
let read: ReturnType<typeof query>, write: ReturnType<typeof query>;
beforeEach(() => {
  vi.clearAllMocks();
  from.mockReset();
  read = query();
  write = query();
  from.mockReturnValueOnce(read).mockReturnValueOnce(write);
  read.maybeSingle.mockResolvedValue({ data: base });
  write.maybeSingle.mockImplementation(async () => ({
    data: { ...base, ...write.update.mock.calls[0][0], updated_at: "2026-11-01T11:31:00Z" },
  }));
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});
afterEach(() => {
  cleanup();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

function Card({ course = base, orgId = org, path = "/organization" }: {
  course?: Omit<typeof base, "landing_content"> & { landing_content: unknown }; orgId?: string; path?: string;
}) {
  const [busy, setBusy] = useState(false);
  return <MemoryRouter initialEntries={[path]}>
    <CourseAtlasSettings course={course} organizationId={orgId} busy={busy} onBusy={setBusy} onSaved={onSaved} />
  </MemoryRouter>;
}
const toggle = () => screen.getByRole("switch", { name: "Учебный атлас" });
const copy = () => screen.getByRole("button", { name: "Скопировать ссылку ученику" });

describe("Учебный атлас в настройках курса", () => {
  it("uses a fresh scoped read, preserves unrelated keys and confirms the exact returned row", async () => {
    const current = { ...old, hero: { title: "Свежее" }, electronic_library: { enabled: true } };
    read.maybeSingle.mockResolvedValue({ data: { ...base, landing_content: current } });
    render(<Card />);
    expect(screen.getByRole("heading", { name: "Оформление" })).toBeVisible();
    toggle().focus();
    expect(toggle()).toHaveFocus();
    fireEvent.click(toggle());
    expect(toggle()).toBeDisabled();
    expect(toggle()).not.toBeChecked();
    await screen.findByText("Учебный атлас включён.");
    expect(toggle()).toBeChecked();
    expect(read.eq.mock.calls).toEqual([["id", id], ["organization_id", org]]);
    expect(write.eq.mock.calls).toEqual([...read.eq.mock.calls, ["updated_at", stamp]]);
    expect(write.update).toHaveBeenCalledExactlyOnceWith({
      landing_content: { ...current, learning_atlas: { enabled: true, version: 1 } },
    });
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it("disables the atlas explicitly and retains unknown v1 settings", async () => {
    const course = { ...base, landing_content: { ...old, learning_atlas: { enabled: true, version: 1, layout: 2 } } };
    read.maybeSingle.mockResolvedValue({ data: course });
    render(<Card course={course} />);
    expect(toggle()).toBeChecked();
    fireEvent.click(toggle());
    await screen.findByText("Обычное оформление восстановлено.");
    expect(write.update.mock.calls[0][0].landing_content.learning_atlas).toEqual({ enabled: false, version: 1, layout: 2 });
    expect(toggle()).not.toBeChecked();
  });

  it("starts from null without replacing the course or publishing it", async () => {
    const course = { ...base, is_published: false, landing_content: null };
    read.maybeSingle.mockResolvedValue({ data: course });
    render(<Card course={course} />);
    expect(copy()).toBeDisabled();
    fireEvent.click(toggle());
    await screen.findByText("Учебный атлас включён.");
    expect(write.update.mock.calls[0][0]).toEqual({ landing_content: { learning_atlas: { version: 1, enabled: true } } });
  });

  it.each([
    { data: null }, { data: base, error: { code: "denied" } }, { data: { ...base, id: other } },
    { data: { ...base, organization_id: other } }, { data: { ...base, updated_at: "" } },
    { data: { ...base, landing_content: [] } }, { data: { ...base, landing_content: { learning_atlas: { version: 2 } } } },
  ])("fails closed on stale scope, unreadable or incompatible settings %#", async reply => {
    read.maybeSingle.mockResolvedValue(reply);
    render(<Card />);
    fireEvent.click(toggle());
    expect(await screen.findByRole("alert")).toHaveTextContent(conflictMessage);
    expect(write.update).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it.each([{ data: null }, { data: base }, { data: base, error: { code: "403" } },
    { data: { ...base, updated_at: "2026-12-01T00:00:00Z", landing_content: { learning_atlas: { enabled: true, version: 1 } } } },
    { data: { ...base, landing_content: { ...old, learning_atlas: { enabled: true, version: 1 } } } },
    { data: { ...base, id: other, landing_content: { learning_atlas: { enabled: true, version: 1 } } } },
  ])("never reports success after a conflict, denial or invalid readback %#", async reply => {
    write.maybeSingle.mockResolvedValue(reply);
    render(<Card />);
    fireEvent.click(toggle());
    expect(await screen.findByRole("alert")).toHaveTextContent(conflictMessage);
    expect(toggle()).not.toBeChecked();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("cancels a pending preflight when the user opens a different course", async () => {
    let resolve!: (data: unknown) => void;
    read.maybeSingle.mockReturnValue(new Promise(done => { resolve = done; }));
    const view = render(<Card />);
    fireEvent.click(toggle());
    view.rerender(<Card course={{ ...base, id: other }} />);
    await act(async () => resolve({ data: base }));
    expect(write.update).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(toggle()).toBeEnabled();
  });

  it("does not apply a late save receipt to a different course", async () => {
    let resolve!: (data: unknown) => void;
    write.maybeSingle.mockReturnValue(new Promise(done => { resolve = done; }));
    const view = render(<Card />);
    await act(async () => { fireEvent.click(toggle()); });
    expect(write.update).toHaveBeenCalledOnce();
    view.rerender(<Card course={{ ...base, id: other }} />);
    await act(async () => resolve({ data: {
      ...base, updated_at: "2026-12-01T01:00:00Z", ...write.update.mock.calls[0][0],
    } }));
    expect(onSaved).not.toHaveBeenCalled();
    expect(toggle()).not.toBeChecked();
    expect(screen.queryByText("Учебный атлас включён.")).toBeNull();
  });

  it("accepts JSONB reordered keys when the complete response matches", async () => {
    write.maybeSingle.mockResolvedValue({ data: {
      ...base, updated_at: "2026-12-01T00:00:00Z",
      landing_content: { learning_atlas: { enabled: true, version: 1 }, ...old },
    } });
    render(<Card />);
    fireEvent.click(toggle());
    await screen.findByText("Учебный атлас включён.");
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it("does not expose actions for an inconsistent route, ID or organization", () => {
    const view = render(<Card path={"/organization?courseId=" + other} />);
    expect(screen.queryByRole("switch")).toBeNull();
    view.rerender(<Card key="org" orgId={other} />);
    expect(screen.queryByRole("switch")).toBeNull();
    view.rerender(<Card key="invalid" course={{ ...base, id: id + "?token=bad" }} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("copies only the enrollment-protected learner path on the current site", async () => {
    render(<Card path={"/organization?courseId=" + id + "&mode=admin#private"} />);
    expect(screen.getByText(/только у зачисленных/)).toBeVisible();
    copy().focus();
    expect(copy()).toHaveFocus();
    fireEvent.click(copy());
    await screen.findByText("Ссылка скопирована.");
    expect(writeText).toHaveBeenCalledExactlyOnceWith(window.location.origin + "/course/" + id + "/learn");
    expect(from).not.toHaveBeenCalled();
  });

  it("supplies a selectable link if clipboard access is denied", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<Card />);
    fireEvent.click(copy());
    const fallback = await screen.findByRole("textbox", { name: /Скопируйте ссылку вручную/ });
    expect(fallback).toHaveAttribute("readonly");
    expect(fallback).toHaveValue(window.location.origin + "/course/" + id + "/learn");
    expect(screen.queryByText("Ссылка скопирована.")).toBeNull();
  });
});

describe("Other course page writers", () => {
  it("retains the actual player on a template application or historical page restore", async () => {
    const atlas = { enabled: true, version: 1 };
    read.maybeSingle.mockResolvedValue({ data: { ...base, landing_content: { ...old, learning_atlas: atlas } } });
    await editCourseLanding(target, { edit: () => ({ hero: {}, learning_atlas: { enabled: false, version: 1 } }) });
    expect(write.update.mock.calls[0][0].landing_content).toEqual({ hero: {}, learning_atlas: atlas });
  });
  it("does not let a page without an atlas acquire one from an old snapshot", async () => {
    await editCourseLanding(target, { edit: () => ({ hero: {}, learning_atlas: { enabled: true, version: 1 } }) });
    expect(write.update.mock.calls[0][0].landing_content).toEqual({ hero: {} });
  });
  it("rejects stale page data instead of overwriting an intervening update", async () => {
    await expect(editCourseLanding(target, { expectedAt: "stale", edit: () => ({}) })).rejects.toThrow(conflictMessage);
    expect(write.update).not.toHaveBeenCalled();
  });
});
