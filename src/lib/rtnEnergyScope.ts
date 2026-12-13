import type { RtnAssignmentDetail, RtnAttempt, RtnBank, RtnStudentAssignment } from "@/types/rostechnadzor";
import { energyEditions, energyOriginal, type EnergyEdition } from "./rtnEnergyIndex";
import { rtnOfficialQuestionDates, matchesRtnOriginal } from "./rtnOfficialQuestionDates";

// Names identify sheets in an existing assignment. Never infer eligibility,
// personnel category or an electrical group from the wording of a course.
export const energySheets = new Map([
  ["ENERGY-I-AUTHORIAL-CORE", "I · Электрические сети"],
  ["ENERGY-II-AUTHORIAL-CORE", "II · Электростанции"],
  ["ENERGY-III-FIRST-AID", "III · Потребители тепла"],
  ["ENERGY-IV-FIRST-AID", "IV · Теплоснабжение и тепловые сети"],
  ["ENERGY-V-AUTHORIAL-CORE", "V · Потребители электроэнергии"],
  ["ENERGY-V-NONINDUSTRIAL-CORE", "V · Непромышленные потребители"],
  ["ENERGY-VI-CONSUMER-PERSONNEL-FIRSTAID", "VI · Оперативно-диспетчерское управление"],
]);

const dates = rtnOfficialQuestionDates(energyOriginal);
export const energyApplicationDate = dates.effective_from?.split("-").reverse().join(".");
const verifiedSource = matchesRtnOriginal(energyOriginal) && !!dates.approved_on && !!dates.effective_from;
type Enrollment = Pick<RtnStudentAssignment,"id" | "organization_id" | "code" | "bank_id">;

function findEdition(code: string, bank: string, release: string | null, count: number) {
  return verifiedSource ? energyEditions.find(e => e.code === code && e.bank === bank &&
    e.release === release && e.count === count) : undefined;
}

export function energyIntroduction(owner: Enrollment, detail: RtnAssignmentDetail) {
  const a = detail.assignment;
  if (a.organization_id !== owner.organization_id || a.id !== owner.id ||
      a.bank_id !== owner.bank_id || a.code !== owner.code) return;
  const edition = findEdition(a.code, a.bank_id, detail.release.id, detail.release.question_count);
  if (!edition) return;
  if (edition.moduleFrom !== detail.release.effective_from ||
      (detail.source.approved_on != null && detail.source.approved_on !== dates.approved_on)) {
    return { conflict: true } as const;
  }
  return { conflict: false, edition, dates } as const;
}

export function staffEnergyEdition(bank: RtnBank) {
  const e = findEdition(bank.code, bank.id, bank.release_id, bank.question_count);
  if (!e || bank.bank_revision_id !== e.revision || bank.source_id !== energyOriginal.source_id ||
      bank.source_revision_id !== energyOriginal.source_revision_id ||
      (bank.effective_from != null && bank.effective_from !== e.moduleFrom) ||
      (bank.approved_on != null && bank.approved_on !== dates.approved_on)) return;
  const active = bank.active_release;
  if (active && (active.release_id !== e.release || active.question_count !== e.count ||
    active.bank_revision_id !== e.revision || active.source_revision_id !== energyOriginal.source_revision_id ||
    active.effective_from !== e.moduleFrom || (active.approved_on != null && active.approved_on !== dates.approved_on))) return;
  const coverage = bank.coverage;
  if (coverage && (coverage.kind !== "module" || coverage.source_question_count !== e.sourceCount ||
    coverage.question_count !== e.count)) return;
  return e;
}

export interface SheetRow { topic: number; flags: number }
export function matchesEnergyPair(row: SheetRow, pair: string) {
  if (!pair) return true;
  if (!/^[CD][EFGH]$/.test(pair)) return false;
  const mask = (1 << "CDEFGH".indexOf(pair[0])) | (1 << "CDEFGH".indexOf(pair[1]));
  return (row.flags & mask) === mask;
}

export function decodeEnergyRows(e: EnergyEdition) {
  if (e.flags.length !== e.count * 3 || !/^[a-f0-9]+$/.test(e.flags)) return;
  const rows: SheetRow[] = [];
  for (let i = 0; i < e.flags.length; i += 3) {
    const topic = Number(e.flags[i]);
    const flags = parseInt(e.flags.slice(i+1,i+3),16);
    if (!e.topics[topic] || flags > 63 || (e.coverage.sheet ? flags !== 0 : !(flags & 3) || !(flags & 60))) return;
    rows.push({ topic, flags });
  }
  for (const [pair, counts] of Object.entries(e.coverage)) {
    if (rows.filter(row => matchesEnergyPair(row, pair === "sheet" ? "" : pair)).length !== counts[1]) return;
  }
  return rows;
}

export function resultEnergyEdition(owner: Enrollment, attempt: RtnAttempt) {
  if (attempt.status !== "submitted" || (attempt.assignment_id != null && attempt.assignment_id !== owner.id) ||
    (attempt.code != null && attempt.code !== owner.code) ||
    (attempt.total != null && attempt.total !== attempt.questions.length)) return;
  return findEdition(owner.code, owner.bank_id, attempt.release_id, attempt.questions.length);
}

// Question numbers repeat between sections, and attempts can have a different order.
// Fail back to the entire original review if a single ID or the set digest differs.
export async function linkEnergyReview(e: EnergyEdition, questions: readonly {id: string}[], feedback: readonly {id: string}[]) {
  if (questions.length !== e.count || feedback.length !== e.count) return;
  const ids = questions.map(q => q.id).sort();
  const reviewed = new Set(feedback.map(q => q.id));
  if (reviewed.size !== ids.length || ids.some((id,i) => typeof id !== "string" ||
      !/^[0-9a-f]{64}$/.test(id) || !reviewed.has(id) || id === ids[i-1])) return;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ids.join(",")));
  if (Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") !== e.idsDigest) return;
  const rows = decodeEnergyRows(e);
  if (!rows) return;
  return new Map(ids.map((id,i) => [id,rows[i]]));
}
