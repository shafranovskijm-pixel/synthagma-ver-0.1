export type ManagedRtnKnownDateKind = "approved_on" | "effective_from" | "edition_on";
export type ManagedRtnOfficialDateKind = ManagedRtnKnownDateKind | "unknown_date";
export type ManagedRtnOfficialDateEvidence =
  | { official_edition_on: string; official_date_kind: ManagedRtnKnownDateKind }
  | { official_edition_on: null; official_date_kind: "unknown_date" };

export interface ManagedRtnPassport {
  scope: {
    area_code: string;
    kind: "full_bank" | "module";
    question_count: number;
    source_question_count: number;
    label: string;
  };
  dates: ManagedRtnOfficialDateEvidence & {
    official_approved_on: string | null;
    source_received_at: string | null;
    learning_effective_from: string | null;
    published_at: string | null;
  };
  source: {
    primary_evidence_url: string;
    verified_at: string;
    last_success_at: string | null;
    last_checked_at: string | null;
    check_status: string | null;
  };
}

export function isManagedRtnDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) return false;
  const day = value.slice(0, 10);
  const dayTime = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(dayTime) && new Date(dayTime).toISOString().slice(0, 10) === day
    && Number.isFinite(Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value));
}

/** Unknown is explicit and cannot borrow a receipt/catalogue date. */
export function isManagedRtnOfficialDateEvidence(officialDate: unknown, kind: unknown): boolean {
  if (kind === "unknown_date") return officialDate === null;
  return ["approved_on", "effective_from", "edition_on"].includes(String(kind))
    && typeof officialDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(officialDate) && isManagedRtnDate(officialDate);
}

/** Official calendar dates must not shift with the browser's time zone. */
export function managedRtnDate(value: string | null): string | null {
  if (!isManagedRtnDate(value)) return null;
  if (value.length === 10) return `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}`;
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(value));
}

export function managedRtnCoverage(scope: ManagedRtnPassport["scope"]): string {
  const { question_count: count, source_question_count: total } = scope;
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(total) || count < 1 || total < count
    || (scope.kind === "full_bank" && count !== total)) return "Охват вопросов не подтверждён";
  return scope.kind === "full_bank"
    ? `${scope.area_code}: ${count} из ${total} вопросов банка`
    : `${scope.area_code}: учебный модуль — ${count} из ${total} вопросов банка`;
}

export function managedRtnDateRows(passport: ManagedRtnPassport): { label: string; value: string }[] {
  const dates = passport.dates;
  const published = managedRtnDate(dates.published_at);
  const effective = managedRtnDate(dates.learning_effective_from);
  return [
    dates.official_date_kind === "unknown_date"
      ? { label: "Официальная дата банка", value: "Не указана в подтверждённом источнике" }
      : { label: dates.official_date_kind === "effective_from" ? "Банк применяется с" : dates.official_date_kind === "approved_on" ? "Банк утверждён" : "Официальная редакция банка", value: managedRtnDate(dates.official_edition_on) ?? "Дата не подтверждена" },
    { label: "Первичный источник проверен", value: managedRtnDate(passport.source.verified_at) ?? "Проверка не подтверждена" },
    { label: "Получен СИНТАГМОЙ", value: managedRtnDate(dates.source_received_at) ?? "Дата получения не подтверждена" },
    { label: "Учебная редакция", value: [published ? `Опубликована ${published}` : "Публикация не подтверждена", effective ? `для новых попыток с ${effective}` : null].filter(Boolean).join("; ") },
    { label: "Автоматическая проверка источника", value: managedRtnDate(passport.source.last_success_at) ?? "Успешная автоматическая проверка не подтверждена" },
  ];
}

export function managedRtnSourceCheckNotice(source: ManagedRtnPassport["source"]): string | null {
  if (source.check_status !== "error") return null;
  const checked = managedRtnDate(source.last_checked_at);
  return `Последняя проверка${checked ? ` ${checked}` : ""} не удалась. Это не подтверждает отсутствие обновлений.`;
}
