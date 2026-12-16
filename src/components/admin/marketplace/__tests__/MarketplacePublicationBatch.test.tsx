import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dossier, eventDto, parsedContext, proposalDto, readinessDto, P } from "@/lib/__tests__/platformCoursePublication.fixtures";
import { PLATFORM_REVIEW_ORG_ID, type PublicationReviewContext } from "@/lib/platformCoursePublication";
import { parsePublicationBatch } from "@/lib/platformPublicationBatch";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), listing: vi.fn(), context: vi.fn(), submit: vi.fn(), review: vi.fn(), publish: vi.fn(), structure: vi.fn(),
}));
vi.mock("@/api/platformCoursePublication", () => ({ platformCoursePublication: mocks }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: mocks.auth }));
vi.mock("../publicationStructuralCheck", () => ({ checkMarketplacePublicationStructure: mocks.structure }));
vi.mock("@/integrations/supabase/client", () => {
  const query = { select: () => query, eq: () => query, single: mocks.listing };
  return { supabase: { from: () => query } };
});
import { MarketplacePublicationBatch } from "../MarketplacePublicationBatch";

const item = { course_id: P.target.courseId, marketplace_id: P.target.marketplaceId, edition_sha256: P.sha,
  dossier: dossier(), notes: eventDto().notes, next_review_at: P.next };
const input = JSON.stringify({ version: 1, items: [item] });
const row = { id: P.target.marketplaceId, course_id: P.target.courseId, is_active: false, organization_id: PLATFORM_REVIEW_ORG_ID,
  course: { id: P.target.courseId, organization_id: PLATFORM_REVIEW_ORG_ID, title: "Учебная редакция" } };
const props = { disabled: false, refresh: vi.fn(), rules: {
  minLessons: 3, minContentLength: 50, requireText: true, requireTest: true, checkDuplicateTitles: true,
} };

