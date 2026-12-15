import { useEffect, useId, useState } from "react";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { fetchCourseFileOrganization } from "@/api/courseLibrary";
import { classifiedCourseOrigin } from "@/lib/courseClassification";
import { releaseIndex } from "@/lib/practiceReleaseIndex";
import { authoredReview } from "@/lib/practiceAuthoredReview";
import { answerDeadline, listedReview } from "@/lib/practiceListReview";
import {
  availableWorkbooks, practiceEditionNumber, readWorkbook, verifiedAnswerReview, sourceApproval, WORKBOOK_TYPE,
  type WorkbookRelease,
} from "@/lib/practiceWorkbook";

// Same course and visible assignments as the student reader. Fetch only the
// headers here; historical workbook bodies can be several MB per course.
export async function fetchPracticeScope(courseId: string) {
  const { data, error } = await supabase.from("courses")
    .select("id,organization_id,title,source_course_id,practice:course_documents!course_documents_course_id_fkey(id,course_id,name,type,file_url,visible_to_students,library_document_id,library_category)")
    .eq("id", courseId).eq("practice.type", WORKBOOK_TYPE).maybeSingle();
  if (error) {
    // A missing nested projection must not hide ordinary course files.
    const organizationId = await fetchCourseFileOrganization(courseId);
    if (!organizationId) return null;
    return { organizationId, origin: undefined, failed: true, areas: [], missing: [], unmatched: [] };
  }
  if (data?.id !== courseId || !data.organization_id) return null;
  const docs = data.practice.filter(d => d.course_id === courseId && d.type === WORKBOOK_TYPE &&
    d.library_document_id === null && d.library_category === null);
  const origin = classifiedCourseOrigin(data.title, courseId, data.source_course_id);
  const expected = [...new Set(releaseIndex.filter(r => r.course === origin).map(r => r.code))];
  const areas = availableWorkbooks(courseId, docs.map(d => ({ ...d, documentType: d.type })),
    data.title, data.source_course_id);
  const used = new Set(areas.flatMap(r => [r, ...(r.previous ?? [])])
    .flatMap(r => [r.document, r.readingDocument]));
  return {
    failed: false,
    origin,
    organizationId: data.organization_id,
    areas,
    missing: expected.filter(code => !areas.some(r => r.code === code)),
    unmatched: docs.filter(d => !used.has(d.id)).map(d => ({ id: d.id, name: d.name, hidden: !d.visible_to_students })),
  };
}

const date = (s: string) => new Date(s).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });
const deadline = (s: string) => date(s) + ", " + new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", hourCycle: "h23", hour: "2-digit", minute: "2-digit",
}).format(new Date(s)) + " МСК";

async function verifyFile(release: WorkbookRelease) {
  const load = async (id: string) => {
    const { data, error } = await supabase.from("course_documents").select("description")
      .eq("course_id", release.course).eq("id", id).eq("type", WORKBOOK_TYPE)
      .eq("visible_to_students", true).is("file_url", null)
      .is("library_document_id", null).is("library_category", null).maybeSingle();
    if (error || !data?.description) throw new Error("unavailable");
    return data.description;
  };
  const [body, extra] = await Promise.all([
    load(release.document), release.readingDocument ? load(release.readingDocument) : undefined,
  ]);
  const book = await readWorkbook(body, release, extra);
  // Do not retain exercises, keys or temporary file URLs in the component.
  return {
    source: book.source, approval: sourceApproval(book), received: book.observedAt,
    reviewDue: verifiedAnswerReview(book, release)?.reviewDue ?? book.reviewDue, authored: book.kind === "authored",
  };
}

function ReviewDates({ release }: { release: WorkbookRelease }) {
  const review = authoredReview(release);
  const listed = listedReview(release);
  const until = answerDeadline(release);
  if (!until) return null;
  return <p className="text-xs">
    {review && <>Основания ответов проверены {date(review.checkedOn)}. </>}
    {listed && <>Срок действия норм проверен {date(listed.checkedOn)}. </>}
    Проверка ответов до {deadline(until)}. Затем только чтение.
  </p>;
}

function FileCheck({ release }: { release: WorkbookRelease }) {
  const [result, setResult] = useState<"idle" | "pending" | "error" | Awaited<ReturnType<typeof verifyFile>>>("idle");
  const check = async () => {
    setResult("pending");
    try { setResult(await verifyFile(release)); }
    catch { setResult("error"); }
  };
  return <div className="mt-1 text-xs leading-relaxed" role="status">
    {typeof result !== "string" ? <>
      <p className="font-medium">Файл совпадает с учебной редакцией.</p>
      {!result.authored && result.source && <>
        <a className="underline underline-offset-2" href={result.source} target="_blank" rel="noopener noreferrer">
          {result.approval ? "Перечень от " + date(result.approval.date) + " № " + result.approval.order : "Перечень без подтверждённой даты"}
        </a>
        <p>PDF получен {date(result.received)} (МСК). Изменения на сайте ведомства здесь не проверяются.</p>
      </>}
      <p>{Date.now() >= Date.parse(result.reviewDue + "T00:00:00+03:00")
        ? "Плановая сверка от " + date(result.reviewDue) + " пока не подтверждена."
        : "Плановая сверка назначена на " + date(result.reviewDue) + "."}</p>
    </> : <>
      {result === "error" && <p>Не удалось подтвердить файл. Проверьте доступ и редакцию до назначения курса.</p>}
      <Button type="button" variant="outline" size="sm" disabled={result === "pending"} onClick={check}>
        {result === "pending" ? "Идёт сверка…" : result === "error" ? "Повторить сверку" : "Сверить файл"}
      </Button>
    </>}
  </div>;
}

