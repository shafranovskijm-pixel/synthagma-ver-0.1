import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { OrgCrmCardSection } from "@/components/organization/sales/OrgCrmCardSection";
import { useNavigate, useSearchParams } from "react-router-dom";
import { courseDetailsPathForGroup, studentGroupReturnPath } from "@/lib/groups/groupContext";
import { studentDocumentJournalReturnPath } from '@/lib/educationJournalWorkspace/studentDocumentRoute';
import { educationDocumentsJournalPath } from "@/lib/organization/documentWorkspaceNavigation";
import { ArrowLeft, FolderOpen, User, FileText, Video, BookOpen, Clock, MessageCircle, LogIn, Send, ClipboardCheck, AlertTriangle, RefreshCw, Handshake } from "lucide-react";
import { SendDocumentToStudentDialog } from "@/components/organization/student-detail/SendDocumentToStudentDialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { invalidateOrganizationDocumentData } from "@/lib/invalidateOrganizationQueries";
import { useOrgDashboard } from "@/contexts/OrgDashboardContext";
import { useAuth } from "@/hooks/useAuth";
import { useStudentDetailCardLogic } from "@/hooks/useStudentDetailCard";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { ProfileTab } from "@/components/organization/student-detail/ProfileTab";
import { IdentificationTab } from "@/components/organization/student-detail/IdentificationTab";
import { CoursesTab } from "@/components/organization/student-detail/CoursesTab";
import { StudentCoursesEnrollDialog, type StudentCourseEnrollmentResult } from "@/components/organization/dialogs/StudentCoursesEnrollDialog";
import { LearningResultsTab } from "@/components/organization/student-detail/LearningResultsTab";
import { DocumentsTab } from "@/components/organization/student-detail/DocumentsTab";
import { ActivityTab } from "@/components/organization/student-detail/ActivityTab";
import { ChatTab } from "@/components/organization/student-detail/ChatTab";
import { FRDOExportDialog } from "@/components/organization/FRDOExportDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { fetchOrganizationStudentEnrollments } from "@/api/students";
import { toast } from "sonner";
import { AdmissionCaseCard } from "@/components/organization/student-detail/AdmissionCaseCard";

const TABS = [
  { key: "profile", label: "Личное дело", icon: User },
  { key: "identification", label: "Идентификация", icon: Video },
  { key: "courses", label: "Курсы", icon: BookOpen },
  { key: "results", label: "Результаты обучения", icon: ClipboardCheck },
  { key: "documents", label: "Документы", icon: FileText },
  { key: "activity", label: "Активность", icon: Clock },
  { key: "testing", label: "Тестирование", icon: ClipboardCheck },
  { key: "chat", label: "Чат", icon: MessageCircle },
  { key: "crm", label: "CRM · Бета", icon: Handshake },
];

interface StudentData {
  id: string;
  user_id: string;
  name: string;
  email: string;
  login?: string | null;
  company_name?: string | null;
  company_id?: string | null;
  generated_password?: string | null;
  last_visit_at?: string | null;
}

interface StudentEnrollment {
  id: string;
  course_id: string;
  course_title: string;
  progress: number;
  status: string;
  started_at: string;
  completed_at?: string | null;
  time_spent: number;
  access_days?: number | null;
  expires_at?: string | null;
}

