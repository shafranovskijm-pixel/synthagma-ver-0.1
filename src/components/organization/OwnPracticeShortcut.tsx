import { useEffect, useState, type ReactNode } from "react";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { supabase } from "@/integrations/supabase/client";
import { broaderProgrammeSearch, matchesClassifiedCourse } from "@/lib/courseClassification";

// This register covers original assignments in one workspace. A similarly
// named listing or a copy in a different organisation cannot stand in for one.
const practiceOwner = "cdd87239-1b04-47c9-8cd6-7ad57af4c54b";

interface Props {
  organizationId: string;
  userId: string;
  isAdminView?: boolean;
  confirmedAdminOrgId?: string | null;
  requestVersion: number;
  area: string;
  onOpen: (courseId: string) => void;
  children: ReactNode;
}

export function OwnPracticeShortcut(props: Props) {
  const { user, userRole, loading } = useAuth();
  const access = useStaffPermissions();
  const { organizationId, userId, area, requestVersion, isAdminView, children } = props;
  const search = broaderProgrammeSearch(area);
  const sameWorkspace = userRole === "organization" && !isAdminView && access.organizationId === organizationId;
  const adminPreview = userRole === "admin" && isAdminView === true && props.confirmedAdminOrgId === organizationId && access.isOrgOwner &&
    access.canSeeAdminTab("organizations") && access.canSeeAdminTab("marketplace");
  if (!search || search.area !== area || organizationId !== practiceOwner || !userId || loading ||
      user?.id !== userId || access.loading || access.error || (!sameWorkspace && !adminPreview) ||
      !access.canSeeOrgTab("services") || !access.canSeeOrgTab("courses") ||
      !access.can("services.read") || !access.can("courses.read") || !access.can("courses.write")) {
    return <>{children}</>;
  }
  // Drop the previous result synchronously, even before effect cleanup.
  return <VerifiedCourse key={JSON.stringify([userId, userRole, organizationId, area, requestVersion])}
    {...props} programme={search.programme} />;
}

async function lookup(area: string, organizationId: string, signal: AbortSignal) {
  const [{ releaseIndex }, { availableWorkbooks, WORKBOOK_TYPE }] = await Promise.all([
    import("@/lib/practiceReleaseIndex"), import("@/lib/practiceWorkbook"),
  ]);
  const assigned = releaseIndex.filter(r => r.kind === "official" && r.code === area);
  if (signal.aborted || new Set(assigned.map(r => r.course)).size !== 1) return;
  const id = assigned[0].course;
  // One scoped metadata query. Content and digest checks stay in the course reader.
  const { data, error } = await supabase.from("courses")
    .select("id,organization_id,title,is_published,source_course_id,source_order_id,practice:course_documents!course_documents_course_id_fkey(id,course_id,name,type,file_url,visible_to_students,library_document_id,library_category,module_id,allow_download)")
    .eq("organization_id", organizationId).eq("id", id).eq("is_published", true)
    .eq("practice.type", WORKBOOK_TYPE).in("practice.id", assigned.map(r => r.document))
    .abortSignal(signal).maybeSingle();
  if (signal.aborted || error || data?.id !== id || data.organization_id !== organizationId ||
      data.is_published !== true || data.source_course_id !== null || data.source_order_id !== null ||
      !matchesClassifiedCourse(data.title, area, id) || !Array.isArray(data.practice)) return;
  const documents = data.practice.filter(d => d.course_id === id && d.type === WORKBOOK_TYPE &&
    d.visible_to_students === true && d.allow_download === false && d.file_url === null &&
    d.library_document_id === null && d.library_category === null && d.module_id === null &&
    assigned.some(r => r.document === d.id && r.label === d.name));
  const current = availableWorkbooks(id, documents.map(d => ({ ...d, documentType: d.type })), data.title)
    .find(r => r.code === area && r.kind === "official" && r.course === id && !r.archived);
  if (!current?.name || !current.expires || !current.graded) return;
  const expires = Date.parse(current.expires);
  if (!(expires > Date.now()) || (current.releasedOn && Date.parse(current.releasedOn + "T00:00:00+03:00") > Date.now())) return;
  return { id, name: current.name, expires };
}

function VerifiedCourse({ area, organizationId, programme, onOpen, children }: Props & { programme: string }) {
  const [course, setCourse] = useState<Awaited<ReturnType<typeof lookup>>>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer = window.setTimeout(() => {
      void lookup(area, organizationId, signal).then(result => {
        if (signal.aborted || !result) return;
        setCourse(result);
        const expire = () => {
          const left = result.expires - Date.now();
          if (left <= 0) setCourse(undefined);
          else timer = window.setTimeout(expire, Math.min(left, 2_147_483_647));
        };
        expire();
      }).catch(() => { /* Optional shortcut. Leave the normal search available. */ });
    }, 300);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [area, organizationId]);

  if (!course || course.expires <= Date.now()) return <>{children}</>;
  return <div className="mx-auto max-w-md" role="status">
    <BookOpen className="mx-auto mb-3 h-8 w-8 text-primary" aria-hidden="true" />
    <p className="font-medium">{area} · {course.name}</p>
    <p className="mt-2 text-sm text-muted-foreground">Тренажёр уже есть в разделе «Мои курсы» вашей организации.</p>
    <Button type="button" className="mt-4 rounded-xl" onClick={() => {
      if (Date.now() < course.expires) onOpen(course.id);
      else setCourse(undefined);
    }}>Открыть свой курс {programme}</Button>
  </div>;
}
