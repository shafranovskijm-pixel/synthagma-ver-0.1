import { useStudentPracticeLinks } from "@/components/student/useStudentPracticeLinks";
import { classifiedCourseTitle } from "@/lib/courseClassification";
import { AccountLoadError } from '@/components/auth/AccountLoadError';
import { RetainedResultsButton } from "@/components/student/RetainedResultsButton";
import { useState, useEffect } from "react";
import { Capacitor } from '@capacitor/core';
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useDrivingSchoolParticipantEntry } from "@/hooks/useDrivingSchoolParticipantEntry";
import {
  BookOpen, MessageCircle, Menu, Eye, X, User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SigmaLogo } from "@/components/ui/SigmaLogo";
import { PullToRefreshIndicator } from "@/components/ui/PullToRefreshIndicator";
import { OnboardingDialog } from "@/components/onboarding/OnboardingDialog";
import { studentOnboardingSteps } from "@/constants/onboardingSteps";
import { VideoIdentification } from "@/components/student/VideoIdentification";
import { StudentConsentForm } from "@/components/student/StudentConsentForm";
import { StudentDocumentsUpload } from "@/components/student/StudentDocumentsUpload";
import { AchievementsPanel } from "@/components/student/AchievementsPanel";
import { useStudentDashboard } from "@/hooks/useStudentDashboard";
import { toast } from "sonner";
import { StudentChatsTab } from "@/components/student/StudentChatsTab";
import { StudentSidebar, type StudentTab } from "@/components/student/StudentSidebar";
import { StudentHeader } from "@/components/student/StudentHeader";
import { StudentToday } from "@/components/student/StudentToday";
import { useWorkspaceMode } from "@/components/workspace/WorkspaceMode";
import "@/components/workspace/navigation.css";
import { StudentFooter } from "@/components/student/StudentFooter";
import { OrgBanner } from "@/components/student/OrgBanner";
import { CourseCatalog } from "@/components/student/CourseCatalog";
import { cn } from "@/lib/utils";
import { StudentProfileContent } from "@/components/student/StudentProfileContent";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { supabase } from "@/integrations/supabase/client";
import { getStoredThemeId, storeThemeId } from "@/constants/admin-themes";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CreditCard, ClipboardCheck } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { fetchCourseLibraryShell } from "@/api/courseLibrary";
import { CourseReviewDashboardGate } from "@/components/course-reviewer/CourseReviewDashboardGate";
import { StudentRtnCourses } from "@/components/student/rtn/StudentRtnCourses";

// T-Bank SDK loader
let tbankSdkPromise: Promise<void> | null = null;
function loadTBankSdk(): Promise<void> {
  if (tbankSdkPromise) return tbankSdkPromise;
  tbankSdkPromise = new Promise((resolve, reject) => {
    if ((window as any).pay) { resolve(); return; }
    const script = document.createElement("script");
    script.src = "https://pay.tbank.ru/sdk/3.0/payment.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load T-Bank SDK"));
    document.head.appendChild(script);
  });
  return tbankSdkPromise;
}

