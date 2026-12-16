import { z } from "zod";
import {
  DOSSIER_SECTIONS, PASSPORT_FIELDS, PublicationError, canAcceptPublicationReview,
  canPublishPublication, ownPlatformPublicationTarget, supportedPublicationDossier,
  type PublicationDossier, type PublicationGateway, type PublicationIntents,
  type PublicationReviewContext, type PublicationTarget,
} from "./platformCoursePublication";

const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const entry = z.object({
  marketplace_id: uuid, course_id: uuid, edition_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  notes: z.string().max(16384).refine(v => !!v.trim()),
  next_review_at: z.string().datetime({ offset: true }),
  dossier: z.unknown(),
}).strict();
const packet = z.object({ version: z.literal(1), items: z.array(entry).min(1) }).strict();
export interface BatchItem extends PublicationTarget {
  edition: string; dossier: PublicationDossier; notes: string; nextReviewAt: string;
}
export type BatchStep = "check" | "submit" | "review" | "publish";
export interface BatchRow {
  item: BatchItem; title: string; step: BatchStep;
  proposalId: string | null; reviewId: string | null; receiptId: string | null;
}

export class BatchError extends Error {}

export function parsePublicationBatch(input: string): BatchItem[] {
  let value: unknown;
  try { value = JSON.parse(input.replace(/^\uFEFF/, "")); }
  catch { throw new BatchError("Проверьте синтаксис JSON."); }
  const parsed = packet.safeParse(value);
  if (!parsed.success) {
    const i = parsed.error.issues[0]?.path[1];
    throw new BatchError(typeof i === "number" ? "Проверьте поля редакции № " + (i + 1) + "." : "Нужен пакет версии 1 со списком редакций.");
  }
  const ids = new Set<string>(), hashes = new Set<string>();
  return parsed.data.items.map((row, index) => {
    const prefix = "Редакция № " + (index + 1) + ". ";
    for (const id of [row.marketplace_id, row.course_id]) {
      if (ids.has(id)) throw new BatchError(prefix + "Повторяется идентификатор курса или карточки.");
      ids.add(id);
    }
    if (hashes.has(row.edition_sha256)) throw new BatchError(prefix + "Повторяется хеш редакции.");
    hashes.add(row.edition_sha256);
    const dossier = supportedPublicationDossier(row.dossier);
    if (!dossier || PASSPORT_FIELDS.some(field => !dossier.passport[field].trim()) ||
      dossier.rights.state !== "confirmed" || DOSSIER_SECTIONS.some(key => {
        const section = dossier[key];
        return !section.rationale.trim() || section.state === "unconfirmed" ||
          (section.state === "confirmed" && section.evidence.length === 0) ||
          section.evidence.some(ref => !ref.reference.trim() || !ref.edition.trim() || !(Date.parse(ref.checked_at) <= Date.now()));
      })) throw new BatchError(prefix + "Проверьте паспорт, обоснования, источники и даты досье.");
    if (!(Date.parse(row.next_review_at) > Date.now())) throw new BatchError(prefix + "Укажите будущую дату проверки.");
    return { marketplaceId: row.marketplace_id, courseId: row.course_id, edition: row.edition_sha256,
      notes: row.notes, nextReviewAt: row.next_review_at, dossier };
  });
}

interface BatchSession {
  actorId: string;
  gateway: PublicationGateway;
  intents: PublicationIntents;
  listing: (target: PublicationTarget) => Promise<unknown>;
  structure: (target: PublicationTarget, edition: string) => Promise<string[]>;
  isCurrent: () => boolean;
}