function formatTimeAgo(date: Date): string {
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins} мин назад`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return `${days} дн назад`;
}

export function StudentDetailsTab() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Обратный путь появляется только у карточек, открытых из папки группы.
  const returnToGroupId = searchParams.get("returnToGroupId");
  const groupReturnPath = studentGroupReturnPath(searchParams);
  const d = useOrgDashboard();
  const { user } = useAuth();
  const { can, loading: permissionsLoading, orgRole, adminRole, isOrgOwner } = useStaffPermissions();
  const canAssignCourse = !permissionsLoading && can("students.write");
  const organizationId = d.organizationId;
  const studentId = d.tabNavigation.selectedStudentId;
  const journalReturnPath = studentDocumentJournalReturnPath(searchParams, organizationId);
  const backLabel = journalReturnPath ? "Вернуться в журнал" : "Назад к ученикам";
  const returnToStudents = () => {
    if (journalReturnPath) navigate(journalReturnPath);
    else if (groupReturnPath) navigate(groupReturnPath);
    else navigate("/organization?tab=students&studentsView=active");
  };

  const [student, setStudent] = useState<StudentData | null>(null);
  const [enrollments, setEnrollments] = useState<StudentEnrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [enrollmentsError, setEnrollmentsError] = useState<string | null>(null);
  const [enrollmentsLoading, setEnrollmentsLoading] = useState(false);
  const [sendDocOpen, setSendDocOpen] = useState(false);
  const [addCourseOpen, setAddCourseOpen] = useState(false);
  const [isAddingCourse, setIsAddingCourse] = useState(false);
  const [courseEnrollmentResults, setCourseEnrollmentResults] = useState<StudentCourseEnrollmentResult[]>([]);
  const enrollmentPendingRef = useRef(false);
  const studentViewActiveRef = useRef(true);
  const studentContextGenerationRef = useRef(0);
  const studentContextRef = useRef({ organizationId, studentId, canAssignCourse });
  studentContextRef.current = { organizationId, studentId, canAssignCourse };
  const loadSequenceRef = useRef(0);

  const { plan: orgPlan } = useSubscriptionLimits(organizationId);

  const loadStudent = useCallback(async (showSpinner = true) => {
    if (!studentId || !organizationId) return;
    const requestSequence = ++loadSequenceRef.current;
    const isCurrentRequest = () => loadSequenceRef.current === requestSequence;

    if (showSpinner) {
      // Route ids are per-window state. Clear the previous student's data
      // before starting the next lookup so it cannot remain actionable under
      // a different URL while the request is in flight.
      setStudent(null);
      setEnrollments([]);
      setLoading(true);
    }
    setProfileLoadError(null);
    setEnrollmentsError(null);
    setEnrollmentsLoading(true);

    try {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("user_id, full_name, email, login, generated_password, last_visit_at, archived_at, organization_id, company_id, companies(name)")
        .eq("user_id", studentId)
        .eq("organization_id", organizationId)
        .maybeSingle();

      if (!isCurrentRequest()) return;
      if (profileError) throw profileError;
      if (!profile) {
        setStudent(null);
        setEnrollments([]);
        setEnrollmentsLoading(false);
        return;
      }

      // Only decrypt after the organization-scoped profile lookup succeeds.
      // This is required even for platform-admin impersonation, whose broad
      // RLS role can otherwise resolve an arbitrary cross-organization id.
      let decryptedPw: string | null = null;
      try {
        const { data: pw, error: pwErr } = await supabase.rpc("get_decrypted_student_password", {
          p_user_id: profile.user_id,
        });
        if (!isCurrentRequest()) return;
        if (pwErr) {
          console.warn("[StudentDetailsTab] decrypt RPC error:", pwErr);
        }
        const raw = (pw as string) || "";
        decryptedPw = raw && !raw.startsWith("ENC:") ? raw : null;
      } catch (e) {
        if (!isCurrentRequest()) return;
        console.warn("[StudentDetailsTab] decrypt RPC threw:", e);
        decryptedPw = null;
      }

      if (!isCurrentRequest()) return;
      setStudent({
        id: profile.user_id,
        user_id: profile.user_id,
        name: profile.full_name || "Без имени",
        email: profile.email || "",
        login: profile.login,
        company_name: (profile as any).companies?.name || null,
        company_id: profile.company_id,
        generated_password: decryptedPw,
        last_visit_at: profile.last_visit_at,
      });

      try {
        const confirmedEnrollments = await fetchOrganizationStudentEnrollments({
          organizationId,
          userId: profile.user_id,
          login: profile.login,
          email: profile.email,
          fullName: profile.full_name,
          archiveMode: profile.archived_at ? "archive" : "active",
        });

        if (!isCurrentRequest()) return;
        setEnrollments(confirmedEnrollments);
        return confirmedEnrollments;
      } catch (error) {
        if (!isCurrentRequest()) return;
        console.error("[StudentDetailsTab] enrollment load failed:", error);
        setEnrollmentsError(
          "Не удалось подтвердить список курсов ученика. Мы не показываем 0, чтобы не скрыть реальные зачисления.",
        );
      } finally {
        if (isCurrentRequest()) setEnrollmentsLoading(false);
      }
    } catch (error) {
      if (!isCurrentRequest()) return;
      console.error("[StudentDetailsTab] profile load failed:", error);
      setProfileLoadError(
        "Не удалось подтвердить профиль ученика. Проверьте соединение и повторите загрузку.",
      );
      setEnrollmentsLoading(false);
    } finally {
      if (showSpinner && isCurrentRequest()) setLoading(false);
    }
  }, [studentId, organizationId]);

  useEffect(() => {
    studentContextGenerationRef.current += 1;
    studentViewActiveRef.current = true;
    setAddCourseOpen(false);
    setCourseEnrollmentResults([]);
    void loadStudent(true);
    return () => {
      studentContextGenerationRef.current += 1;
      studentViewActiveRef.current = false;
      loadSequenceRef.current += 1;
    };
  }, [loadStudent]);

  // Use the full directory for display. Confirmed courses leave the selectable list.
  const sourceIdByCourseId = useMemo(
    () => new Map((d.courses ?? []).map(course => [course.id, course.source_course_id] as const)),
    [d.courses],
  );
  const availableCourses = (d.courses ?? []).filter(course =>
    course.is_published && !enrollments.some(enrollment => enrollment.course_id === course.id),
  );
  const handleAddCourses = async (courseIds: string[]) => {
    if (enrollmentPendingRef.current || d.enrollmentActions?.isEnrolling || !canAssignCourse
      || !student || student.user_id !== studentId || !organizationId) return;
    const selectedCourses = [...new Set(courseIds)].map(id => availableCourses.find(course => course.id === id)).filter(course => !!course);
    if (selectedCourses.length === 0) return;
    const context = { organizationId, studentId: student.user_id };
    const contextGeneration = studentContextGenerationRef.current;
    const isCurrentStudent = () => studentViewActiveRef.current
      && studentContextGenerationRef.current === contextGeneration
      && studentContextRef.current.organizationId === context.organizationId
      && studentContextRef.current.studentId === context.studentId;
    const canContinue = () => isCurrentStudent() && studentContextRef.current.canAssignCourse;
    enrollmentPendingRef.current = true;
    setIsAddingCourse(true);
    const results: StudentCourseEnrollmentResult[] = [];
    setCourseEnrollmentResults([]);
    try {
      for (const selectedCourse of selectedCourses) {
        if (!canContinue()) return;
        let result: StudentCourseEnrollmentResult = {
          courseId: selectedCourse.id, title: selectedCourse.title, confirmed: false,
          message: "Зачисление не подтверждено. Повтор проверит его перед добавлением.",
        };
        try {
          // Recheck each course immediately before its existing verified
          // enrollment flow. Never trust the directory's organization alone.
          const { data: course, error } = await supabase.from("courses")
            .select("id").eq("id", selectedCourse.id).eq("organization_id", context.organizationId)
            .eq("is_published", true).maybeSingle();
          if (!canContinue()) return;
          if (error) {
            result.message = "Не удалось проверить доступность курса. Зачисление не запускалось.";
            toast.error("Не удалось проверить курс. Зачисление не выполнено, повторите попытку.");
          } else if (course?.id !== selectedCourse.id) {
            result.message = "Курс недоступен для зачисления в этой организации.";
            toast.error("Курс недоступен для зачисления в этой организации. Обновите список курсов.");
          } else {
            const saved = await d.enrollmentActions.bulkEnroll(selectedCourse.id, [context.studentId], d.courses, { canContinue });
            if (!isCurrentStudent()) return;
            if (saved) result = { ...result, confirmed: true, message: "Добавлен" };
          }
        } catch (error) {
          if (!isCurrentStudent()) return;
          console.error("[StudentDetailsTab] course enrollment failed:", error);
        }
        results.push(result);
        setCourseEnrollmentResults([...results]);
      }
      if (!isCurrentStudent()) return;
      // Reconcile every requested course once after the batch. A network
      // error can follow a committed write; do not claim that it was undone.
      const confirmedEnrollments = await loadStudent(false);
      if (!isCurrentStudent()) return;
      const reconciled = results.map(result => !result.confirmed && confirmedEnrollments?.some(enrollment => enrollment.course_id === result.courseId)
        ? { ...result, confirmed: true, message: "Зачисление уже есть — подтверждено в списке курсов" }
        : result);
      setCourseEnrollmentResults(reconciled);
      if (reconciled.every(result => result.confirmed)) setAddCourseOpen(false);
    } finally {
      enrollmentPendingRef.current = false;
      setIsAddingCourse(false);
    }
  };

  const qc = useQueryClient();
  const h = useStudentDetailCardLogic({
    isOpen: !!student && student.user_id === studentId,
    student,
    organizationId,
    enrollments,
    onStudentUpdated: () => {
      loadStudent(false);
      // Row-level changes (name, credentials, verification, block) surface
      // in the paginated student list — refresh those rows.
      d.refreshStudentRows();
    },
    onStudentDocumentsUpdated: () => {
      invalidateOrganizationDocumentData(qc, organizationId);
    },
  });
  const activeTabNeedsStudentData = ["profile", "identification"].includes(h.activeTab);
  const visibleTabs = TABS.filter(tab => tab.key !== "crm" || (!permissionsLoading && can("sales.read") && can("students.read")));

  const isOnline = student?.last_visit_at && (Date.now() - new Date(student.last_visit_at).getTime()) < 5 * 60 * 1000;

  if (loading) {
    return <div className="flex items-center justify-center py-12"><SigmaSpinner size="lg" /></div>;
  }

  if (profileLoadError) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" className="gap-1.5 rounded-xl" onClick={returnToStudents}>
          <ArrowLeft className="w-4 h-4" /> {backLabel}
        </Button>
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center">
          <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-destructive" />
          <p className="font-semibold text-foreground">Не удалось загрузить профиль ученика</p>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-muted-foreground">{profileLoadError}</p>
          <Button variant="outline" className="mt-4 gap-2 rounded-xl" onClick={() => void loadStudent(true)}>
            <RefreshCw className="h-4 w-4" /> Повторить
          </Button>
        </div>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" className="gap-1.5 rounded-xl" onClick={returnToStudents}>
          <ArrowLeft className="w-4 h-4" /> {backLabel}
        </Button>
      {returnToGroupId && (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 rounded-xl h-8 text-xs"
          data-testid="return-to-group"
          onClick={() => { if (groupReturnPath) navigate(groupReturnPath); }}
        >
          <FolderOpen className="w-3.5 h-3.5" /> Вернуться в группу
        </Button>
      )}
        <div className="text-center py-12 text-muted-foreground">Ученик не найден</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header with back button and login-as */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="ghost" size="sm" className="gap-1.5 rounded-xl" onClick={returnToStudents}>
            <ArrowLeft className="w-4 h-4" /> {backLabel}
          </Button>
      {returnToGroupId && (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 rounded-xl h-8 text-xs"
          data-testid="return-to-group"
          onClick={() => { if (groupReturnPath) navigate(groupReturnPath); }}
        >
          <FolderOpen className="w-3.5 h-3.5" /> Вернуться в группу
        </Button>
      )}
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2 [&>button]:h-auto [&>button]:min-h-8 [&>button]:max-w-full [&>button]:whitespace-normal">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 rounded-xl hover:text-primary hover:bg-primary/10 hover:border-primary/30"
            onClick={() => setSendDocOpen(true)}
          >
            <Send className="w-4 h-4" />
            Отправить на подпись
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 rounded-xl hover:text-primary hover:bg-primary/10 hover:border-primary/30"
            onClick={() => {
              localStorage.setItem('adminViewAsStudent', JSON.stringify({
                userId: student.user_id,
                name: student.name,
                orgReturn: '/organization',
              }));
              navigate('/student');
            }}
          >
            <LogIn className="w-4 h-4" />
            Войти как ученик
          </Button>
        </div>
      </div>

      {organizationId && (
        <SendDocumentToStudentDialog
          open={sendDocOpen}
          onOpenChange={setSendDocOpen}
          organizationId={organizationId}
          student={{ user_id: student.user_id, name: student.name, email: student.email }}
        />
      )}

      {addCourseOpen && organizationId && canAssignCourse && (
        <StudentCoursesEnrollDialog
          organizationId={organizationId}
          key={`${organizationId}:${student.user_id}`}
          open={addCourseOpen}
          onOpenChange={open => { if (!enrollmentPendingRef.current) setAddCourseOpen(open); }}
          courses={availableCourses}
          sourceIdByCourseId={sourceIdByCourseId}
          getCategoryById={d.getCategoryById}
          isEnrolling={isAddingCourse || !!d.enrollmentActions?.isEnrolling}
          results={courseEnrollmentResults}
          onEnroll={courseIds => { void handleAddCourses(courseIds); }}
        />
      )}

      {/* Student info header */}
      <div className="flex items-center gap-3 p-4 bg-card rounded-xl border border-border">
        <div className="w-12 h-12 shrink-0 rounded-xl bg-primary/10 flex items-center justify-center relative">
          <User className="w-6 h-6 text-primary" />
          <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-background ${isOnline ? 'bg-green-500' : 'bg-muted-foreground/40'}`} />
        </div>
        <div className="min-w-0">
          <div className="text-lg font-semibold flex flex-wrap items-center gap-2">
            {student.name}
            <span className={`text-xs font-normal px-2 py-0.5 rounded-full ${isOnline ? 'bg-green-500/10 text-green-600' : 'bg-muted text-muted-foreground'}`}>
              {isOnline ? 'онлайн' : student.last_visit_at ? `был(а) ${formatTimeAgo(new Date(student.last_visit_at))}` : 'не заходил(а)'}
            </span>
          </div>
          <div className="break-all text-sm text-muted-foreground">{student.email}</div>
        </div>
      </div>

      {/* Content: sidebar menu + tab content */}
      <div className="flex min-w-0 flex-col gap-6 md:flex-row">
        {/* Vertical sidebar menu */}
        <nav className="hidden md:flex flex-col w-56 shrink-0 space-y-1">
          {visibleTabs.map(tab => {
            const Icon = tab.icon;
            const isActive = h.activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => h.setActiveTab(tab.key)}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 text-left
                  ${isActive ? 'bg-primary/15 text-primary border-r-2 border-primary' : 'text-muted-foreground hover:text-primary hover:bg-primary/10'}`}
              >
                <Icon className="w-4.5 h-4.5 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Mobile horizontal tabs */}
        <div className="md:hidden flex min-w-0 max-w-full shrink-0 overflow-x-auto gap-1 px-1 pb-4 scrollbar-hide">
          {visibleTabs.map(tab => {
            const Icon = tab.icon;
            const isActive = h.activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => h.setActiveTab(tab.key)}
                className={`flex shrink-0 items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary
                  ${isActive ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-primary hover:bg-primary/10'}`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab content */}
        <div className="w-full flex-1 min-w-0 md:w-auto">
          <AdmissionCaseCard
            key={`${organizationId}:${student.user_id}`}
            organizationId={organizationId}
            studentUserId={student.user_id}
            enabled={!permissionsLoading && student.user_id === studentId && can("students.read") && can("documents.read")}
            observedAccessKey={JSON.stringify([permissionsLoading,orgRole,adminRole,isOrgOwner,can("students.read"),can("students.write"),can("documents.read"),can("documents.write")])}
            visible={h.activeTab === "profile" || h.activeTab === "documents"}
            courseLabels={Object.fromEntries(enrollments.map(enrollment => [enrollment.course_id,enrollment.course_title]))}
            onOpenCourses={() => h.setActiveTab("courses")}
          />
          {activeTabNeedsStudentData && h.isLoading ? (
            <div className="flex items-center justify-center py-12"><SigmaSpinner size="lg" /></div>
          ) : activeTabNeedsStudentData && h.dataLoadError ? (
            <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center">
              <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-destructive" />
              <p className="font-semibold text-foreground">Не удалось загрузить личное дело</p>
              <p className="mx-auto mt-2 max-w-2xl text-sm text-muted-foreground">{h.dataLoadError}</p>
              <Button variant="outline" className="mt-4 gap-2 rounded-xl" onClick={() => void h.retryLoadStudentData()}>
                <RefreshCw className="h-4 w-4" /> Повторить
              </Button>
            </div>
          ) : (
            <>
              {h.activeTab === "profile" && (
                <ProfileTab
                  student={student}
                  enrollmentsCount={enrollmentsError || enrollmentsLoading ? null : enrollments.length}
                  h={h}
                  orgPlan={orgPlan}
                />
              )}
              {h.activeTab === "identification" && <IdentificationTab h={h} />}
              {h.activeTab === "courses" && (
                enrollmentsLoading ? (
                  <div className="flex items-center justify-center py-12"><SigmaSpinner size="lg" /></div>
                ) : enrollmentsError ? (
                  <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center">
                    <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-destructive" />
                    <p className="font-semibold text-foreground">Не удалось подтвердить список курсов</p>
                    <p className="mx-auto mt-2 max-w-2xl text-sm text-muted-foreground">{enrollmentsError}</p>
                    <Button variant="outline" className="mt-4 gap-2 rounded-xl" onClick={() => void loadStudent(false)}>
                      <RefreshCw className="h-4 w-4" /> Повторить
                    </Button>
                  </div>
                ) : (
                  <CoursesTab
                    sourceIdByCourseId={sourceIdByCourseId}
                    enrollments={enrollments} h={h} organizationId={organizationId} studentUserId={student.user_id}
                    onAddCourse={canAssignCourse ? () => { setCourseEnrollmentResults([]); setAddCourseOpen(true); } : undefined}
                    isAddingCourse={isAddingCourse || !!d.enrollmentActions?.isEnrolling}
                  />
                )
              )}
              {h.activeTab === "documents" && (
                <DocumentsTab
                  h={h}
                  orgPlan={orgPlan}
                  organizationId={organizationId}
                  studentUserId={student.user_id === studentId ? studentId : null}
                  actorUserId={user?.id ?? null}
                  journalEnrollments={enrollments}
                  journalEnrollmentsLoading={enrollmentsLoading}
                  journalEnrollmentsError={enrollmentsError}
                  laborSafetyXml={{
                    organizationId,
                    student: {
                      userId: student.user_id,
                      fullName: student.name,
                      companyId: student.company_id,
                    },
                    enrollments,
                    enrollmentsLoading,
                    enrollmentsError,
                    onOpenProfile: () => h.setActiveTab("profile"),
                    onOpenCourse: (courseId) => navigate(courseDetailsPathForGroup(courseId)),
                    onOpenEducationDocument: ({ enrollmentId, recordId }) => navigate(
                      educationDocumentsJournalPath({ enrollmentId, recordId }),
                    ),
                    onCompanyChanged: async () => { await loadStudent(false); },
                  }}
                />
              )}
              {h.activeTab === "crm" && <OrgCrmCardSection organizationId={organizationId} entityType="student" entityId={student.user_id} entityName={student.name} />}
              {h.activeTab === "activity" && <ActivityTab userId={student.user_id} organizationId={organizationId} studentName={student.name} />}
              {h.activeTab === "results" && <LearningResultsTab key={`${organizationId}:${student.user_id}`} userId={student.user_id} organizationId={organizationId} />}
              {h.activeTab === "testing" && <ActivityTab userId={student.user_id} organizationId={organizationId} studentName={student.name} defaultSubTab="tests" onlySubTab />}
              {h.activeTab === "chat" && user && <ChatTab studentUserId={student.user_id} organizationId={organizationId} currentUserId={user.id} studentName={student.name} />}
            </>
          )}
        </div>
      </div>

      {/* Preview Dialog */}
      {h.previewDoc && (
        <Dialog open={!!h.previewDoc} onOpenChange={() => h.setPreviewDoc(null)}>
          <DialogContent className="max-w-4xl max-h-[90vh] rounded-2xl">
            <DialogHeader><DialogTitle>{h.previewDoc.name}</DialogTitle></DialogHeader>
            <div className="flex-1 overflow-auto">
              {h.previewDoc.type === 'image' && <img src={h.previewDoc.url} alt={h.previewDoc.name} className="max-w-full rounded-xl" />}
              {h.previewDoc.type === 'pdf' && <iframe src={h.previewDoc.url} className="w-full h-[70vh] rounded-xl" />}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* View Consent Dialog */}
      {h.viewConsentDialog && (
        <Dialog open={!!h.viewConsentDialog} onOpenChange={() => h.setViewConsentDialog(null)}>
          <DialogContent className="max-w-3xl max-h-[90vh] rounded-2xl">
            <DialogHeader><DialogTitle>Согласие на обработку ПД</DialogTitle></DialogHeader>
            <ScrollArea className="h-[70vh]">
              <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: h.viewConsentDialog.content_html }} />
            </ScrollArea>
          </DialogContent>
        </Dialog>
      )}

      {/* FRDO Export Dialog */}
      {h.isFRDODialogOpen && h.selectedEnrollmentForFRDO && (
        <FRDOExportDialog
          isOpen={h.isFRDODialogOpen}
          onOpenChange={h.setIsFRDODialogOpen}
          student={{ id: student.id, user_id: student.user_id, name: student.name, email: student.email }}
          enrollment={h.selectedEnrollmentForFRDO}
          organizationId={organizationId}
        />
      )}
    </div>
  );
}
