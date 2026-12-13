import { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useOrgFeatures } from "@/hooks/useOrgFeatures";
import { useRegistrationLinks } from "@/hooks/useRegistrationLinks";
import { useCompanyActions } from "@/hooks/useCompanyActions";
import { useStudentManagement } from "@/hooks/useStudentManagement";
import { useStudentActions } from "@/hooks/useStudentActions";
import { useCategoryActions } from "@/hooks/useCategoryActions";
import { useEnrollmentActions } from "@/hooks/useEnrollmentActions";
import { useBrandingSettings } from "@/hooks/useBrandingSettings";
import { useDashboardSettings } from "@/hooks/useDashboardSettings";
import { useOrganizationDataLoader } from "@/hooks/useOrganizationDataLoader";
import { useOrganizationSummary } from "@/hooks/useOrganizationSummary";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useOrgCrmAccess } from "@/hooks/useOrgCrmAccess";
import { useOrganizationsTab } from "@/hooks/useOrganizationsTab";
import { useStudentDocsDialog } from "@/hooks/useStudentDocsDialog";
import { useCourseDocsDialog } from "@/hooks/useCourseDocsDialog";
import { useTabNavigation } from "@/hooks/useTabNavigation";
import { useSwipeGesture } from "@/hooks/useSwipeGesture";
import { useIsMobile } from "@/hooks/use-mobile";
import { useOrgBalance } from "@/hooks/useOrgBalance";
import { useOrgUnreadChats } from "@/hooks/useOrgUnreadChats";
import { supabase } from "@/integrations/supabase/client";
import { fetchStudentsByUserIds, fetchStudentPasswordsForUsers } from "@/api/students";
import { useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/queryKeys";
import {
  invalidateOrganizationStudentRows,
  invalidateOrganizationEnrollmentData,
  invalidateOrganizationStudentPopulation,
  invalidateOrganizationStudentGrouping,
  invalidateOrganizationGroupDirectory,
} from "@/lib/invalidateOrganizationQueries";
import { toast } from "sonner";

export function useOrganizationDashboard() {
  const { signOut, user } = useAuth();
  const isMobile = useIsMobile();

  // Local UI state
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [showBulkUploadDialog, setShowBulkUploadDialog] = useState(false);
  const [studentStatusFilter, setStudentStatusFilter] = useState<"all" | "active" | "completed" | "not_enrolled">("all");
  const [studentCourseFilter, setStudentCourseFilter] = useState<string>("all");
  const [showOnboarding, setShowOnboarding] = useState(false);

  // Category management
  const categoryActions = useCategoryActions(null);
  const { categories, setCategories, showCategoryDialog, setShowCategoryDialog, isCreatingCategory, getCategoryById } = categoryActions;

  // Organization data loader
  const dataLoader = useOrganizationDataLoader({
    userId: user?.id,
    onCategoriesLoaded: setCategories,
  });

  const {
    organizationId, organizationName, isFrdoEnabled, isAdminView,
    courses: rawCourses, setCourses,
    companies,
    isLoadingCourses,
    refreshData: refreshLoader,
  } = dataLoader;
  const crmAccess = useOrgCrmAccess(organizationId);

  // React Query client — declared early so it can be referenced by the
  // unified refresh callback below.
  const qc = useQueryClient();

  // Phase 4B.1.b — pull aggregated dashboard statistics + per-course
  // student/lesson counts from SECURITY DEFINER RPCs instead of loading
  // all profiles/enrollments/lessons up front.
  const organizationSummary = useOrganizationSummary(organizationId);
  const {
    summary,
    courseOverviewMap,
    hasSummaryData,
    hasCourseOverviewData,
    isSummaryLoading,
    isCourseOverviewLoading,
    summaryErrorKind,
    courseOverviewErrorKind,
    retrySummary,
    retryCourseOverview,
  } = organizationSummary;

  // Derive stats from the summary RPC. When summary is unavailable we
  // fall back to zeros — the loader no longer computes stats client-side.
  const stats = useMemo(() => {
    if (!summary) {
      return { totalStudents: 0, totalCourses: 0, completedCount: 0, averageProgress: 0 };
    }
    return {
      totalStudents: summary.activeStudentsCount,
      totalCourses: summary.totalCoursesCount,
      completedCount: summary.completedStudentsCount,
      averageProgress: summary.averageProgress,
    };
  }, [summary]);

  const documentsStats = useMemo(() => {
    if (!summary) {
      return { total: 0, withPassport: 0, withSnils: 0, withEducation: 0, complete: 0 };
    }
    return {
      total: summary.documentsTotal,
      withPassport: summary.withPassport,
      withSnils: summary.withSnils,
      withEducation: summary.withEducation,
      complete: summary.documentsComplete,
    };
  }, [summary]);

  // Merge per-course counts from the overview RPC onto the course list.
  // Rules (see phase spec):
  //  • if overview row exists — use it (including real zeros);
  //  • if row is absent OR the RPC failed — keep the value the course
  //    already carries so we never blank out known counts.
  const courses = useMemo(() => {
    return rawCourses.map((c) => {
      const row = courseOverviewMap.get(c.id);
      if (row) {
        return { ...c, studentsCount: row.studentsCount, lessonsCount: row.lessonsCount };
      }
      return c;
    });
  }, [rawCourses, courseOverviewMap]);

  // Phase 4B.1.c.2.b — split refresh callbacks. Callers pick the smallest
  // one that matches their mutation so we never re-fetch base courses /
  // categories / companies (the loader) after a student-scoped change,
  // and never invalidate counts / group-counts / course overview when they
  // haven't changed.
  const refreshBaseData = useCallback(() => {
    refreshLoader();
  }, [refreshLoader]);

  const refreshStudentRows = useCallback(() => {
    invalidateOrganizationStudentRows(qc, organizationId);
  }, [qc, organizationId]);

  const refreshEnrollmentData = useCallback(() => {
    invalidateOrganizationEnrollmentData(qc, organizationId);
  }, [qc, organizationId]);

  const refreshStudentPopulation = useCallback(() => {
    invalidateOrganizationStudentPopulation(qc, organizationId);
  }, [qc, organizationId]);

  // Student ↔ group binding changed (assign/move between groups). Only the
  // paginated rows and per-group counters need to be refreshed.
  const refreshStudentGrouping = useCallback(() => {
    invalidateOrganizationStudentGrouping(qc, organizationId);
  }, [qc, organizationId]);

  // Group directory (create/rename/delete). Membership-derived counters
  // are handled by refreshStudentGrouping when the same mutation also
  // changes bindings (e.g. deleting a group nulls student_group_id).
  const refreshGroupDirectory = useCallback(() => {
    invalidateOrganizationGroupDirectory(qc, organizationId);
  }, [qc, organizationId]);

  // Broad manual refresh — used by the toolbar "Обновить" button and by
  // top-level flows (e.g. course deletion) that touch both base loader
  // data and student aggregates.
  const refreshData = useCallback(() => {
    refreshLoader();
    invalidateOrganizationStudentPopulation(qc, organizationId);
  }, [refreshLoader, qc, organizationId]);


  // Update category actions with organizationId
  useEffect(() => {
    if (organizationId) categoryActions.setOrganizationId(organizationId);
  }, [organizationId]);

  // Check onboarding status
  useEffect(() => {
    if (!user) return;
    const checkOnboarding = async () => {
      const { data } = await supabase
        .from("profiles")
        .select("onboarding_completed")
        .eq("user_id", user.id)
        .maybeSingle();
      if (data && !data.onboarding_completed) {
        setShowOnboarding(true);
      }
    };
    checkOnboarding();
  }, [user]);

  const handleOnboardingClose = async () => {
    setShowOnboarding(false);
    if (user) {
      await supabase
        .from("profiles")
        .update({ onboarding_completed: true })
        .eq("user_id", user.id);
    }
  };

  const orgFeatures = useOrgFeatures(organizationId);
  const { isEnabled } = orgFeatures;
  const subscriptionLimits = useSubscriptionLimits(organizationId);
  const { checkLimit } = subscriptionLimits;

  // Registration links
  const registrationLinks = useRegistrationLinks(organizationId);

  // Company management
  const companyActions = useCompanyActions();

  // Enrollment actions — bulk enroll/unenroll only touch enrollment-derived
  // data (rows + summary + course overview). Bulk archive changes the
  // population, so it gets the wider refresh.
  const enrollmentActions = useEnrollmentActions(
    organizationId,
    organizationName,
    refreshEnrollmentData,
    refreshStudentPopulation,
  );

  // Student management (creation flow only). Creating a profile changes
  // the population, group membership (nulls), summary, and — when a course
  // is picked — the course overview.
  const studentManagement = useStudentManagement({
    organizationId,
    onRefresh: refreshStudentPopulation,
    checkStudentLimit: () => checkLimit('student'),
    refetchLimits: subscriptionLimits.refetch,
  });

  // Student actions — split into two callbacks:
  //  • onRefreshRows        — credential / profile-row updates (rows only).
  //  • onRefreshPopulation  — soft-delete/archive (rows+counts+aggregates).
  const studentActions = useStudentActions(
    organizationId,
    organizationName,
    refreshStudentRows,
    refreshStudentPopulation,
  );


  // Dialog hooks
  const courseDocsDialog = useCourseDocsDialog();
  const studentDocsDialog = useStudentDocsDialog();

  // Dashboard settings
  const dashboardSettings = useDashboardSettings(organizationId);

  // Tab navigation
  const tabNavigation = useTabNavigation({ isMobile, menuSettings: dashboardSettings.menuSettings, isFrdoEnabled, isEnabled });

  // Organizations tab
  const organizationsTab = useOrganizationsTab({ activeTab: tabNavigation.activeTab });

  // Swipe gesture
  const swipeRef = useSwipeGesture<HTMLDivElement>({
    onSwipeLeft: tabNavigation.handleSwipeLeft,
    onSwipeRight: tabNavigation.handleSwipeRight,
    threshold: 50,
    minSwipeDistance: 30,
  });

  // Branding settings
  const branding = useBrandingSettings(organizationId, user?.id);

  // Balance
  const orgBalance = useOrgBalance(organizationId);

  // Org chats
  const orgChats = useOrgUnreadChats(organizationId, user?.id || null);

  // Copy login/password to clipboard (previously exposed by the removed
  // legacy StudentDetailsDialog hook).
  const handleCopyCredentials = useCallback(
    async (login: string, password: string) => {
      try {
        await navigator.clipboard.writeText(`Логин: ${login}\nПароль: ${password}`);
        toast.success("Логин и пароль скопированы");
      } catch {
        toast.error("Не удалось скопировать данные");
      }
    },
    [],
  );

  // Derived handlers
  // (qc is already declared near the top of the hook.)
  const handleLogout = async () => await signOut();
  const getSelectedEnrollmentsCount = () => enrollmentActions.getSelectedEnrollmentsCount();
  const handleBulkUnenroll = () => enrollmentActions.bulkUnenroll(enrollmentActions.selectedEnrollmentIds);
  const handleViewStudent = useCallback((student: any) => {
    tabNavigation.openStudentDetails(student.user_id);
  }, [tabNavigation]);

  /**
   * Phase 4A: bulk credentials work off explicit selected user_ids.
   * Profiles and (existing) passwords are point-fetched on demand — we no
   * longer filter the legacy d.students snapshot, so passwords cannot be
   * "missing" merely because they weren't preloaded.
   */
  const handleBulkSendCredentials = async (userIds?: string[]) => {
    const ids = (userIds && userIds.length > 0
      ? userIds
      : Array.from(enrollmentActions.selectedStudentIds));
    const uniq = Array.from(new Set(ids)).filter(Boolean);
    if (uniq.length === 0) { toast.error("Выберите учеников"); return; }
    if (!organizationId) { toast.error("Организация не выбрана"); return; }
    try {
      const [fetched, passwords] = await Promise.all([
        fetchStudentsByUserIds(organizationId, uniq, { includeEnrollments: false }),
        fetchStudentPasswordsForUsers(organizationId, uniq),
      ]);
      const merged = fetched.students.map(s => ({
        ...s,
        generated_password: passwords.get(s.user_id) ?? null,
      }));
      await studentActions.bulkSendCredentials(merged);
    } catch (err: any) {
      console.error("[handleBulkSendCredentials] point-fetch failed:", err);
      toast.error(err?.message?.includes("no profiles")
        ? "Не найдены выбранные ученики"
        : "Не удалось загрузить данные для отправки");
    }
  };

  const handleBulkCreateCredentials = async (userIds?: string[], sendEmails?: boolean) => {
    const ids = (userIds && userIds.length > 0
      ? userIds
      : Array.from(enrollmentActions.selectedStudentIds));
    const uniq = Array.from(new Set(ids)).filter(Boolean);
    if (uniq.length === 0) { toast.error("Выберите учеников"); return; }
    if (!organizationId) { toast.error("Организация не выбрана"); return; }
    try {
      // Always resolve existing passwords first — otherwise we could
      // regenerate credentials for a user whose password merely wasn't
      // loaded into memory.
      const [fetched, passwords] = await Promise.all([
        fetchStudentsByUserIds(organizationId, uniq, { includeEnrollments: false }),
        fetchStudentPasswordsForUsers(organizationId, uniq),
      ]);
      const studentsToCreate = fetched.students
        .map(s => ({ ...s, generated_password: passwords.get(s.user_id) ?? null }))
        .filter(s => !s.login || !s.generated_password);
      if (studentsToCreate.length === 0) {
        toast.info("У всех выбранных учеников уже есть логин и пароль");
        return;
      }
      await studentActions.bulkCreateCredentials(studentsToCreate, sendEmails);
      // Row-level invalidation is already performed by useStudentActions
      // via onRefreshRows (invalidateOrganizationStudentRows). Do not
      // duplicate qc.invalidateQueries on studentsPageAll here.
      // Phase 4A.2: useStudents reads passwords via qc.getQueryData(...),
      // which ignores staleness — invalidate is not enough. Fully drop the
      // per-user credential cache so the next lookup must hit the RPC.
      for (const s of studentsToCreate) {
        qc.removeQueries({
          queryKey: qk.org.studentCredentials(organizationId, s.user_id),
          exact: true,
        });
      }
    } catch (err: any) {
      console.error("[handleBulkCreateCredentials] point-fetch failed:", err);
      toast.error(err?.message?.includes("no profiles")
        ? "Не найдены выбранные ученики"
        : "Не удалось загрузить данные учеников");
    }
  };

  const handleCompanyCreate = async () => {
    const success = await companyActions.createCompany();
    if (success) { tabNavigation.setActiveTab("courses"); setTimeout(() => tabNavigation.setActiveTab("organizations"), 100); }
  };

  const handleCompanySave = async () => {
    const success = await companyActions.saveCompany();
    if (success) { tabNavigation.setActiveTab("courses"); setTimeout(() => tabNavigation.setActiveTab("organizations"), 100); }
  };

  return {
    // Auth & user
    user, signOut, handleLogout, isMobile,
    // Org data
    organizationId, organizationName, isFrdoEnabled, isAdminView,
    confirmedAdminOrgId: isAdminView && dataLoader.adminResolutionUnknown === false ? dataLoader.adminViewOrgId : null,
    courses, setCourses,
    companies, stats, documentsStats, refreshData,
    // Phase 4B.1.c.2.b — granular refresh helpers for mutation-specific
    // invalidation. Consumers should prefer these over `refreshData` so
    // the base loader (courses/categories/companies) does not re-fetch
    // after every student-scoped change.
    refreshBaseData, refreshStudentRows, refreshEnrollmentData, refreshStudentPopulation,
    refreshStudentGrouping, refreshGroupDirectory,
    isLoadingCourses,
    // Phase 4B.1.c.2.a — honest loading/error/success state for the
    // aggregated summary + course overview RPCs. `stats`/`documentsStats`
    // still carry numeric zeros for shape-compat, but consumers must use
    // hasSummaryData/hasCourseOverviewData to decide when to trust them.
    hasSummaryData, isSummaryLoading, summaryErrorKind, retrySummary,
    hasCourseOverviewData, isCourseOverviewLoading, courseOverviewErrorKind, retryCourseOverview,
    // Features & limits
    isEnabled, checkLimit, subscriptionLimits, crmAccess,
    featureAccess: { ready: orgFeatures.ready, loading: orgFeatures.loading, error: orgFeatures.error, refetch: orgFeatures.refetch },
    // UI state
    showImportDialog, setShowImportDialog,
    isMobileSidebarOpen, setIsMobileSidebarOpen,
    showBulkUploadDialog, setShowBulkUploadDialog,
    studentStatusFilter, setStudentStatusFilter,
    studentCourseFilter, setStudentCourseFilter,
    showOnboarding, setShowOnboarding, handleOnboardingClose,
    // Categories
    categoryActions, categories, showCategoryDialog, setShowCategoryDialog, isCreatingCategory, getCategoryById,
    // Registration links
    registrationLinks,
    // Companies
    companyActions, handleCompanyCreate, handleCompanySave,
    // Student navigation
    handleViewStudent, handleCopyCredentials,
    // Enrollments
    enrollmentActions, getSelectedEnrollmentsCount, handleBulkUnenroll,
    // Student management (minimal — Add Student dialog only)
    studentManagement,
    // Student actions
    studentActions, handleBulkSendCredentials, handleBulkCreateCredentials,
    // Doc dialogs
    courseDocsDialog, studentDocsDialog,
    // Dashboard settings
    dashboardSettings,
    // Tab navigation
    tabNavigation, swipeRef,
    // Organizations tab
    organizationsTab,
    // Branding
    branding,
    // Balance
    balance: orgBalance.balance,
    orgBalance,
    // Chats
    orgChats,
    unreadChatsCount: orgChats.totalUnread,
  };
}