function stateOf(item: BatchItem, actorId: string, context: PublicationReviewContext): Omit<BatchRow, "title"> {
  const { readiness, proposal, history } = context;
  if (context.actorId !== actorId || context.marketplaceId !== item.marketplaceId || context.courseId !== item.courseId ||
    context.currentEditionSha256 !== item.edition || readiness.editionSha256 !== item.edition ||
    !(Date.parse(item.nextReviewAt) > Date.now())) throw new PublicationError("stale");
  if (!proposal) {
    if (readiness.isValidated !== false || readiness.state !== "review_missing" || readiness.proposalId ||
      readiness.reviewId || history.length || context.historyHasMore) throw new BatchError("Нужна новая карточка без предыдущих решений.");
    if (context.currentFileState === "unconfirmed" && !context.currentSource.fileBindings.length)
      throw new BatchError("Уроки содержат неподтверждённые внешние материалы.");
    return { item, step: "check", proposalId: null, reviewId: null, receiptId: null };
  }
  // Both objects are normalized by supportedPublicationDossier, including evidence order.
  if (!proposal.isCurrent || proposal.submittedBy !== actorId || proposal.editionSha256 !== item.edition ||
    proposal.id !== readiness.proposalId || JSON.stringify(proposal.supportedDossier) !== JSON.stringify(item.dossier) ||
    context.historyHasMore || history.some(e => e.actorId !== actorId || e.proposalId !== proposal.id || e.editionSha256 !== item.edition))
    throw new BatchError("На сервере другое досье, автор или редакция. Откройте карточку отдельно.");
  if (!canAcceptPublicationReview(context)) throw new BatchError("Не подтверждены материалы или досье. " + readiness.blockers.join(", "));
  const submitted = { item, proposalId: proposal.id, reviewId: null, receiptId: null };
  if (readiness.state === "review_missing" && readiness.isValidated === false && !readiness.reviewId)
    return { ...submitted, step: "submit" };
  const decision = history.find(e => e.id === readiness.reviewId);
  if (!canPublishPublication(context) || decision?.kind !== "review_decided" ||
    decision.decision !== "accepted_for_template_publication" || decision.notes !== item.notes ||
    !decision.nextReviewAt || Date.parse(decision.nextReviewAt) !== Date.parse(item.nextReviewAt))
    throw new BatchError("Решение или дата следующей проверки не совпадают с пакетом.");
  const reviewed = { ...submitted, reviewId: decision.id };
  if (readiness.isValidated === false && !history.some(e => e.kind === "publication_recorded"))
    return { ...reviewed, step: "review" };
  if (readiness.isValidated !== true || history[0]?.kind !== "publication_recorded" || history[1]?.id !== decision.id)
    throw new BatchError("Нет точного подтверждения выпуска.");
  return { ...reviewed, step: "publish", receiptId: history[0].id };
}

export const batchSteps: BatchStep[] = ["check", "submit", "review", "publish"];

/** One user-selected stage only. Every write uses the ordinary gateway and its server readback. */
export async function runBatchItem(session: BatchSession, item: BatchItem, step: BatchStep, previous?: BatchRow): Promise<BatchRow> {
  const { gateway, actorId, intents } = session;
  const target = { marketplaceId: item.marketplaceId, courseId: item.courseId };
  const assertCurrent = () => { if (!session.isCurrent()) throw new PublicationError("stale"); };
  async function checkListing(context: PublicationReviewContext) {
    assertCurrent();
    const row = await session.listing(target);
    assertCurrent();
    const owner = ownPlatformPublicationTarget(row);
    if (!owner || owner.courseId !== target.courseId || owner.marketplaceId !== target.marketplaceId ||
      !row || typeof row !== "object" || !("is_active" in row) || row.is_active !== false ||
      !("is_validated" in row) || row.is_validated !== context.readiness.isValidated ||
      !("course" in row) || !row.course || typeof row.course !== "object" || !("title" in row.course) || typeof row.course.title !== "string")
      throw new BatchError("Карточка активна, недоступна или изменилась. Проверьте владельца и статус.");
    return row.course.title;
  }
  assertCurrent();
  if (step !== "check" && previous?.item !== item) throw new PublicationError("stale");
  let context = await gateway.context(target, actorId, { expectedEdition: item.edition, proposalId: previous?.proposalId ?? undefined });
  assertCurrent();
  if (!previous?.proposalId && context.proposal?.isCurrent && context.currentSource.fileBindings.length)
    context = await gateway.context(target, actorId, { expectedEdition: item.edition, proposalId: context.proposal.id });
  const state = stateOf(item, actorId, context);
  const title = await checkListing(context);
  if (previous && (previous.proposalId !== state.proposalId || previous.reviewId !== state.reviewId ||
    previous.receiptId !== state.receiptId || previous.step !== state.step)) throw new PublicationError("stale");
  if (batchSteps.indexOf(step) <= batchSteps.indexOf(state.step)) return { ...state, title };
  if (batchSteps.indexOf(step) !== batchSteps.indexOf(state.step) + 1) throw new PublicationError("blocked");
  if (step === "publish") {
    const issues = await session.structure(target, item.edition);
    assertCurrent();
    if (issues.length) throw new BatchError("Замечания по структуре. " + issues.join(" • "));
    await checkListing(context);
  }
  assertCurrent();
  const requestId = intents.id(step, { actorId, item, proposalId: state.proposalId, reviewId: state.reviewId });
  if (step === "submit") context = await gateway.submit(target, actorId, item.edition, item.dossier, requestId);
  else if (step === "review") context = await gateway.review(context, "accepted_for_template_publication", item.notes, item.nextReviewAt, requestId);
  else if (step === "publish") context = await gateway.publish(context, requestId);
  const saved = stateOf(item, actorId, context);
  if (saved.step !== step || (state.proposalId && saved.proposalId !== state.proposalId) ||
    (state.reviewId && saved.reviewId !== state.reviewId)) throw new PublicationError("invalid_response");
  return { ...saved, title: await checkListing(context) };
}
