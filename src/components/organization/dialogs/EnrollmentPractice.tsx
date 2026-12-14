import { useEffect, useMemo, useState } from "react";
import {
  classifiedCourseOrigin, classifiedCourseTitle, matchesClassifiedCourse, parseCourseCodeSearch,
} from "@/lib/courseClassification";

interface Course {
  id: string;
  title: string;
  source_course_id?: string | null;
  is_published: boolean;
}

type Areas = ReadonlyMap<string, readonly string[]>;
const empty: Areas = new Map();

async function resolveAreas(organizationId: string, rows: Course[], signal: AbortSignal) {
  const [{ supabase }, { WORKBOOK_TYPE, availableWorkbooks }] = await Promise.all([
    import("@/integrations/supabase/client"), import("@/lib/practiceWorkbook"),
  ]);
  const codes = new Map<string, string[]>();
  for (let offset = 0; offset < rows.length; offset += 32) {
    if (signal.aborted) return;
    const batch = rows.slice(offset, offset + 32);
    // Only headers in the current organisation. No question bodies or parent documents.
    const { data, error } = await supabase.from("courses")
      .select("id,organization_id,title,source_course_id,is_published,practice:course_documents!course_documents_course_id_fkey(id,course_id,type,name,visible_to_students,file_url,library_document_id,library_category)")
      .eq("organization_id", organizationId).eq("is_published", true)
      .in("id", batch.map(c => c.id))
      .eq("practice.type", WORKBOOK_TYPE).eq("practice.visible_to_students", true)
      .abortSignal(signal);
    if (signal.aborted) return;
    if (error || !data) throw new Error("practice_headers");
    for (const c of data) {
      const row = batch.find(item => item.id === c.id);
      if (!row || c.organization_id !== organizationId || !c.is_published ||
          row.title !== c.title || (row.source_course_id ?? null) !== c.source_course_id ||
          !Array.isArray(c.practice)) continue;
      const headers = c.practice.filter(d => d.course_id === c.id && d.type === WORKBOOK_TYPE &&
        d.file_url === null && d.library_document_id === null && d.library_category === null)
        .map(d => ({ ...d, documentType: d.type }));
      codes.set(c.id, availableWorkbooks(c.id, headers, c.title, c.source_course_id)
        .filter(r => !r.archived && r.expires && Date.parse(r.expires) > Date.now()).map(r => r.code));
    }
  }
  return codes;
}

export function useEnrollmentPractice(open: boolean, org: string | null | undefined, courses: Course[]) {
  // Search and changes to the selection must not cause repeated reads.
  const candidates = open && org ? courses.filter(c => c.is_published &&
    classifiedCourseOrigin(c.title, c.id, c.source_course_id)).map(c => ({
      id: c.id, title: c.title, source_course_id: c.source_course_id, is_published: true,
    })) : [];
  const key = candidates.length ? JSON.stringify([org, candidates]) : "";
  const scope = useMemo(() => ({ key }), [key]);
  const [result, setResult] = useState<{ scope: object; codes: Areas; failed?: boolean }>();
  useEffect(() => {
    if (!scope.key) return;
    const controller = new AbortController();
    const [organizationId, rows] = JSON.parse(scope.key) as [string, Course[]];
    void resolveAreas(organizationId, rows, controller.signal).then(codes => {
      if (codes && !controller.signal.aborted) setResult({ scope, codes });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ scope, codes: empty, failed: true });
    });
    return () => controller.abort();
  }, [scope]);
  const current = result?.scope === scope ? result : undefined;
  return {
    codes: current?.codes ?? empty,
    notice: current?.failed ? "Не удалось проверить тренажёры. Попробуйте открыть список ещё раз."
      : scope.key && !current ? "Проверяем тренажёры…" : null,
  };
}

export function matchesEnrollmentCourse(course: Course, query: string, codes: Areas) {
  const { id, title, source_course_id } = course;
  if (!course.is_published || !matchesClassifiedCourse(title, query, id, source_course_id)) return false;
  // A programme code or an explicitly named course remains searchable.
  // A narrower alias such as Б.9.3 requires a current assignment in THIS copy.
  const area = parseCourseCodeSearch(query)?.code;
  if (!area || parseCourseCodeSearch(classifiedCourseTitle(title, id, source_course_id))?.code === area) return true;
  return codes.get(id)?.includes(area) === true;
}

export function PracticeCaption({ codes }: { codes?: readonly string[] }) {
  if (!codes?.length) return null;
  return <span className="block text-xs text-primary break-words">Тренажёр · {codes.join(" · ")}</span>;
}
