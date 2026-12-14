import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { classifiedCourseOrigin } from "@/lib/courseClassification";
import type { StudentCourse } from "@/hooks/useStudentDashboard";

type Candidate = Pick<StudentCourse, "id" | "title" | "learningEnrollmentId" | "learningProgressEpoch" |
  "source_course_id" | "status">;
export type PracticeLink = Pick<import("@/lib/practiceWorkbook").WorkbookRelease, "code" | "kind">;
type Links = ReadonlyMap<string, readonly PracticeLink[]>;

// A card is a hint, never an access grant. Read headers in batches. Question
// data is only downloaded by the course reader following a fresh access check.
async function lookup(userId:string, org:string, rows:Candidate[], signal:AbortSignal) {
  const {availableWorkbooks,WORKBOOK_TYPE} = await import("@/lib/practiceWorkbook");
  const links = new Map<string, PracticeLink[]>();
  for (let offset=0; offset<rows.length; offset+=32) {
    if (signal.aborted) return;
    const batch = rows.slice(offset,offset+32);
    const {data,error} = await supabase.from("enrollments")
      .select("id,user_id,course_id,status,expires_at,learning_progress_epoch,courses!inner(id,title,organization_id,source_course_id,is_published,practice:course_documents!course_documents_course_id_fkey(id,course_id,type,name,visible_to_students,file_url,library_document_id,library_category))")
      .eq("user_id",userId).in("id",batch.map(r=>r.learningEnrollmentId!))
      .eq("courses.organization_id",org).eq("courses.is_published",true)
      .eq("courses.practice.type",WORKBOOK_TYPE).eq("courses.practice.visible_to_students",true)
      .abortSignal(signal);
    if (signal.aborted || error || !data) return;
    for (const e of data) {
      const row = batch.find(c=>c.learningEnrollmentId===e.id && c.id===e.course_id);
      const c = e.courses;
      if (!row || e.user_id!==userId || !c || c.id!==row.id || c.organization_id!==org || c.is_published!==true ||
          c.title!==row.title || (row.source_course_id!==undefined && c.source_course_id!==row.source_course_id) ||
          !Array.isArray(c.practice) ||
          (row.learningProgressEpoch!=null && String(e.learning_progress_epoch)!==String(row.learningProgressEpoch)) ||
          (e.status!=="completed" && (e.status!=="active" || (e.expires_at && !(Date.parse(e.expires_at)>Date.now()))))) continue;
      const headers = c.practice.filter(d=>d.type===WORKBOOK_TYPE && d.file_url===null &&
        d.library_document_id===null && d.library_category===null).map(d=>({...d,documentType:d.type}));
      const practices = availableWorkbooks(c.id,headers,c.title,c.source_course_id).filter(r=>!r.archived &&
        !!r.expires && Date.parse(r.expires)>Date.now()).map(({code,kind})=>({code,kind}));
      if (practices.length) links.set(c.id,practices);
    }
  }
  return links;
}

export function useStudentPracticeLinks(userId:string | undefined, org:string | null | undefined,
  courses:Candidate[]): Links | undefined {
  const [result,setResult] = useState<{scope:object; links:Links}>();
  // Photo status is not an access grant. Reuse the active enrollment rules of the ordinary learning page.
  const candidates = userId && org ? courses.filter(c=>c.learningEnrollmentId && c.status!=="locked" &&
    classifiedCourseOrigin(c.title,c.id,c.source_course_id)).map(c=>({
      id:c.id, title:c.title, learningEnrollmentId:c.learningEnrollmentId, learningProgressEpoch:c.learningProgressEpoch,
      source_course_id:c.source_course_id, status:c.status,
    })) : [];
  // Ignore unrelated progress changes, discard late responses after any change
  // of actor, organization, assignment, reset epoch or programme.
  const key = candidates.length ? JSON.stringify([userId,org,candidates]) : "";
  const scope = useMemo(()=>({key}),[key]);
  useEffect(()=>{
    if (!scope.key) return;
    const [actor,organization,rows] = JSON.parse(scope.key) as [string,string,Candidate[]];
    const controller = new AbortController();
    const {signal} = controller;
    void lookup(actor,organization,rows,signal).then(links=>{
      if (!signal.aborted && links) setResult({scope,links});
    }).catch(()=>{ /* The standard course entry always remains available. */ });
    return ()=>controller.abort();
  },[scope]);
  return result?.scope===scope ? result.links : undefined;
}