function CatalogContent({
  catalogCourses, categories, handleCourseClick, practiceLinks, onPractice,
  enrolledCourses, isVideoIdentified, totalProgress, totalTimeSpent, totalCompletedLessons, formatTime,
  user, contentTab, isAdminView,
}: any) {
  const [confirmCourse, setConfirmCourse] = useState<any>(null);
  const [enrollCourse, setEnrollCourse] = useState<any>(null);
  const [sendingCourseId, setSendingCourseId] = useState<string | null>(null);
  const [enrollingCourseId, setEnrollingCourseId] = useState<string | null>(null);
  const [paymentMode, setPaymentMode] = useState<"redirect" | "widget">("redirect");

  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from("profiles")
      .select("organization_id")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!data?.organization_id) return;
        supabase
          .from("organization_payment_settings")
          .select("payment_mode" as any)
          .eq("organization_id", data.organization_id)
          .maybeSingle()
          .then(({ data: paymentData }) => {
            if (paymentData) setPaymentMode((paymentData as any).payment_mode || "redirect");
          });
      });
  }, [user?.id]);

  const handleBuy = (courseId: string) => {
    const course = catalogCourses.find((c: any) => c.id === courseId);
    if (course) setConfirmCourse(course);
  };

  const handleEnroll = (courseId: string) => {
    const course = catalogCourses.find((c: any) => c.id === courseId);
    if (course) setEnrollCourse(course);
  };

  const handlePayment = async (course: any) => {
    setSendingCourseId(course.id);
    try {
      const { data, error } = await supabase.functions.invoke("tbank-init", {
        body: { course_id: course.id, user_id: user?.id, email: user?.email },
      });
      if (error || !data?.url) throw new Error(data?.error || "Ошибка инициализации оплаты");

      if (paymentMode === "widget" && data.paymentId) {
        try {
          await loadTBankSdk();
          const pay = (window as any).pay;
          if (pay) {
            pay({
              paymentId: data.paymentId,
              onSuccess: () => { toast.success("Оплата прошла успешно!"); setSendingCourseId(null); setConfirmCourse(null); },
              onClose: () => setSendingCourseId(null),
              onFail: () => { toast.error("Оплата не прошла"); setSendingCourseId(null); },
            });
            return;
          }
        } catch { console.warn("T-Bank SDK unavailable, falling back to redirect"); }
      }
      window.location.href = data.url;
    } catch (err: any) {
      console.error("Payment error:", err);
      toast.error(err.message || "Ошибка при создании платежа");
      setSendingCourseId(null);
    }
  };

  const handleEnrollRequest = async (course: any) => {
    if (!user?.id) return;
    setEnrollingCourseId(course.id);
    try {
      const { data: existingRequest } = await supabase
        .from("enrollment_requests")
        .select("id")
        .eq("user_id", user.id)
        .eq("course_id", course.id)
        .eq("status", "pending")
        .maybeSingle();

      if (existingRequest) {
        toast.info("Вы уже отправляли заявку на этот курс");
        setEnrollCourse(null);
        return;
      }

      const { error: requestError } = await supabase.from("enrollment_requests").insert({
        user_id: user.id,
        course_id: course.id,
        status: "pending"
      } as any);
      if (requestError) throw requestError;

      await supabase.functions.invoke("notify-enrollment-request", {
        body: { course_id: course.id },
      });

      toast.success("Заявка отправлена!");
      setEnrollCourse(null);
    } catch (err: any) {
      console.error("Enrollment request error:", err);
      toast.error(err.message || "Ошибка при отправке заявки");
    } finally {
      setEnrollingCourseId(null);
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      {contentTab === "courses" && (
        <CourseCatalog
          courses={catalogCourses}
          categories={categories}
          onCourseClick={(id: string, enrolled: boolean) => handleCourseClick(id, enrolled)}
          practiceLinks={practiceLinks}
          onPractice={onPractice}
          enrolledCourses={enrolledCourses}
          isVideoIdentified={isVideoIdentified}
          totalProgress={totalProgress}
          totalTimeSpent={totalTimeSpent}
          totalCompletedLessons={totalCompletedLessons}
          formatTime={formatTime}
          onBuy={handleBuy}
          onEnroll={handleEnroll}
          isAdminView={isAdminView}
        />
      )}
      <AlertDialog open={!!confirmCourse} onOpenChange={(open) => !open && setConfirmCourse(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Оплата курса</AlertDialogTitle>
            <AlertDialogDescription>
              Вы будете перенаправлены на страницу оплаты курса
              «{confirmCourse && classifiedCourseTitle(confirmCourse.title, confirmCourse.id, confirmCourse.source_course_id)}» ({confirmCourse ? Number(confirmCourse.price).toLocaleString("ru-RU") : 0} ₽).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmCourse && handlePayment(confirmCourse)}
              disabled={sendingCourseId === confirmCourse?.id}
            >
              <CreditCard className="w-4 h-4 mr-2" />
              Перейти к оплате
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!enrollCourse} onOpenChange={(open) => !open && setEnrollCourse(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Заявка на запись</AlertDialogTitle>
            <AlertDialogDescription>
              Ваша заявка на курс «{enrollCourse && classifiedCourseTitle(enrollCourse.title, enrollCourse.id, enrollCourse.source_course_id)}» будет отправлена в учебный центр.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => enrollCourse && handleEnrollRequest(enrollCourse)}
              disabled={enrollingCourseId === enrollCourse?.id}
            >
              <ClipboardCheck className="w-4 h-4 mr-2" />
              Отправить заявку
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function StudentDashboard() {
  return <CourseReviewDashboardGate><LearnerDashboard /></CourseReviewDashboardGate>;
}

async function endDemoSession() {
  try {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw error;
    return true;
  } catch {
    toast.error("Не удалось выйти из демо-кабинета. Проверьте соединение и повторите.");
    return false;
  }
}

function LearnerDashboard() {
  const isNativeLearner = Capacitor.isNativePlatform();
  const { userRole } = useAuth();
  const isMobile = useIsMobile();

  const isAdminViewFromStorage = (() => {
    try { return !!localStorage.getItem('adminViewAsStudent'); } catch { return false; }
  })();
  const isDemoStudent = (() => {
    try { return !!localStorage.getItem('demoStudentReturn'); } catch { return false; }
  })();
  const isPreviewFromStorage = false;

  const {
    user, navigate, theme, setTheme,
    activeTab, setActiveTab: setActiveTabRaw, messages, inputValue, setInputValue, isAiLoading, handleSendMessage,
    courses, catalogCourses, categories, profile, branding, dashboardSettings, loading, loadError, offlineCopy,
    totalTimeSpent, totalCompletedLessons, totalProgress, firstName, formatTime,
    isPreviewMode, showVideoIdentification, setShowVideoIdentification,
    showConsentForm, setShowConsentForm, showDocumentsUpload, setShowDocumentsUpload,
    showAchievements, setShowAchievements, mobileMenuOpen, setMobileMenuOpen,
    documentsProgress, isVideoIdentified, setIsVideoIdentified, showOnboarding, handleOnboardingClose,
    handleLogout, handleRefresh, pullToRefreshRef, pullDistance, isRefreshing, canRefresh, orgPlan,
    isAdminView, adminViewStudentName } = useStudentDashboard();

  // When viewing a student from admin/org, prefer the target student's id everywhere
  // so that documents, consents and uploads are read for that user (not the staff member).
  const targetStudentUserId = (() => {
    try {
      const raw = localStorage.getItem('adminViewAsStudent');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.userId || null;
    } catch { return null; }
  })();
  const effectiveStudentId = (isAdminView && targetStudentUserId) ? targetStudentUserId : user?.id;
  const mode = useWorkspaceMode("student", user?.id, profile?.organization_id);
  const self = userRole === "student" && !!user?.id && effectiveStudentId === user.id &&
    !isAdminView && !isAdminViewFromStorage && !isDemoStudent && !isPreviewMode && !isPreviewFromStorage;
  const effectiveStudentName = profile?.full_name || (isAdminView ? adminViewStudentName : null) || "Ученик";
  const showDrivingSchool = useDrivingSchoolParticipantEntry(
    profile?.organization_id ?? null, user?.id ?? null,
    !loading && !loadError && !offlineCopy && !isAdminView && !isPreviewMode && !isDemoStudent
      && !isAdminViewFromStorage && !isPreviewFromStorage && effectiveStudentId === user?.id,
  );

  const setActiveTab = (tab: StudentTab) => setActiveTabRaw(tab as any);
  const currentTab: StudentTab = (activeTab === "store" || activeTab === "library" ? "catalog" : activeTab) as StudentTab;

  const practiceLinks = useStudentPracticeLinks(
    currentTab === "catalog" && userRole === "student" && !loading && !loadError && !offlineCopy &&
    !isAdminView && !isPreviewMode && !isAdminViewFromStorage && !isDemoStudent && effectiveStudentId === user?.id
      ? user?.id : undefined,
    profile?.organization_id, courses,
  );

  // Apply org's default visual theme if student hasn't picked their own.
  // Personal choice in localStorage always wins.
  useEffect(() => {
    const orgTheme = dashboardSettings.studentTheme;
    if (!orgTheme) return;
    const personal = getStoredThemeId();
    if (personal) return;
    storeThemeId(orgTheme);
    window.dispatchEvent(new CustomEvent("visual-theme-change", { detail: orgTheme }));
  }, [dashboardSettings.studentTheme]);

  // When student clears their personal theme, fall back to org theme on next load
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail === null && dashboardSettings.studentTheme) {
        storeThemeId(dashboardSettings.studentTheme);
        window.dispatchEvent(new CustomEvent("visual-theme-change", { detail: dashboardSettings.studentTheme }));
      }
    };
    window.addEventListener("visual-theme-change", handler);
    return () => window.removeEventListener("visual-theme-change", handler);
  }, [dashboardSettings.studentTheme]);

  const docsPending = documentsProgress.total - documentsProgress.completed;
  const [inboxPending, setInboxPending] = useState(0);
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const load = async () => {
      const { count } = await supabase
        .from("document_signatures")
        .select("id", { count: "exact", head: true })
        .eq("recipient_user_id", user.id)
        .in("status", ["sent", "viewed", "in_review"])
        .eq("hidden_for_recipient", false)
        .is("deleted_at", null);
      if (!cancelled) setInboxPending(count || 0);
    };
    load();
    const channel = supabase
      .channel(`dash-inbox-${user.id}-${Date.now()}-${Math.random().toString(36).slice(2,8)}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "document_signatures",
        filter: `recipient_user_id=eq.${user.id}`,
      }, () => load())
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(channel); };
  }, [user?.id]);
  const pendingDocsCount = docsPending + inboxPending;
  const pendingReasons: string[] = [];
  if (docsPending > 0) {
    pendingReasons.push(
      docsPending === 1
        ? "загрузить 1 документ"
        : `загрузить ${docsPending} документ${docsPending < 5 ? "а" : "ов"}`
    );
  }
  if (inboxPending > 0) {
    pendingReasons.push(
      inboxPending === 1
        ? "подписать 1 документ от организации"
        : `подписать ${inboxPending} документ${inboxPending < 5 ? "а" : "ов"} от организации`
    );
  }

  if (userRole && userRole !== 'student' && !isAdminView && !isAdminViewFromStorage && !isPreviewMode && !isPreviewFromStorage) {
    if (userRole === 'organization') return <Navigate to="/organization" replace />;
    if (userRole === 'company') return <Navigate to="/company" replace />;
    if (userRole === 'admin') return <Navigate to="/admin" replace />;
    if (userRole === 'sales_manager') return <Navigate to="/sales" replace />;
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center"><SigmaSpinner size="lg" /></div>;
  if (loadError && !offlineCopy) return <AccountLoadError title="Не удалось загрузить курсы" onRetry={handleRefresh} />;

  const handleCourseClick = async (courseId: string, isEnrolled: boolean) => {
    if (isEnrolled) {
      // An enrolled reviewer may receive an unpublished, library-only course.
      // Resolve that narrow route through the column-limited RPC before any
      // normal course access or video-identification checks. A rejection is
      // expected for ordinary courses whose library feature is disabled.
      try {
        const shell = await fetchCourseLibraryShell(courseId);
        if (shell.libraryOnly) {
          navigate(`/course/${courseId}/learn?view=library`);
          return;
        }
      } catch {
        // Continue through the established published-course flow.
      }

      // Course access is rechecked against the actual enrollment by the learning page.
      // Pending identity evidence never becomes a new learning grant.
      navigate(`/course/${courseId}/learn`);
    } else {
      navigate(`/course/${courseId}/landing`);
    }
  };

  // Bottom navigation items for mobile
  const bottomNavItems: { id: StudentTab; icon: typeof BookOpen; label: string }[] = [
    { id: "catalog", icon: BookOpen, label: "Курсы" },
    ...(!isNativeLearner ? [{ id: "chat" as StudentTab, icon: MessageCircle, label: "Чат" }] : []),
    { id: "profile" as StudentTab, icon: User, label: "Профиль" },
  ];

  return (
    <div data-workspace-dock="student" className="min-h-screen bg-background flex overflow-x-hidden">

      {/* Admin/preview bar */}
      {isAdminView && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-primary text-primary-foreground py-2 px-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4" />
            <span className="text-sm font-medium">Режим просмотра: {adminViewStudentName}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => {
            const raw = localStorage.getItem('adminViewAsStudent');
            let returnPath = '/admin';
            try { const d = JSON.parse(raw || '{}'); if (d.orgReturn) returnPath = d.orgReturn; } catch { /* Ignore malformed preview state. */ }
            localStorage.removeItem('adminViewAsStudent');
            navigate(returnPath);
          }} className="gap-1">
            <X className="w-3 h-3" />Выйти
          </Button>
        </div>
      )}
      {isPreviewMode && !isAdminView && !isDemoStudent && (
        <div className="fixed top-0 inset-x-0 bg-primary text-primary-foreground py-2 px-4 text-center text-sm z-50 flex items-center justify-center gap-2">
          <Eye className="w-4 h-4" />Режим предпросмотра
          <Button size="sm" variant="secondary" className="ml-4 h-7" onClick={() => window.close()}>Закрыть</Button>
        </div>
      )}
      {isDemoStudent && !isAdminView && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-primary text-primary-foreground py-2 px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4" />
            <span className="text-sm font-medium">Демо-кабинет ученика</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" className="gap-1" onClick={async () => {
              if (!(await endDemoSession())) return;
              try {
                const raw = localStorage.getItem('demoStudentReturn');
                const data = raw ? JSON.parse(raw) : null;
                localStorage.removeItem('demoStudentReturn');
                if (data?.access_token && data?.refresh_token) {
                  const { error } = await supabase.auth.setSession({
                    access_token: data.access_token,
                    refresh_token: data.refresh_token,
                  });
                  if (error) throw error;
                  window.location.href = data.returnPath || '/organization';
                } else {
                  navigate('/auth');
                }
              } catch (e) {
                console.error('Return to org failed', e);
                toast.error('Не удалось вернуться. Войдите заново.');
                navigate('/auth');
              }
            }}>← Назад в организацию</Button>
            <Button variant="secondary" size="sm" className="gap-1" onClick={async () => {
              if (!(await endDemoSession())) return;
              localStorage.removeItem('demoStudentReturn');
              navigate('/auth');
            }}>
              <X className="w-3 h-3" />Выйти
            </Button>
          </div>
        </div>
      )}

      {/* Desktop sidebar — hidden on mobile */}
      <div className="hidden md:block">
        <StudentSidebar
          modern={mode.modern}
          activeTab={currentTab}
          setActiveTab={setActiveTab}
          branding={branding}
          orgName={profile?.organization_name || null}
          showChat={!isNativeLearner}
          isPreviewMode={isPreviewMode}
          isAdminView={isAdminView}
        />
      </div>

      {/* Main content */}
      <div className={cn("flex-1 flex flex-col min-w-0", (isPreviewMode || isAdminView || isDemoStudent) && "md:mt-10")}>
        {/* Top header */}
        <StudentHeader
          mode={mode}
          onChat={!isNativeLearner ? () => setActiveTab("chat") : undefined}
          fullName={profile?.full_name || null}
          orgName={branding?.showOrgName === false ? null : profile?.organization_name || null}
          organizationId={profile?.organization_id}
          notificationsEnabled={!isAdminView && !isPreviewMode && !isDemoStudent && !isAdminViewFromStorage && !isPreviewFromStorage && effectiveStudentId === user?.id}
          logoUrl={branding?.logoUrl}
          onLogout={handleLogout}
          setTheme={setTheme}
          pendingCount={pendingDocsCount}
          pendingReasons={pendingReasons}
          isVideoIdentified={isVideoIdentified}
          showAchievements={!isNativeLearner && dashboardSettings.showAchievements}
          showRadio={!isNativeLearner && dashboardSettings.showRadio}
          showAnnouncements={dashboardSettings.showAnnouncements}
          showDrivingSchool={showDrivingSchool}

          onShowVideoId={() => setShowVideoIdentification(true)}
          onShowConsent={() => setShowConsentForm(true)}
          onShowDocs={() => setShowDocumentsUpload(true)}
          onShowAchievements={() => setShowAchievements(true)}
          onProfileClick={() => setActiveTab("profile" as any)}
        />

        <main
          ref={isMobile ? pullToRefreshRef : undefined}
          className="flex-1 overflow-y-auto overflow-x-hidden md:pt-0 flex flex-col pb-20 md:pb-0 w-full max-w-full"
        >
          {isMobile && <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} canRefresh={canRefresh} threshold={80} />}

          {loadError && offlineCopy && <div role="status" className="m-4 md:m-6 rounded-lg border bg-muted/40 p-4 flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">Показана сохранённая копия кабинета</p><p className="text-sm text-muted-foreground">Сейчас не удалось подтвердить обновления. Данные могут быть устаревшими.</p></div><Button variant="outline" onClick={() => void handleRefresh()}>Повторить загрузку</Button></div>}

          {(currentTab === "catalog" || currentTab === "chat") && (
            <div className={cn("p-4 md:p-6 space-y-4 md:space-y-6 max-w-[1400px] mx-auto w-full flex-1", mode.modern && "px-5 lg:px-12 lg:py-9")}>
              {mode.modern && currentTab === "catalog" ? <StudentToday
                courses={courses}
                onCourseClick={handleCourseClick}
                workspaceKey={mode.workspaceKey}
                isVideoIdentified={isVideoIdentified}
                canContinue={self && !loading && !loadError && !offlineCopy}
                onDocuments={self && !offlineCopy && !isNativeLearner ? () => navigate("/student?tab=profile&section=documents") : undefined}
                orgName={!courses.length && branding?.showOrgName !== false ? profile?.organization_name : undefined}
                orgDescription={profile?.org_description}
                coverUrl={branding?.coverUrl}
                coverPosition={branding?.coverPosition}
                totalProgress={totalProgress}
                totalTimeSpent={totalTimeSpent}
                totalCompletedLessons={totalCompletedLessons}
                formatTime={formatTime}
              /> : <OrgBanner
                orgName={profile?.organization_name || null}
                orgDescription={profile?.org_description}
                coverUrl={branding?.coverUrl}
                coverPosition={branding?.coverPosition}
                logoUrl={branding?.logoUrl}
                primaryColor={branding?.primaryColor}
                secondaryColor={branding?.secondaryColor}
                totalProgress={totalProgress}
                totalTimeSpent={totalTimeSpent}
                totalCompletedLessons={totalCompletedLessons}
                enrolledCount={courses.length}
                formatTime={formatTime}
              />}

              {currentTab === "catalog" && !!user?.id && !isAdminView && !isPreviewMode && !isAdminViewFromStorage && effectiveStudentId === user?.id && profile?.organization_id && <RetainedResultsButton
                organizationId={profile.organization_id} userId={user.id} courseLabels={Object.fromEntries(courses.map(course => [course.id, classifiedCourseTitle(course.title, course.id, course.source_course_id)]))} />}
              {currentTab === "catalog" && userRole === "student" && !!user?.id && !isAdminView && !isPreviewMode && !isAdminViewFromStorage && !isDemoStudent && !loadError && !offlineCopy && effectiveStudentId === user?.id && profile?.organization_id && <StudentRtnCourses userId={user.id} organizationId={profile.organization_id} />}
              {currentTab === "catalog" && (
                <CatalogContent
                  catalogCourses={isNativeLearner || dashboardSettings.catalogMode === "assigned" ? [] : catalogCourses}
                  categories={categories}
                  handleCourseClick={handleCourseClick}
                  practiceLinks={practiceLinks}
                  onPractice={(id:string) => {
                    if (practiceLinks?.get(id)?.length) navigate(`/course/${id}/learn?view=practice`);
                  }}
                  enrolledCourses={courses}
                  isVideoIdentified={isVideoIdentified}
                  totalProgress={totalProgress}
                  totalTimeSpent={totalTimeSpent}
                  totalCompletedLessons={totalCompletedLessons}
                  formatTime={formatTime}
                  user={user}
                  contentTab="courses"
                  isAdminView={isAdminView}
                />
              )}

              {!isNativeLearner && currentTab === "chat" && (
                <StudentChatsTab
                  showAiChat={dashboardSettings.showAiChat}
                  organizationId={profile?.organization_id}
                  organizationName={profile?.organization_name || "Организация"}
                />
              )}
            </div>
          )}

          {/* Profile tab */}
          {currentTab === ("profile" as any) && effectiveStudentId && (
            <div className="flex-1">
              <StudentProfileContent
                effectiveUserId={effectiveStudentId}
                isAdminView={!!(isAdminView || isPreviewMode || isAdminViewFromStorage || isPreviewFromStorage || isDemoStudent || offlineCopy)}
                pendingDocsCount={pendingDocsCount}
              />
            </div>
          )}

          {/* Footer */}
          {(currentTab === "catalog" || currentTab === ("profile" as any)) && (
            <StudentFooter
              orgName={profile?.organization_name || null}
              logoUrl={branding?.logoUrl}
              orgDescription={profile?.org_description}
            />
          )}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-card border-t border-border pb-[env(safe-area-inset-bottom)]">
        <nav aria-label="Меню слушателя" className="flex items-center justify-around h-14">
          {bottomNavItems.map(item => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                aria-current={isActive ? "page" : undefined}
                onClick={() => setActiveTab(item.id)}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 flex-1 h-full transition-colors",
                  isActive ? "text-primary" : "text-muted-foreground"
                )}
              >
                <item.icon className="w-5 h-5" />
                <span className="text-[10px] font-medium">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Dialogs */}
      {showVideoIdentification && effectiveStudentId && (
        <VideoIdentification
          userId={effectiveStudentId}
          userName={effectiveStudentName}
          organizationId={profile?.organization_id || undefined}
          isOpen={showVideoIdentification}
          onOpenChange={setShowVideoIdentification}
          onSubmitted={() => { void handleRefresh(); }}
        />
      )}
      {showConsentForm && effectiveStudentId && (
        <StudentConsentForm
          userId={effectiveStudentId}
          userName={effectiveStudentName}
          organizationId={profile?.organization_id || ""}
          isOpen={showConsentForm}
          onOpenChange={setShowConsentForm}
        />
      )}
      {showDocumentsUpload && effectiveStudentId && (
        <StudentDocumentsUpload
          userId={effectiveStudentId}
          organizationId={profile?.organization_id || ""}
          isOpen={showDocumentsUpload}
          onOpenChange={setShowDocumentsUpload}
          requiredTypes={documentsProgress.requiredTypes}
        />
      )}
      {!isNativeLearner && showAchievements && user && (
        <AchievementsPanel
          userId={user.id}
          isOpen={showAchievements}
          onOpenChange={setShowAchievements}
        />
      )}
      {showOnboarding && <OnboardingDialog open={showOnboarding} onClose={handleOnboardingClose} steps={studentOnboardingSteps} />}
    </div>
  );
}
