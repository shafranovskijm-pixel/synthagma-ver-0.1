export interface RtnOfficialQuestionDateSource {
  source_id: string;
  source_revision_id: string | null;
  pending_source_revision_id?: string | null;
  approved_on?: string | null;
}
export interface RtnOfficialQuestionDates { approved_on: string | null; effective_from: string | null }

// Immutable DB revision→original hashes independently read29Nov23:25UTC.
// Dates come from captured official originals/page evidence, never upload or
// learning-release dates. A new revision requires a new provenance binding.
const bindings = [
  { source: "69bb9b88-ac67-408f-9977-53a92afed950", revision: "9ece8edd-746e-4216-86a3-1c87f6d6f9fd", sha256: "d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db", approved_on: "2026-08-10", effective_from: "2026-09-01" },
  { source: "b13b7a50-ed1b-41bd-aab7-a017e1869e6d", revision: "6cf84a8d-f38a-458a-9ac2-de6a15845dd3", sha256: "3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53", approved_on: "2024-08-01", effective_from: null },
  // The current A.1 PDF has no confirmed approval/application date. Its current
  // catalogue's2024 heading does not establish a date for this original.
  { source: "c8b8b3b6-39d7-430b-b198-b5073b0741b2", revision: "31f41b6d-b527-44a7-8a29-8d6f76ddde9b", sha256: "69349ffd501308449e68a7f46caf416808faec2795ae72f8f424f7eea9d49bcc", approved_on: null, effective_from: null },
] as const;
/** Check file identity for a separate, versioned projection of workbook rows. */
export function matchesRtnOriginal(input: { source_id: string; source_revision_id: string; sha256: string }) {
  return bindings.some(item => item.source === input.source_id && item.revision === input.source_revision_id &&
    item.sha256 === input.sha256);
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function confirmedDate(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

/** ISO official dates only; no requests, state mutation or learning-date input. */
export function rtnOfficialQuestionDates(bank: RtnOfficialQuestionDateSource): RtnOfficialQuestionDates {
  const unknown = { approved_on: null, effective_from: null };
  const pending = typeof bank.pending_source_revision_id === "string" && bank.pending_source_revision_id.trim() ? bank.pending_source_revision_id : null;
  const pendingChanged = !!pending && pending !== bank.source_revision_id;
  const revision = pendingChanged ? pending : bank.source_revision_id;
  if (!uuid.test(bank.source_id) || !revision || !uuid.test(revision)) return unknown;
  const bound = bindings.find(item => item.source === bank.source_id && item.revision === revision);
  if (bound) return { approved_on: bound.approved_on, effective_from: bound.effective_from };
  // Never lend a known source's old date to a new/unrecognized original.
  if (pendingChanged || bindings.some(item => item.source === bank.source_id)) return unknown;
  // Preserve other genuinely verified legacy approval metadata only when bound
  // to the displayed current revision. There is no official effective-date
  // fallback because bank.effective_from belongs to the learning release.
  return { approved_on: confirmedDate(bank.approved_on), effective_from: null };
}