function draft() {
  return parsedContext({ proposal: null, history: [], readiness: readinessDto({
    state: "review_missing", proposal_id: null, review_id: null, blockers: ["explicit_template_review_missing"],
  }) });
}
function submitted() {
  return parsedContext({ history: [eventDto({ id: P.proposal, event_kind: "submitted", decision: null, sequence: "1" })],
    readiness: readinessDto({ state: "review_missing", review_id: null }) });
}
function published() {
  return parsedContext({ readiness: readinessDto({ is_validated: true }), history: [
    eventDto({ id: P.receipt, sequence: "3", event_kind: "publication_recorded", decision: null }), eventDto(),
  ] });
}
let state: PublicationReviewContext;
function open() {
  const view = render(<MarketplacePublicationBatch {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Проверить пакет редакций" }));
  return view;
}
function inspect() {
  const view = open();
  fireEvent.change(screen.getByLabelText("Или вставьте JSON"), { target: { value: input } });
  fireEvent.click(screen.getByRole("button", { name: "Сверить с сервером" }));
  return view;
}
beforeEach(() => {
  vi.resetAllMocks();
  state = draft();
  mocks.auth.mockReturnValue({ userRole: "admin", user: { id: P.actor } });
  mocks.context.mockImplementation(async () => state);
  mocks.listing.mockImplementation(async () => ({ data: { ...row, is_validated: state.readiness.isValidated } }));
  mocks.structure.mockResolvedValue([]);
  mocks.submit.mockImplementation(async () => (state = submitted()));
  mocks.review.mockImplementation(async () => (state = parsedContext()));
  mocks.publish.mockImplementation(async () => (state = published()));
  vi.stubGlobal("crypto", { randomUUID: () => P.request });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Пакет новых редакций магазина", () => {
  it("принимает только точные уникальные идентификаторы, хеши и подтверждённые досье", () => {
    expect(parsePublicationBatch(input)[0].dossier).toEqual(item.dossier);
    for (const invalid of [{ ...item, course_id: "a" }, { ...item, edition_sha256: "a".repeat(63) },
      { ...item, next_review_at: "2000-01-01T00:00:00Z" }, { ...item, is_active: true },
      { ...item, dossier: { ...item.dossier, unexpected: true } }, { ...item, notes: "   " }])
      expect(() => parsePublicationBatch(JSON.stringify({ version: 1, items: [invalid] }))).toThrow();
    for (const other of [{ ...item, course_id: P.otherActor, edition_sha256: P.changedSha },
      { ...item, marketplace_id: P.otherActor, edition_sha256: P.changedSha },
      { ...item, marketplace_id: P.otherActor, course_id: P.otherProposal }])
      expect(() => parsePublicationBatch(JSON.stringify({ version: 1, items: [item, other] }))).toThrow();
  });
  it("разделяет сверку, предложение, решение и выпуск. Повтор не создаёт событий", async () => {
    inspect();
    const save = await screen.findByRole("button", { name: /Сохранить предложения/ });
    expect(mocks.submit).not.toHaveBeenCalled();
    fireEvent.click(save); fireEvent.click(save);
    const accept = await screen.findByRole("button", { name: /Подтвердить проверку/ });
    expect(mocks.submit).toHaveBeenCalledTimes(1);
    expect(accept).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(accept);
    const publish = await screen.findByRole("button", { name: /Подтвердить выпуск/ });
    expect(mocks.review).toHaveBeenCalledWith(expect.anything(), "accepted_for_template_publication", item.notes, item.next_review_at, P.request);
    expect(mocks.publish).not.toHaveBeenCalled();
    fireEvent.click(publish);
    await screen.findByText(/Карточки остаются скрытыми/);
    expect(mocks.structure).toHaveBeenCalledWith(P.target, P.sha, props.rules, true);
    fireEvent.click(screen.getByRole("button", { name: "К пакету" }));
    fireEvent.click(screen.getByRole("button", { name: "Сверить с сервером" }));
    await screen.findByText(/Карточки остаются скрытыми/);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  });
  it("читает файл и не подменяет чужую или изменившуюся карточку", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Файл JSON"), { target: { files: [{ text: async () => input }] } });
    await waitFor(() => expect(screen.getByLabelText("Или вставьте JSON")).toHaveValue(input));
    mocks.listing.mockResolvedValue({ data: { ...row, organization_id: P.otherActor, is_validated: false } });
    fireEvent.click(screen.getByRole("button", { name: "Сверить с сервером" }));
    await screen.findByRole("alert");
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("повторно проверяет активность непосредственно перед записью", async () => {
    inspect();
    const save = await screen.findByRole("button", { name: /Сохранить предложения/ });
    mocks.listing.mockResolvedValue({ data: { ...row, is_validated: false, is_active: true } });
    fireEvent.click(save);
    await screen.findByRole("alert");
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("останавливает проверку при подмене предложения, автора или досье", async () => {
    state = submitted();
    inspect();
    const accept = await screen.findByRole("button", { name: /Подтвердить проверку/ });
    state = parsedContext({ proposal: proposalDto({ dossier: { ...item.dossier, passport: { ...item.dossier.passport, purpose: "Другое" } } }) });
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(accept);
    await screen.findByRole("alert");
    expect(mocks.review).not.toHaveBeenCalled();
  });
  it("останавливает выпуск при замечаниях по структуре", async () => {
    state = parsedContext();
    mocks.structure.mockResolvedValue(["Пустое занятие"]);
    inspect();
    fireEvent.click(await screen.findByRole("button", { name: /Подтвердить выпуск/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Пустое занятие");
    expect(mocks.publish).not.toHaveBeenCalled();
  });
  it("останавливается на первой ошибке пакета и не пропускает другие редакции вперёд", async () => {
    open();
    const other = { ...item, course_id: P.otherActor, marketplace_id: P.otherProposal, edition_sha256: P.changedSha };
    fireEvent.change(screen.getByLabelText("Или вставьте JSON"), { target: {
      value: JSON.stringify({ version: 1, items: [item, other] }),
    } });
    mocks.context.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Сверить с сервером" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("1 из 2");
    expect(mocks.context).toHaveBeenCalledTimes(1);
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("не выпускает карточку, которую активировали во время проверки структуры", async () => {
    state = parsedContext();
    inspect();
    const publish = await screen.findByRole("button", { name: /Подтвердить выпуск/ });
    mocks.structure.mockImplementation(async () => {
      mocks.listing.mockResolvedValue({ data: { ...row, is_validated: false, is_active: true } });
      return [];
    });
    fireEvent.click(publish);
    await screen.findByRole("alert");
    expect(mocks.publish).not.toHaveBeenCalled();
  });
  it("не продолжает работу после смены администратора", async () => {
    const view = inspect();
    const save = await screen.findByRole("button", { name: /Сохранить предложения/ });
    mocks.context.mockImplementationOnce(async () => {
      mocks.auth.mockReturnValue({ userRole: "admin", user: { id: P.otherActor } });
      view.rerender(<MarketplacePublicationBatch {...props} />);
      return state;
    });
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});
