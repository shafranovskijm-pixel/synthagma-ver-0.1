import { linkedPremises, matchingEdition, type EnergyClarification, type PinnedContext } from "./rtnEnergyPremises";
export type { EnergyClarification } from "./rtnEnergyPremises";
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

// Preserve the position in the actual attempt even after the review is
// filtered or reordered. Workbook numbers restart in each topic.
export function repeatedNumbers(questions: RtnAttempt["questions"], edition: EnergyEdition, rows: Map<string,SheetRow>) {
  const labels=new Map<string,string>();
  const counts=new Map<number,number>();
  for(const q of questions) counts.set(q.number,(counts.get(q.number) ?? 0)+1);
  questions.forEach((q,i)=>{
    const row=rows.get(q.id);
    if (row && (counts.get(q.number) ?? 0)>1) {
      labels.set(q.id,`${edition.topics[row.topic]} · ${i+1} из ${questions.length}`);
    }
  });
  return labels;
}

// Question numbers repeat between sections, and attempts can have a different order.
// Fail back to the entire original review if a single ID or the set digest differs.
export async function linkEnergyReview(e: EnergyEdition, questions: readonly {id: string}[], feedback: readonly {id: string}[]) {
  if (questions.length !== e.count || feedback.length !== e.count) return;
  const reviewed = new Set(feedback.map(q => q.id));
  if (reviewed.size !== questions.length || questions.some(q=>!reviewed.has(q.id))) return;
  return linkEnergyQuestions(e,questions);
}

async function linkEnergyQuestions(e: EnergyEdition, questions: readonly {id:string}[]) {
  if (questions.length !== e.count) return;
  const ids = questions.map(q => q.id).sort();
  if (ids.some((id,i) => typeof id !== "string" ||
      !/^[0-9a-f]{64}$/.test(id) || id === ids[i-1])) return;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ids.join(",")));
  if (Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") !== e.idsDigest) return;
  const rows = decodeEnergyRows(e);
  if (!rows) return;
  return new Map(ids.map((id,i) => [id,rows[i]]));
}

