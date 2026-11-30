import type { RtnBank } from "@/types/rostechnadzor";
import { rtnOfficialQuestionDates } from "@/lib/rtnOfficialQuestionDates";

export type RtnQuestionBankIdentityInput = Pick<RtnBank,
  "code" | "source_id" | "source_revision_id" | "approved_on"
> & Partial<Pick<RtnBank, "source_acquisition_method" | "source_received_at" | "bank_revision_id" | "question_count" | "release_id" | "active_release">> & {
  coverage?: unknown;
};

const sourceIds = {
  industrial: "c8b8b3b6-39d7-430b-b198-b5073b0741b2",
  chemical: "b13b7a50-ed1b-41bd-aab7-a017e1869e6d",
  energy: "69bb9b88-ac67-408f-9977-53a92afed950",
} as const;

const originalRevisions = {
  industrial: "31f41b6d-b527-44a7-8a29-8d6f76ddde9b",
  chemical: "6cf84a8d-f38a-458a-9ac2-de6a15845dd3",
  energy: "9ece8edd-746e-4216-86a3-1c87f6d6f9fd",
} as const;
// Counts validate the server's coverage against this exact reviewed original.
// They are never used to fill missing coverage or to label a future revision.
const energyCounts: Record<string, number> = { I: 569, II: 841, III: 276, IV: 276, V: 701, VI: 452 };

const energyCategories: Record<string, string> = {
  I: "Работники электросетевых и обслуживающих организаций",
  II: "Работники электростанций, включая комбинированную выработку и гидроэлектростанции",
  III: "Работники организаций — потребителей тепловой энергии и обслуживающих организаций",
  IV: "Работники теплоснабжающих и теплосетевых организаций",
  V: "Работники организаций — потребителей электрической энергии и обслуживающих организаций",
  VI: "Работники субъектов оперативно-диспетчерского управления",
};

function family(bank: RtnQuestionBankIdentityInput) {
  const code = bank.code.trim().toUpperCase().replace(/^А\./, "A.").replace(/^Б\./, "B.");
  if (bank.source_id === sourceIds.industrial && /^A\.1(?:-|$)/.test(code)) {
    return { sourceRevision: originalRevisions.industrial, sourceCount: 211, code: "А.1", title: "Основы промышленной безопасности", audience: "Подготовка по общим требованиям промышленной безопасности" };
  }
  if (bank.source_id === sourceIds.chemical && /^B\.1\.1(?:-|$)/.test(code)) {
    return { sourceRevision: originalRevisions.chemical, sourceCount: 176, code: "Б.1.1", title: "Химически опасные производственные объекты", audience: "Подготовка по области Б.1.1 — эксплуатация химически опасных производственных объектов" };
  }
  if (bank.source_id === sourceIds.energy) {
    if (code === "ENERGY-V (НЕПРОМ. ПОТРЕБИТЕЛИ)" || code === "ENERGY-V-NONINDUSTRIAL-CORE") {
      return { sourceRevision: originalRevisions.energy, sourceCount: 81, code: "V · непромышленные потребители", title: "Энергонадзор", audience: "Работники непромышленных потребителей электрической энергии" };
    }
    const section = code.match(/^ENERGY-(VI|IV|III|II|I|V)(?:-|$)/)?.[1];
    if (section) return { sourceRevision: originalRevisions.energy, sourceCount: energyCounts[section], code: `Раздел ${section}`, title: "Энергонадзор", audience: energyCategories[section] };
  }
  return null;
}

function isoDay(value: string): string {
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
}

function coherentRelease(bank: RtnQuestionBankIdentityInput): boolean {
  if (bank.active_release === undefined || bank.active_release === null) return true;
  const active = bank.active_release;
  return typeof active === "object" && typeof bank.release_id === "string" && !!bank.release_id
    && active.release_id === bank.release_id
    && typeof bank.source_revision_id === "string" && !!bank.source_revision_id
    && active.source_revision_id === bank.source_revision_id
    && typeof bank.bank_revision_id === "string" && !!bank.bank_revision_id
    && active.bank_revision_id === bank.bank_revision_id
    && Number.isSafeInteger(active.question_count) && active.question_count === bank.question_count;
}

