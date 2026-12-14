/// <reference types="node" />
import React from "react";
import { createHash, webcrypto } from "node:crypto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RtnAttempt, RtnStudentAssignment } from "@/types/rostechnadzor";
import type { EnergyEdition } from "@/lib/rtnEnergyIndex";
import * as scope from "@/lib/rtnEnergyScope";
import { EnergyReviewList } from "./RtnEnergyProfile";

const api = vi.hoisted(() => ({
  session: vi.fn(), user: vi.fn(), workspace: vi.fn(), bucket: vi.fn(),
  list: vi.fn(), download: vi.fn(), upload: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: api.session, getUser: api.user }, storage: { from: api.bucket } },
}));
vi.mock("@/api/rostechnadzor", () => ({ getRtnStudentWorkspace: api.workspace }));

const uuid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const learnerId = uuid(1);
const a = "a".repeat(64), b = "b".repeat(64);
const edition: EnergyEdition = {
  code: "ENERGY-I-AUTHORIAL-CORE", bank: uuid(2), revision: uuid(3), release: uuid(4),
  moduleFrom: "2026-01-01", sourceCount: 2, count: 2, topics: ["Тема А", "Тема Б"],
  flags: "005109", coverage: { CE: [1,1,0,0], CF: [1,1,0,0] },
  idsDigest: createHash("sha256").update([a,b].join(",")).digest("hex"),
};
const owner: RtnStudentAssignment = {
  organization_id: uuid(5), id: uuid(6), assignment_id: uuid(6), code: edition.code,
  bank_id: edition.bank, status: "completed", access_allowed: true, title: "Пример", assigned_at: "",
  last_attempt_id: uuid(7), last_score: 50, last_passed: false,
};
const attempt: RtnAttempt = {
  attempt_id: uuid(7), status: "submitted", code: owner.code, release_id: edition.release,
  assignment_id: owner.id, started_at: "", score: 50, answers: { [a]: ["1"] },
  // Both display numbers are 7. The first card in the view is second in ID order.
  questions: [b,a].map(id => ({
    id, number: 7, text: "Вопрос " + id[0], expected_correct_count: 1,
    options: ["1","2"].map(n => ({ id: n, text: id[0] + n })),
  })),
  feedback: [b,a].map(id => ({
    id, explanation: "Разбор " + id[0], evidence: [{ url: "https://example.org", citation: "п. 1" }],
  })),
};
const props = {
  learnerId, owner, attempt, feedback: attempt.feedback!,
  render: (item: {id: string}) => <span key={item.id}>Пояснение {item.id[0]}</span>,
};
const files = new Map<string,string>();
const start = "Повторить по карточкам";
const saved = "Открыть отложенные (1)";
const button = (name: string) => screen.findByRole("button", { name });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const noSaved = () => expect(screen.queryByRole("button", { name: saved })).toBeNull();
function mark(again: boolean) {
  fireEvent.click(screen.getByLabelText("b2"));
  click("Показать разбор");
  click(again ? "Отложить и продолжить" : "Понятно");
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("crypto", webcrypto);
  vi.spyOn(scope, "resultEnergyEdition").mockReturnValue(edition);
  api.session.mockResolvedValue({ data: { session: { user: { id: learnerId }, access_token: "test-only" } }, error: null });
  api.user.mockResolvedValue({ data: { user: { id: learnerId } }, error: null });
  api.workspace.mockResolvedValue({ access: { allowed: true }, assignments: [owner] });
  api.bucket.mockReturnValue({ download: api.download, list: api.list, upload: api.upload });
  api.download.mockImplementation(async (path: string) => {
    const body = files.get(path.split("?")[0]);
    return body === undefined ? { data: null, error: { status: 404 } }
      : { data: { size: body.length, text: async () => body }, error: null };
  });
  api.list.mockImplementation(async (folder: string) => ({
    data: [...files.keys()].filter(path => path.startsWith(folder + "/")).map(path => ({ name: path.split("/").pop() })),
    error: null,
  }));
  api.upload.mockImplementation(async (path: string, body: string) => {
    files.set(path, body);
    return { error: null };
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  files.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("restores only deferred IDs in a fresh browser, even after filtering and a change in review order", async () => {
  const before = JSON.stringify(attempt);
  const first = render(<EnergyReviewList {...props} />);
  await button(start);
  await waitFor(() => expect(api.list).toHaveBeenCalled());
  expect(api.bucket).toHaveBeenCalledWith("student-documents");
  expect(api.upload).not.toHaveBeenCalled();
  click(start);
  mark(true);
  fireEvent.change(screen.getByLabelText(/Тема разбора/), { target: { value: "0" } });
  noSaved();
  click("Сбросить фильтры");
  expect(await button(saved)).toBeVisible();
  first.unmount(); // before the debounce expires
  await waitFor(() => expect(api.upload).toHaveBeenCalledTimes(1));
  const [path, payload] = api.upload.mock.calls[0];
  expect(path).toContain(learnerId + "/energy-review-v1/");
  for (const key of [owner.organization_id, owner.id, owner.bank_id, attempt.release_id, attempt.attempt_id, edition.idsDigest])
    expect(path).toContain(key);
  expect(JSON.parse(payload)).toEqual({
    v: 1, current: [0,"",1], results: {}, saved: { 2: [expect.any(Number), expect.stringMatching(/^[a-f0-9]{16}$/), true] },
  });

  localStorage.clear();
  const feedback = [...attempt.feedback!].reverse();
  const second = render(<EnergyReviewList {...props} feedback={feedback} attempt={{ ...attempt, feedback }} />);
  fireEvent.click(await button(saved));
  expect(screen.getByText("Карточка 1 из 1")).toBeVisible();
  expect(screen.getByLabelText("b2")).not.toBeChecked();
  expect(screen.queryByLabelText("a2")).toBeNull();
  expect(api.upload).toHaveBeenCalledTimes(1);
  mark(false);
  second.unmount();
  await waitFor(() => expect(api.upload).toHaveBeenCalledTimes(2));
  expect(JSON.parse(api.upload.mock.calls[1][1]).saved[2][2]).toBe(false);

  localStorage.clear();
  api.download.mockClear();
  render(<EnergyReviewList {...props} />);
  await screen.findByText("Список отложенных синхронизирован");
  expect(api.download.mock.calls.some(([p]) => p.includes("-devices/"))).toBe(true);
  noSaved();
  expect(api.upload).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(attempt)).toBe(before);
});

it("retains an offline mark for its own attempt only and sends it when access returns", async () => {
  api.workspace.mockRejectedValue(new Error("offline"));
  const view = render(<EnergyReviewList {...props} />);
  await screen.findByText(/Нет синхронизации/);
  click(start);
  mark(true);
  view.unmount();
  const other = render(<EnergyReviewList {...props} attempt={{ ...attempt, attempt_id: uuid(8) }}
    owner={{ ...owner, last_attempt_id: uuid(8) }} />);
  await screen.findByText(/Нет синхронизации/);
  noSaved();
  other.unmount();
  render(<EnergyReviewList {...props} />);
  await screen.findByText(/Нет синхронизации/);
  expect(await button(saved)).toBeVisible();
  expect(api.upload).not.toHaveBeenCalled();
  api.workspace.mockResolvedValue({ access: { allowed: true }, assignments: [owner] });
  await waitFor(() => expect(screen.getByRole("button", { name: "Сверить отложенные" })).toBeEnabled());
  click("Сверить отложенные");
  await waitFor(() => expect(api.upload).toHaveBeenCalledTimes(1));
  expect(api.upload.mock.calls[0][0]).toContain(attempt.attempt_id);
});

it.each(["actor", "assignment", "access", "latest"])("does not open private storage after a mismatch in %s", async problem => {
  if (problem === "actor") api.user.mockResolvedValue({ data: { user: { id: uuid(9) } }, error: null });
  if (problem === "assignment") api.workspace.mockResolvedValue({
    access: { allowed: true }, assignments: [{ ...owner, id: uuid(9), assignment_id: uuid(9) }],
  });
  if (problem === "access") api.workspace.mockResolvedValue({ access: { allowed: false }, assignments: [owner] });
  if (problem === "latest") api.workspace.mockResolvedValue({
    access: { allowed: true }, assignments: [{ ...owner, last_attempt_id: uuid(9) }],
  });
  render(<EnergyReviewList {...props} />);
  await screen.findByText(/Нет синхронизации/);
  const calls = api.user.mock.calls.length;
  click(start);
  mark(true);
  fireEvent(window, new Event("pagehide"));
  await waitFor(() => expect(api.user.mock.calls.length).toBeGreaterThan(calls));
  await screen.findByText(/Нет синхронизации/);
  expect(api.bucket).not.toHaveBeenCalled();
  expect(api.upload).not.toHaveBeenCalled();
});

it("keeps an unscoped preview ephemeral", async () => {
  const view = render(<EnergyReviewList {...props} learnerId={undefined} />);
  fireEvent.click(await button(start));
  mark(true);
  view.unmount();
  expect(api.session).not.toHaveBeenCalled();
  expect(api.workspace).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});

it("keeps an explicit removal made before the other device's marks finish loading", async () => {
  let release!: () => void;
  const delay = new Promise<void>(resolve=>{ release=resolve; });
  api.download.mockImplementationOnce(async () => {
    await delay;
    const json = JSON.stringify({v:1, current:[0,"",1], results:{}, saved:{2:[Date.now()+2000,"a".repeat(16),true]}});
    return {data:{size:json.length,text:async()=>json},error:null};
  });
  render(<EnergyReviewList {...props} />);
  await waitFor(()=>expect(api.download).toHaveBeenCalledTimes(1));
  click(start);
  mark(false);
  release();
  await waitFor(()=>expect(api.upload).toHaveBeenCalledTimes(1));
  expect(JSON.parse(api.upload.mock.calls[0][1]).saved[2][2]).toBe(false);
  click("Вернуться к списку");
  noSaved();
});