// Original V-only cases are pinned to their own release as well.
const originalV: PinnedContext[] = [
  {
    id:"de4387d243b9a3df3ff792592bce6ff6a145d3aa393c32efbfaef9293286b086", number:43, optionCount:3,
    promptHash:"6027a49ccaaed2b7d1daf9656f15a624594f1d790d55e2f5a5df6af8f74a9299",
    feedbackHash:"033146f1b3dae710013b8f5c2e159822b4deee162cc8d49e1b1e7a6660a3e465",
    context:"Для работ в электроустановке 6 кВ уже принято решение назначить ответственного руководителя. Какое сочетание категории персонала и группы подходит?",
    note:"Диапазон в фильтре относится к перечню вопросов. В этой задаче речь об установке выше 1 000 В. Предоставление права оформляют организационно-распорядительным документом.",
    links:[{title:"Пункты 5.7 и 5.12 · Ответственный руководитель",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/5f58ca59427377b5afe409df85126cb9885ccab4/"}],
  },
  {
    id:"0c1a8ff93d2e2dcde3a3c7d10390f41d25c9cbb669c3a2f0a39c65153f2bb905", number:65, optionCount:3,
    promptHash:"6554d777f6e2b017f42fa435d97562f1f45f3f28f88ab62fd2b32f254040581c",
    feedbackHash:"a48ed8d3895e597135263b5bc569cbbab711b129d9c3cf6bb885169df0d8a717",
    context:"Рассмотрите два случая отдельно. В первом наряд выдают на работы на электродвигателях, во втором — на питающих их присоединениях в распределительном устройстве (РУ). В вариантах под «распределяющим устройством» имеется в виду РУ. Какой ответ верно передаёт оба ограничения при соблюдении остальных требований?",
    note:"Сравнивайте напряжение двигателей и принадлежность присоединений к РУ раздельно. Из этого правила нельзя вывести общее разрешение объединять обе группы работ в одном наряде.",
    links:[{title:"Пункт 6.9 · Границы наряда-допуска",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/6f3c460669836a64c9eed97ad418370b46b29758/"}],
  },
  {
    id:"07eef6d10e546e9101d37ed639abfdfd2ae09710b5fc394b3c3b4bc0ac17b3c5", number:72, optionCount:3,
    promptHash:"b0b81b20bc7990da9935a629cbcfd59b47c4544647ef227b34be9ddda6ec292a",
    feedbackHash:"c1ffa9565d7b479a0b5af4c2df0e6ac407986765c9f22e1d76cc26a5dc322188",
    context:"В наземном распределительном устройстве 0,4 кВ с простой наглядной схемой запланирована работа по наряду-допуску со снятием напряжения. Работнику оперативного персонала с III группой приказом предоставлены права производителя работ и допускающего. Случай п. 42.5 исключён. Выберите ответ, учитывающий и возможность совмещения, и порядок подготовки рабочего места.",
    note:"Сначала проверьте условия совмещения по таблице 2. Затем рассмотрите отдельно требование пункта 10.2 к подготовке места. Для специального случая из пункта 42.5 предусмотрено исключение.",
    links:[
      {title:"Пункты 5.8, 5.9, 5.12 и 5.13 · Полномочия",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/5f58ca59427377b5afe409df85126cb9885ccab4/"},
      {title:"Таблица 2 · Совмещение обязанностей",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/4e92c731969781306ebd1095867d2385f83ac7af/"},
      {title:"Пункт 10.2 · Подготовка рабочего места",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/f6e055b649a1c61572a9a66088cb3f04645c6872/"},
      {title:"Пункт 42.5 · Исключение",url:"https://www.consultant.ru/document/cons_doc_LAW_372952/7511d177b57021cd56695a4e10d4826fb708fd13/"},
    ],
  },
];

async function textDigest(text:string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,"0")).join("");
}

function entries(org:string, edition:EnergyEdition) {
  const cases=linkedPremises(org,edition);
  if (cases.length && edition.release==="ef099f06-962d-4f89-b8c9-56d4d2d33e5e") cases.push(...originalV);
  return cases;
}

async function matchesPrompt(q:RtnAttempt["questions"][number] | undefined, entry:PinnedContext) {
  if (!q || q.number!==entry.number || q.training_context != null || q.reviewed_display_text != null ||
      q.options_origin!=="official" || q.expected_correct_count!==1 || q.options.length!==entry.optionCount) return false;
  const sorted=[...q.options].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const parts=[q.id,q.text,...sorted.flatMap(o=>[o.id,o.text])];
  if (parts.some(s=>typeof s!=="string" || s.includes("\u001f"))) return false;
  return await textDigest(parts.join("\u001f"))===entry.promptHash;
}

// Standalone learner practice only. The start endpoint includes the bank code
// but returns assignment_id only on resume. Never change the attempt snapshot.
export function energyExerciseEdition(owner:Enrollment, attempt:RtnAttempt) {
  if (attempt.status!=="active" || attempt.managed_context || attempt.code!==owner.code ||
      (attempt.assignment_id!=null && attempt.assignment_id!==owner.id) ||
      (attempt.total!=null && attempt.total!==attempt.questions.length)) return;
  const e=findEdition(owner.code,owner.bank_id,attempt.release_id,attempt.questions.length);
  return e && matchingEdition(owner.organization_id,e) ? e : undefined;
}

// Before answering, show only the premises of the exercise. No feedback,
// answer IDs or grading data are requested or returned by this path.
export async function energyExerciseGuide(owner:Enrollment, attempt:RtnAttempt) {
  const contexts=new Map<string,string>();
  const e=energyExerciseEdition(owner,attempt);
  if (!e) return;
  const rows=await linkEnergyQuestions(e,attempt.questions);
  if (!rows) return;
  await Promise.all(entries(owner.organization_id,e).map(async entry=>{
    if (await matchesPrompt(attempt.questions.find(q=>q.id===entry.id),entry)) {
      contexts.set(entry.id,entry.context);
    }
  }));
  return {contexts,labels:repeatedNumbers(attempt.questions,e,rows)};
}

// Only called after the exact submitted set passed linkEnergyReview. A new
// release, a revised explanation or a pre-existing training context wins.
export async function energyReviewClarifications(
  organizationId:string, edition:EnergyEdition, questions:RtnAttempt["questions"],
  feedback:NonNullable<RtnAttempt["feedback"]>,
) {
  const notes=new Map<string,EnergyClarification>();
  await Promise.all(entries(organizationId,edition).map(async entry=>{
    const explanation=feedback.find(item=>item.id===entry.id)?.explanation;
    if (!explanation) return;
    const [match,feedbackHash]=await Promise.all([
      matchesPrompt(questions.find(item=>item.id===entry.id),entry), textDigest(explanation),
    ]);
    if (match && feedbackHash===entry.feedbackHash) notes.set(entry.id,entry);
  }));
  return notes;
}