function receivedAt(bank: RtnQuestionBankIdentityInput): string | null {
  const value = bank.source_received_at;
  if (!coherentRelease(bank) || !bank.source_revision_id || !["admin_upload", "official_http"].includes(bank.source_acquisition_method || "")
    || typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) return null;
  const day = value.slice(0, 10);
  if (Number(day.slice(0, 4)) < 1) return null;
  if (new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) return null;
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" })
    .format(new Date(value));
}

function coverageLabel(bank: RtnQuestionBankIdentityInput): string {
  const c = bank.coverage;
  const known = family(bank);
  if (!coherentRelease(bank) || !known || known.sourceRevision !== bank.source_revision_id || !bank.bank_revision_id || !c || typeof c !== "object" || Array.isArray(c)) return "Объём официального банка не подтверждён";
  const { kind, question_count: count, source_question_count: full } = c as Record<string, unknown>;
  if (typeof kind !== "string" || !["module", "full_bank"].includes(kind) || typeof count !== "number" || typeof full !== "number"
    || !Number.isSafeInteger(count) || !Number.isSafeInteger(full) || count < 0 || full <= 0 || count > full || full !== known.sourceCount || kind === "full_bank" && count !== full
    || bank.question_count !== undefined && (typeof bank.question_count !== "number" || !Number.isSafeInteger(bank.question_count) || bank.question_count !== count)) return "Объём официального банка не подтверждён";
  if (kind === "full_bank" && count === full) return `${count} вопросов в официальном банке`;
  return `В учебном модуле ${count} из ${full} вопросов официального банка`;
}

/** Display facts only. The workspace source fields are pinned to its active release.
 * A pending original is a separate fact and must not replace that release's dates.
 */
export function rtnQuestionBankIdentity(bank: RtnQuestionBankIdentityInput) {
  const known = family(bank);
  const audienceConfirmed = !!known && known.sourceRevision === bank.source_revision_id && coherentRelease(bank);
  const official = known && coherentRelease(bank) ? rtnOfficialQuestionDates({ ...bank, pending_source_revision_id: null }) : { approved_on: null, effective_from: null };
  return {
    code: known?.code ?? null,
    title: known?.title ?? "Банк вопросов Ростехнадзора",
    audienceLabel: audienceConfirmed ? bank.source_id === sourceIds.energy ? "Категории работников" : "Область подготовки" : "Для кого банк",
    audience: audienceConfirmed ? known!.audience : known ? "Категория работников этой редакции не подтверждена" : "Категория работников не подтверждена",
    editionLabel: official.effective_from ? `Официальные вопросы с ${isoDay(official.effective_from)}`
      : official.approved_on ? `Вопросы утверждены ${isoDay(official.approved_on)}` : "Дата официальной редакции не подтверждена",
    approvalLabel: official.effective_from && official.approved_on ? `Вопросы утверждены ${isoDay(official.approved_on)}` : null,
    receivedLabel: bank.source_acquisition_method === "official_http" ? "Получен в СИНТАГМУ" : bank.source_acquisition_method === "admin_upload" ? "Загружен в СИНТАГМУ" : "Файл в СИНТАГМЕ",
    receivedAt: receivedAt(bank),
    coverageLabel: coverageLabel(bank),
  };
}

export function rtnQuestionBankOfficialUrl(value: string | null | undefined): string | null {
  try {
    const url = new URL(value || "");
    return url.protocol === "https:" && !url.username && !url.password && !url.port
      && (url.hostname === "gosnadzor.ru" || url.hostname.endsWith(".gosnadzor.ru")) ? url.href : null;
  } catch { return null; }
}