type PracticeScope = NonNullable<Awaited<ReturnType<typeof fetchPracticeScope>>>;

type ScopeKey = { courseId: string; organizationId: string; origin: string };

// Both staff entry points work even if the course has no electronic library.
// Opening a list of courses never loads the documents for every row.
export function CoursePracticeDisclosure({ courseId, title, sourceCourseId, organizationId }: {
  courseId: string; title: string; sourceCourseId?: string | null; organizationId: string;
}) {
  const origin = classifiedCourseOrigin(title, courseId, sourceCourseId);
  if (!organizationId || !origin || !releaseIndex.some(r => r.course === origin)) return null;
  return <PracticeDisclosure key={JSON.stringify([organizationId, courseId, title, origin])}
    organizationId={organizationId} courseId={courseId} origin={origin} />;
}

function PracticeDisclosure(props: ScopeKey) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return <div className="min-w-0">
    <button type="button" className="my-1 inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-sm font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(value => !value)}>
      <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
      {open ? "Свернуть сведения" : "Проверить тренажёр"}
    </button>
    {open && <div id={panelId} className="mb-2"><PracticeDetails {...props} /></div>}
  </div>;
}

function PracticeDetails({ courseId, organizationId, origin }: ScopeKey) {
  const [scope, setScope] = useState<PracticeScope | "error" | null>(null);
  useEffect(() => {
    let current = true;
    fetchPracticeScope(courseId).then(result => {
      if (!current) return;
      setScope(result && result.organizationId === organizationId && !result.failed &&
        result.origin === origin ? result : "error");
    }).catch(() => { if (current) setScope("error"); });
    return () => { current = false; };
  }, [courseId, organizationId, origin]);
  if (!scope) return <p role="status">Проверяем привязку к курсу…</p>;
  if (scope === "error") return <p role="alert">Не удалось подтвердить привязку. Проверьте доступ и откройте сведения ещё раз.</p>;
  return <CoursePracticeSummary scope={scope} />;
}

export function CoursePracticeSummary({ scope }: { scope: PracticeScope }) {
  const { areas, missing, unmatched } = scope;
  if (scope.failed) return <p role="alert">Не удалось загрузить сведения о тренажёрах. Откройте материалы ещё раз.</p>;
  if (!areas.length && !missing.length && !unmatched.length) return null;
  return <section className="min-w-0 space-y-2 rounded-xl bg-secondary/30 p-4 text-sm [overflow-wrap:anywhere]" aria-label="Самоподготовка">
    <h4 className="flex items-center gap-2 font-medium">
      <BookOpen className="h-5 w-5 shrink-0 text-primary" /> Обучающий тренажёр
    </h4>
    {!!areas.length && <p className="text-xs text-muted-foreground">Ученик открывает его в уроке. Итоговые попытки не расходуются.</p>}
    {missing.length > 0 && <p>Проверьте привязку до назначения. Нет однозначно доступной редакции для {missing.join(", ")}.</p>}
    {areas.map(r => <div key={r.document} className="space-y-1 border-t pt-2">
      <p className="font-medium">{r.code} · {r.name}</p>
      <p>Редакция {practiceEditionNumber(r)}{r.releasedOn && " от " + date(r.releasedOn)}
        {r.archived && " · Только архив"}</p>
      {r.archived
        ? <p>Новая редакция в этом курсе недоступна. Сохранённые отметки можно посмотреть в архиве.</p>
        : <>
          <p className="text-xs">{r.kind === "authored" ? "Авторский практикум" : "Учебные задания по перечню Ростехнадзора"} · С разбором {r.graded} из {r.total}</p>
          <ReviewDates release={r} />
          <FileCheck release={r} />
        </>}
      {!!r.previous?.length && <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer py-1">Предыдущие редакции · {r.previous.length}</summary>
        {r.previous.map(old => <p key={old.document}>Редакция {practiceEditionNumber(old)} · Только чтение</p>)}
      </details>}
    </div>)}
    {unmatched.map(d => <p key={d.id} className="text-xs text-muted-foreground">
      {d.name} · {d.hidden ? "Скрыто от учеников" : "Проверьте привязку к программе"}
    </p>)}
  </section>;
}
