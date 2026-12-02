import { deleteUnusedCourses } from "@/api/courseDeletion";
import React, { useState, useMemo, useCallback, useEffect } from "react";
import { useOrgDashboard } from "@/contexts/OrgDashboardContext";
import { useAuth } from "@/hooks/useAuth";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { BookOpen, Trash2, GripVertical } from "lucide-react";
import { CoursesToolbar } from "./courses/CoursesToolbar";
import { useCourses } from "@/hooks/useCourses";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { showLimitToast } from "@/utils/limitToast";
import type { Course, CourseCategory, CourseFilter, CourseViewMode } from "@/types";
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors, DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CoursesEmptyState } from "./courses/CoursesEmptyState";
import { SortableCourseListRow } from "./courses/CourseListRow";
import { CategoryDialog, CreateCourseDialog, MoveCourseDialog, BulkDeleteDialog } from "./courses/CourseDialogs";
import { CourseCard } from "./courses/CourseCardView";
import { CourseCatalogCard } from "./courses/CourseCatalogCard";
import { CategoryFolder } from "./courses/CategoryFolder";
import { CourseCountsStateContext, type CourseCountsState } from "./courses/courseCountsState";
import { TransferCourseDialog } from "@/components/organization/dialogs/TransferCourseDialog";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { AlertCircle, RefreshCw } from "lucide-react";
import { courseOverviewErrorMessage } from "./summaryStateMessages";
import { FirstCourseCreationChoice } from "./courses/FirstCourseCreationChoice";
import { hasOrganizationCourse, isSystemWelcomeCourse } from "@/lib/organization/firstRun";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RostechnadzorWorkspace } from "../rtn/RostechnadzorWorkspace";
import { parseRtnWorkspaceNavigation, withRtnWorkspaceNavigation } from "@/lib/rtnWorkspaceNavigation";
import { rtnCoursePresentation } from "@/lib/managedRtnVisibility";

const ManagedRtnReadOnlyPanel = React.lazy(() => import("../rtn/ManagedRtnReadOnlyPanel").then(module => ({ default: module.ManagedRtnReadOnlyPanel })));

const FIRST_COURSE_SKIP_KEY_PREFIX = "org-first-course-choice-skipped-";

interface CoursesTabProps {
  organizationId: string;
  onCourseClick?: (course: Course) => void;
  onOpenCourseDetails?: (course: Course) => void;
  onCoursesDeleted?: () => void;
}

export const CoursesTab = React.memo(function CoursesTab({ organizationId, onCourseClick, onOpenCourseDetails, onCoursesDeleted }: CoursesTabProps) {
  const navigate = useNavigate();
  const { user: actor, userRole, loading: authLoading } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const rtnNavigation = parseRtnWorkspaceNavigation(searchParams);
  // Menu visibility never grants authority: all reads and admin mutations retain server checks.
  const rtnPresentation = rtnCoursePresentation({ organizationId, actorId: actor?.id, actorRole: userRole, authLoading });
  const showRtnWorkspace = rtnPresentation === "admin" || rtnPresentation === "legacy";
  const courseWorkspace = showRtnWorkspace && !rtnNavigation.invalidTarget ? rtnNavigation.workspace : "mine";
  const managedHistoryOpen = rtnPresentation === "managed" && !!actor?.id
    && rtnNavigation.workspace === "rtn" && !rtnNavigation.invalidTarget;
  const setCourseWorkspace = (workspace: string) => {
    if (workspace !== "mine" && workspace !== "rtn") return;
    setSearchParams(current => withRtnWorkspaceNavigation(current, { workspace }));
  };
  const dashboard = useOrgDashboard();
  const { can } = useStaffPermissions();
  const { checkLimit, hasCourseSettings, loading: accessLoading, refetch: refetchLimits } = useSubscriptionLimits(organizationId);
  
  const {
    courses, categories, isLoading, error: loadError, filter, setFilter,
    categoryFilter, setCategoryFilter, searchQuery, setSearchQuery,
    viewMode, setViewMode, filteredCourses, create, update, duplicate,
    createCat, updateCat, removeCat, refresh, updateCourseLocally, reorderCourses
  } = useCourses(organizationId, {
    initialCourses: dashboard.courses,
    initialCategories: dashboard.categories as CourseCategory[],
    parentReady: !dashboard.isLoadingCourses
  });

  const dndSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    await reorderCourses(active.id as string, over.id as string);
  }, [reorderCourses]);

  const [isDuplicating, setIsDuplicating] = useState(false);
  const coverInputRef = React.useRef<HTMLInputElement>(null);
  const [coverUploadCourseId, setCoverUploadCourseId] = useState<string | null>(null);
  const [generatingCoverForCourse, setGeneratingCoverForCourse] = useState<string | null>(null);

  const handleGenerateCourseCover = useCallback(async (courseId: string) => {
    if (generatingCoverForCourse) return;
    setGeneratingCoverForCourse(courseId);
    toast.info("Генерируем обложку с ИИ...", { duration: 10000 });
    try {
      const { data, error } = await supabase.functions.invoke("generate-cover", { body: { courseId, type: "course" } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success("Обложка курса сгенерирована!");
      if (data?.url) updateCourseLocally(courseId, { cover_image_url: data.url });
    } catch (e: any) {
      console.error("AI course cover error:", e);
      toast.error(e?.message || "Ошибка генерации обложки");
    } finally { setGeneratingCoverForCourse(null); }
  }, [generatingCoverForCourse, updateCourseLocally]);

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const courseId = coverUploadCourseId;
    if (!file || !courseId) return;
    const ext = file.name.split(".").pop();
    const path = `${courseId}/cover.${ext}`;
    const { error } = await supabase.storage.from("course-files").upload(path, file, { upsert: true });
    if (error) { toast.error("Ошибка загрузки обложки"); return; }
    const { data: urlData } = supabase.storage.from("course-files").getPublicUrl(path);
    const { error: updateError } = await supabase.from("courses").update({ cover_image_url: urlData.publicUrl }).eq("id", courseId);
    if (updateError) { toast.error("Ошибка сохранения"); return; }
    toast.success("Обложка обновлена");
    refresh();
    e.target.value = "";
  };

  const handleDuplicate = async (courseId: string) => {
    if (isDuplicating) return;
    setIsDuplicating(true);
    try { await duplicate(courseId); } finally { setIsDuplicating(false); }
  };

  // Transfer course (admin-only)
  const isAdminView = !!dashboard.isAdminView;
  const [transferCourse, setTransferCourse] = useState<Course | null>(null);
  const handleTransfer = useCallback((course: Course) => {
    setTransferCourse(course);
  }, []);

  // Dialog states
  const [showCategoryDialog, setShowCategoryDialog] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CourseCategory | null>(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryColor, setNewCategoryColor] = useState("#6366f1");
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [showCreateCourseDialog, setShowCreateCourseDialog] = useState(false);
  const [newCourseTitle, setNewCourseTitle] = useState("");
  const [newCourseDescription, setNewCourseDescription] = useState("");
  const [newCourseCategoryId, setNewCourseCategoryId] = useState<string>("");
  const [isCreatingCourse, setIsCreatingCourse] = useState(false);
  const [showInlineNewCategory, setShowInlineNewCategory] = useState(false);
  const [inlineNewCategoryName, setInlineNewCategoryName] = useState("");
  const [inlineNewCategoryColor, setInlineNewCategoryColor] = useState("#6366f1");
  const [showMoveCourseDialog, setShowMoveCourseDialog] = useState(false);
  const [movingCourse, setMovingCourse] = useState<Course | null>(null);
  const [targetCategoryId, setTargetCategoryId] = useState<string>("");
  const [isMovingCourse, setIsMovingCourse] = useState(false);
  const [selectedCourseIds, setSelectedCourseIds] = useState<Set<string>>(new Set());
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [isDeletingCourses, setIsDeletingCourses] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set(["uncategorized"]));
  const [hasSkippedFirstCourseChoice, setHasSkippedFirstCourseChoice] = useState(false);
  const [showFirstCourseCreationOptions, setShowFirstCourseCreationOptions] = useState(true);
  const menuSettings = dashboard?.dashboardSettings.menuSettings;
  const setMenuSettings = dashboard?.dashboardSettings.setMenuSettings;

  useEffect(() => {
    try {
      setHasSkippedFirstCourseChoice(localStorage.getItem(`${FIRST_COURSE_SKIP_KEY_PREFIX}${organizationId}`) === "1");
    } catch {
      setHasSkippedFirstCourseChoice(false);
    }
    setShowFirstCourseCreationOptions(true);
  }, [organizationId]);

  const hasOwnCourse = useMemo(() => hasOrganizationCourse(courses), [courses]);
  const hasWelcomeCourse = useMemo(() => courses.some(isSystemWelcomeCourse), [courses]);
  const canCompleteFirstRun =
    can("courses.write") && can("students.write") && can("documents.write");
  const isFirstCourseRun =
    !isLoading &&
    !loadError &&
    canCompleteFirstRun &&
    !hasOwnCourse &&
    !hasSkippedFirstCourseChoice;
  const showFirstCourseChoice = isFirstCourseRun && showFirstCourseCreationOptions;

  // Source of truth = organization menu_settings. Default: grid + folders.
  // Clean up legacy localStorage key that used to override org settings.
  React.useEffect(() => {
    try {
      localStorage.removeItem(`org-courses-view:${organizationId || 'default'}`);
    } catch { /* ignore */ }
  }, [organizationId]);

  // Слушаем событие "курс добавлен из магазина" — мгновенно перетягиваем список
  React.useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { organizationId?: string } | undefined;
      if (!detail?.organizationId || detail.organizationId === organizationId) {
        refresh();
      }
    };
    window.addEventListener('org-courses-refresh', handler);
    return () => window.removeEventListener('org-courses-refresh', handler);
  }, [organizationId, refresh]);

  const [folderViewMode, setFolderViewModeLocal] = useState<"folders" | "flat">(
    menuSettings?.courseFolderMode === "flat" ? "flat" : "folders"
  );

  // Sync local view state with org settings (initial load + realtime updates)
  React.useEffect(() => {
    if (!menuSettings) return;
    const orgViewMode: CourseViewMode = menuSettings.courseViewMode === "list" ? "list" : "grid";
    const orgFolderMode: "folders" | "flat" = menuSettings.courseFolderMode === "flat" ? "flat" : "folders";
    setViewMode(orgViewMode);
    setFolderViewModeLocal(orgFolderMode);
  }, [menuSettings?.courseViewMode, menuSettings?.courseFolderMode, setViewMode]);

  const setViewAndFolder = React.useCallback((vm: CourseViewMode, fm: "folders" | "flat") => {
    setViewMode(vm);
    setFolderViewModeLocal(fm);
    // Persist to organization menu_settings so all staff see the same view
    if (organizationId && menuSettings && setMenuSettings) {
      const next = { ...menuSettings, courseViewMode: vm, courseFolderMode: fm };
      setMenuSettings(next);
      supabase
        .from('organizations')
        .update({ menu_settings: next as any })
        .eq('id', organizationId)
        .then(({ error }) => {
          if (error) console.error('Failed to save courses view preference:', error);
        });
    }
  }, [setViewMode, organizationId, menuSettings, setMenuSettings]);

  // Grouping
  const coursesByCategory = useMemo(() => {
    const grouped: Record<string, Course[]> = { uncategorized: [] };
    const validCatIds = new Set(categories.map(c => c.id));
    categories.forEach(cat => { grouped[cat.id] = []; });
    filteredCourses.forEach(course => {
      // Only group into a category folder if it belongs to THIS organization.
      // Courses with a foreign/orphan category_id fall back to "Без категории"
      // so they remain visible in folder view.
      if (course.category_id && validCatIds.has(course.category_id)) {
        grouped[course.category_id].push(course);
      } else {
        grouped.uncategorized.push(course);
      }
    });
    return grouped;
  }, [filteredCourses, categories]);

  const getCategoryById = (categoryId: string | null | undefined): CourseCategory | undefined => {
    if (!categoryId) return undefined;
    return categories.find(c => c.id === categoryId);
  };

  const toggleCategoryExpand = (categoryId: string) => {
    setExpandedCategories(prev => {
      const s = new Set(prev);
      if (s.has(categoryId)) s.delete(categoryId);
      else s.add(categoryId);
      return s;
    });
  };

  // Handlers
  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) return;
    setIsCreatingCategory(true);
    if (editingCategory) await updateCat(editingCategory.id, { name: newCategoryName.trim(), color: newCategoryColor });
    else await createCat(newCategoryName.trim(), newCategoryColor);
    setNewCategoryName(""); setNewCategoryColor("#6366f1"); setEditingCategory(null); setShowCategoryDialog(false); setIsCreatingCategory(false);
  };

  const handleDeleteCategory = async (categoryId: string) => {
    if (confirm("Удалить категорию? Курсы не будут удалены, только перемещены в 'Без категории'.")) await removeCat(categoryId);
  };

  const openCourseOrderMode = useCallback((category: CourseCategory) => {
    setCategoryFilter(category.id);
    setViewAndFolder("list", "flat");
    toast.info(`Порядок курсов: ${category.name}`, { description: "Перетаскивайте курс за иконку слева, чтобы изменить порядок внутри категории." });
  }, [setCategoryFilter, setViewAndFolder]);

  const openEditCategory = (category: CourseCategory) => {
    setEditingCategory(category); setNewCategoryName(category.name); setNewCategoryColor(category.color); setShowCategoryDialog(true);
  };

  const openManualCreateCourseDialog = useCallback(() => {
    const result = checkLimit('course');
    if (!result.allowed) { showLimitToast(result, refetchLimits); return; }
    setShowCreateCourseDialog(true);
  }, [checkLimit, refetchLimits]);

  const handleOpenCreateCourseDialog = useCallback(() => {
    if (isFirstCourseRun) {
      setShowFirstCourseCreationOptions(true);
      requestAnimationFrame(() => {
        document.getElementById("first-course-creation-options")?.focus();
        document.getElementById("first-course-creation-options")?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }
    openManualCreateCourseDialog();
  }, [isFirstCourseRun, openManualCreateCourseDialog]);

  const handleSkipFirstCourseChoice = useCallback(() => {
    try { localStorage.setItem(`${FIRST_COURSE_SKIP_KEY_PREFIX}${organizationId}`, "1"); } catch { /* ignore */ }
    setHasSkippedFirstCourseChoice(true);
  }, [organizationId]);

  // Listen for global "create course" requests (from header / quick actions / onboarding)
  useEffect(() => {
    const handler = () => handleOpenCreateCourseDialog();
    window.addEventListener('org-create-course', handler);
    return () => window.removeEventListener('org-create-course', handler);
  }, [handleOpenCreateCourseDialog]);

  const handleCreateCourse = async () => {
    if (!newCourseTitle.trim()) return;
    const result = checkLimit('course');
    if (!result.allowed) { showLimitToast(result, refetchLimits); return; }
    setIsCreatingCourse(true);
    try {
      let categoryId = newCourseCategoryId;
      if (showInlineNewCategory && inlineNewCategoryName.trim()) {
        const newCategory = await createCat(inlineNewCategoryName.trim(), inlineNewCategoryColor);
        if (!newCategory) return;
        categoryId = newCategory.id;
      }
      const course = await create(newCourseTitle.trim(), newCourseDescription.trim() || undefined, categoryId || undefined);
      if (course) {
        setNewCourseTitle(""); setNewCourseDescription(""); setNewCourseCategoryId(""); setShowInlineNewCategory(false);
        setInlineNewCategoryName(""); setInlineNewCategoryColor("#6366f1"); setShowCreateCourseDialog(false);
        refetchLimits();
        // Open inside the dashboard (same as clicking an existing course),
        // not on the standalone /course-builder page.
        handleCourseClick(course);
      }
    } finally {
      setIsCreatingCourse(false);
    }
  };

  const handleMoveCourse = async () => {
    if (!movingCourse) return;
    setIsMovingCourse(true);
    const success = await update(movingCourse.id, { category_id: targetCategoryId === "none" ? null : targetCategoryId || null });
    if (success) toast.success("Курс перемещён");
    setShowMoveCourseDialog(false); setMovingCourse(null); setTargetCategoryId(""); setIsMovingCourse(false);
  };

  const openMoveCourseDialog = (course: Course, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setMovingCourse(course); setTargetCategoryId(course.category_id || "none"); setShowMoveCourseDialog(true);
  };

  const handleQuickMoveCourse = async (course: Course, categoryId: string | null) => {
    if ((course.category_id || null) === categoryId) return;
    const success = await update(course.id, { category_id: categoryId });
    if (success) {
      const target = categoryId ? categories.find(c => c.id === categoryId)?.name : "Без категории";
      toast.success(`Перемещён в «${target ?? 'категорию'}»`);
    }
  };

  const handleCourseClick = (course: Course) => {
    if (onOpenCourseDetails) onOpenCourseDetails(course);
    else if (onCourseClick) onCourseClick(course);
  };

  const toggleCourseSelection = (courseId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedCourseIds(prev => {
      const s = new Set(prev);
      if (s.has(courseId)) s.delete(courseId);
      else s.add(courseId);
      return s;
    });
  };

  const toggleAllCourses = () => {
    setSelectedCourseIds(selectedCourseIds.size === filteredCourses.length ? new Set() : new Set(filteredCourses.map(c => c.id)));
  };

  const handleBulkDelete = async () => {
    if (selectedCourseIds.size === 0) return;
    setIsDeletingCourses(true);
    try {
      const courseIds = Array.from(selectedCourseIds);
      await deleteUnusedCourses(courseIds);
      toast.success(`Удалено курсов: ${courseIds.length}`);
      setSelectedCourseIds(new Set()); setShowBulkDeleteConfirm(false); refresh(); onCoursesDeleted?.();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Ошибка удаления курсов"); }
    finally { setIsDeletingCourses(false); }
  };

  const handleSingleDelete = useCallback(async (courseId: string) => {
    try {
      await deleteUnusedCourses([courseId]);
      toast.success("Курс удалён");
      refresh();
      onCoursesDeleted?.();
    } catch (e) {
      console.error("Delete course error:", e);
      toast.error(e instanceof Error ? e.message : "Ошибка удаления курса");
    }
  }, [refresh, onCoursesDeleted]);

  const handleToggleCourseSetting = async (course: Course, setting: 'skip_video_identification' | 'sequential_lessons' | 'allow_video_seek' | 'hidden_from_catalog', e: React.MouseEvent) => {
    e.stopPropagation();
    if (setting !== 'hidden_from_catalog') {
      const result = checkLimit('course_settings');
      if (!result.allowed) { showLimitToast(result, refetchLimits); return; }
    }
    const currentValue = course[setting] ?? (setting === 'allow_video_seek' ? true : false);
    const newValue = !currentValue;
    updateCourseLocally(course.id, { [setting]: newValue });
    const { error } = await supabase.from('courses').update({ [setting]: newValue }).eq('id', course.id);
    if (!error) {
      const messages: Record<string, [string, string]> = {
        skip_video_identification: ['Видеоидентификация отключена', 'Видеоидентификация включена'],
        sequential_lessons: ['Последовательность уроков включена', 'Последовательность уроков отключена'],
        allow_video_seek: ['Перемотка видео включена', 'Перемотка видео отключена'],
        hidden_from_catalog: ['Курс скрыт из витрины', 'Курс показан в витрине']
      };
      const [onMsg, offMsg] = messages[setting];
      toast.success(newValue ? onMsg : offMsg);
    } else { toast.error('Ошибка сохранения'); updateCourseLocally(course.id, { [setting]: currentValue }); }
  };

  const handleToggleCategoryVisibility = async (categoryId: string, currentHidden: boolean, e: React.MouseEvent) => {
    e.stopPropagation();
    const { error } = await supabase.from('course_categories').update({ hidden_from_catalog: !currentHidden }).eq('id', categoryId);
    if (!error) { toast.success(!currentHidden ? 'Категория скрыта из витрины' : 'Категория показана в витрине'); refresh(); }
    else toast.error('Ошибка сохранения');
  };

  const catalogCoursesByCategory = useMemo(() => {
    const groups: { category: CourseCategory | null; courses: Course[] }[] = [];
    const catMap = new Map<string, Course[]>();
    const uncategorized: Course[] = [];
    filteredCourses.forEach(course => {
      if (course.category_id) { if (!catMap.has(course.category_id)) catMap.set(course.category_id, []); catMap.get(course.category_id)!.push(course); }
      else uncategorized.push(course);
    });
    categories.forEach(cat => { const c = catMap.get(cat.id); if (c && c.length > 0) groups.push({ category: cat, courses: c }); });
    if (uncategorized.length > 0) groups.push({ category: null, courses: uncategorized });
    return groups;
  }, [filteredCourses, categories]);

  // Phase 4B.1.c.2.a — derive counts state from dashboard flags.
  // Ready wins over loading (cached data present), and loading wins over
  // error (first ever load in progress).
  const countsState: CourseCountsState =
    dashboard.hasCourseOverviewData ? "ready"
    : dashboard.isCourseOverviewLoading ? "loading"
    : dashboard.courseOverviewErrorKind ? "error"
    : "loading";
  const overviewErrorBanner = dashboard.courseOverviewErrorKind && !dashboard.hasCourseOverviewData;

  return (
    <CourseCountsStateContext.Provider value={countsState}>
    <Tabs value={courseWorkspace} onValueChange={setCourseWorkspace} className="min-w-0 space-y-4 lg:space-y-6">
      <TabsList className="h-auto max-w-full justify-start rounded-none border-b border-border bg-transparent p-0" aria-label="Раздел курсов">
        <TabsTrigger value="mine" onClick={() => { if (managedHistoryOpen) setCourseWorkspace("mine"); }} className="rounded-none border-b-2 border-transparent px-3 py-3 text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none sm:px-5">Мои курсы</TabsTrigger>
        {showRtnWorkspace && <TabsTrigger value="rtn" className="rounded-none border-b-2 border-transparent px-3 py-3 text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none sm:px-5">Ростехнадзор</TabsTrigger>}
      </TabsList>
      {rtnNavigation.invalidTarget && courseWorkspace === "mine" && <p role="status" className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">Ссылка на раздел курсов некорректна. Открыт обычный список курсов; выберите нужный раздел заново.</p>}
      <TabsContent value="mine" forceMount hidden={courseWorkspace !== "mine"} className="space-y-4 lg:space-y-6">
      {managedHistoryOpen && <React.Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Загружаем историю подготовки…</p>}><ManagedRtnReadOnlyPanel key={`${actor.id}:${organizationId}`} organizationId={organizationId} actorId={actor.id} navigation={rtnNavigation} onNavigate={target => setSearchParams(current => withRtnWorkspaceNavigation(current, { workspace: "rtn", ...target }))} onBack={() => setSearchParams(current => withRtnWorkspaceNavigation(current, { workspace: "mine" }))} /></React.Suspense>}
      <div hidden={managedHistoryOpen} className="space-y-4 lg:space-y-6">
      {rtnPresentation === "managed" && <Button variant="outline" className="min-h-10 h-auto max-w-full whitespace-normal" onClick={() => setSearchParams(current => withRtnWorkspaceNavigation(current, { workspace: "rtn", view: "training" }))}>История подготовки</Button>}
      <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={handleCoverUpload} />

      {overviewErrorBanner && (
        <div className="bg-card border border-border rounded-xl p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-destructive shrink-0" />
          <div className="flex-1 text-sm text-muted-foreground">{courseOverviewErrorMessage(dashboard.courseOverviewErrorKind)}</div>
          <Button size="sm" variant="outline" className="gap-2" onClick={dashboard.retryCourseOverview}>
            <RefreshCw className="w-3.5 h-3.5" /> Повторить
          </Button>
        </div>
      )}

      {/* Courses content */}
      {isFirstCourseRun ? (
        showFirstCourseChoice ? (
        <FirstCourseCreationChoice
          accessLoading={accessLoading}
          onImportMaterials={() => {
            const result = checkLimit("course");
            if (!result.allowed) {
              showLimitToast(result, refetchLimits);
              return;
            }
            navigate(`/course-import?organizationId=${encodeURIComponent(organizationId)}`);
          }}
          onOpenMarketplace={() => dashboard.tabNavigation.setActiveTab("services")}
          onCreateManually={openManualCreateCourseDialog}
          onBack={() => dashboard.tabNavigation.setActiveTab("home")}
          onSkip={handleSkipFirstCourseChoice}
          hasWelcomeCourse={hasWelcomeCourse}
        />
        ) : null
      ) : (
      <>
      {/* Filters */}
      <CoursesToolbar
        searchQuery={searchQuery} setSearchQuery={setSearchQuery}
        filter={filter} setFilter={setFilter}
        categoryFilter={categoryFilter} setCategoryFilter={setCategoryFilter}
        categories={categories} viewMode={viewMode} folderViewMode={folderViewMode}
        setViewAndFolder={setViewAndFolder}
        onNewCategory={() => { setEditingCategory(null); setNewCategoryName(""); setNewCategoryColor("#6366f1"); setShowCategoryDialog(true); }}
      />

      {/* Bulk Actions */}
      {selectedCourseIds.size > 0 && (
        <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 lg:p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium">Выбрано: {selectedCourseIds.size}</span>
            <Button variant="ghost" size="sm" className="text-xs" onClick={() => setSelectedCourseIds(new Set())}>Снять выделение</Button>
          </div>
          <Button variant="destructive" size="sm" className="rounded-xl gap-2" onClick={() => setShowBulkDeleteConfirm(true)}>
            <Trash2 className="w-4 h-4" />Удалить выбранные
          </Button>
        </div>
      )}

      {/* Course List */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12"><SigmaSpinner size="lg" /></div>
      ) : loadError ? (
        <div className="py-12 text-center space-y-4">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-destructive/10 mb-2"><BookOpen className="w-8 h-8 text-destructive" /></div>
          <h3 className="text-lg font-semibold text-foreground">Не удалось загрузить курсы</h3>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">Произошла ошибка при загрузке. Попробуйте обновить страницу.</p>
          <Button variant="outline" onClick={refresh} className="gap-2">Попробовать снова</Button>
        </div>
      ) : filteredCourses.length === 0 && courses.length === 0 ? (
        <CoursesEmptyState onCreateCourse={handleOpenCreateCourseDialog} accessLoading={accessLoading} />
      ) : filteredCourses.length === 0 ? (
        <div className="py-12 text-center"><p className="text-muted-foreground">Нет курсов, соответствующих фильтрам</p></div>
      ) : folderViewMode === "folders" ? (
        <div className="space-y-3">
          {categories.map(cat => (
            <CategoryFolder
              key={cat.id}
              categoryId={cat.id} categoryName={cat.name} categoryColor={cat.color}
              courses={coursesByCategory[cat.id] || []}
              hiddenFromCatalog={!!(cat as any).hidden_from_catalog}
              isExpanded={expandedCategories.has(cat.id)}
              onToggleExpand={toggleCategoryExpand}
              onEditCategory={openEditCategory}
              onDeleteCategory={handleDeleteCategory}
              onToggleCategoryVisibility={handleToggleCategoryVisibility}
              organizationId={organizationId}
              selectedCourseIds={selectedCourseIds}
              onToggleCourseSelect={toggleCourseSelection}
              onCourseClick={handleCourseClick}
              onToggleCourseSetting={handleToggleCourseSetting}
              onDuplicate={handleDuplicate}
              onMoveCourse={openMoveCourseDialog}
              onMoveCourseToCategory={handleQuickMoveCourse}
              allCategories={categories}
              isAdminView={isAdminView}
              onTransfer={handleTransfer}
              onCoverUpload={(id) => { setCoverUploadCourseId(id); setTimeout(() => coverInputRef.current?.click(), 100); }}
              onGenerateCover={handleGenerateCourseCover}
              generatingCoverForCourse={generatingCoverForCourse}
              onDeleteCourse={handleSingleDelete}
            />
          ))}
          {coursesByCategory.uncategorized.length > 0 && (
            <CategoryFolder
              categoryId="uncategorized" categoryName="Без категории" categoryColor={null}
              courses={coursesByCategory.uncategorized} isSystem
              isExpanded={expandedCategories.has("uncategorized")}
              onToggleExpand={toggleCategoryExpand}
              onEditCategory={() => {}} onDeleteCategory={() => {}}
              onToggleCategoryVisibility={() => {}}
              organizationId={organizationId}
              selectedCourseIds={selectedCourseIds}
              onToggleCourseSelect={toggleCourseSelection}
              onCourseClick={handleCourseClick}
              onToggleCourseSetting={handleToggleCourseSetting}
              onDuplicate={handleDuplicate}
              onMoveCourse={openMoveCourseDialog}
              onMoveCourseToCategory={handleQuickMoveCourse}
              allCategories={categories}
              isAdminView={isAdminView}
              onTransfer={handleTransfer}
              onCoverUpload={(id) => { setCoverUploadCourseId(id); setTimeout(() => coverInputRef.current?.click(), 100); }}
              onGenerateCover={handleGenerateCourseCover}
              generatingCoverForCourse={generatingCoverForCourse}
              onDeleteCourse={handleSingleDelete}
            />
          )}
        </div>
      ) : viewMode === "grid" ? (
        <div className="space-y-8">
          {catalogCoursesByCategory.map(({ category, courses: groupCourses }) => (
            <div key={category?.id || "uncategorized"}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  {category && <div className="w-3 h-3 rounded-full" style={{ backgroundColor: category.color }} />}
                  <h3 className="font-semibold text-lg">{category?.name || "Без категории"}</h3>
                  <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">{groupCourses.length}</span>
                </div>
                {category && (
                  <div className="flex items-center gap-1.5">
                    <Button variant="ghost" size="sm" className="text-xs rounded-lg gap-1" onClick={() => openCourseOrderMode(category)}><GripVertical className="w-3.5 h-3.5" />Порядок курсов</Button>
                    <Button variant="ghost" size="sm" className="text-xs rounded-lg gap-1 text-destructive hover:text-destructive" onClick={() => handleDeleteCategory(category.id)}><Trash2 className="w-3.5 h-3.5" />Удалить категорию</Button>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {groupCourses.map(course => (
                  <CourseCatalogCard
                    key={course.id} course={course} onCourseClick={handleCourseClick} onDuplicate={handleDuplicate}
                    onCoverUpload={(id) => { setCoverUploadCourseId(id); setTimeout(() => coverInputRef.current?.click(), 100); }}
                    onGenerateCover={handleGenerateCourseCover} generatingCoverForCourse={generatingCoverForCourse}
                    getCategoryById={getCategoryById}
                    isAdminView={isAdminView}
                    onTransfer={handleTransfer}
                    categories={categories}
                    onMoveToCategory={handleQuickMoveCourse}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <div className="bg-card rounded-2xl border border-border overflow-hidden">
            <table className="w-full">
              <thead><tr className="border-b border-border">
                <th className="w-10 px-2 py-4"></th>
                <th className="w-12 px-4 py-4"><Checkbox checked={selectedCourseIds.size === filteredCourses.length && filteredCourses.length > 0} onCheckedChange={toggleAllCourses} /></th>
                <th className="text-left px-6 py-4 text-sm font-medium text-muted-foreground">Курс</th>
                <th className="text-left px-6 py-4 text-sm font-medium text-muted-foreground">Категория</th>
                <th className="text-left px-6 py-4 text-sm font-medium text-muted-foreground">Статус</th>
                <th className="text-left px-6 py-4 text-sm font-medium text-muted-foreground">Ученики</th>
                <th className="text-left px-6 py-4 text-sm font-medium text-muted-foreground">Уроки</th>
                <th className="text-left px-6 py-4 text-sm font-medium text-muted-foreground">Действия</th>
              </tr></thead>
              <tbody>
                <SortableContext items={filteredCourses.map(c => c.id)} strategy={verticalListSortingStrategy}>
                  {filteredCourses.map(course => (
                    <SortableCourseListRow key={course.id} course={course} isSelected={selectedCourseIds.has(course.id)}
                      onToggleSelect={() => toggleCourseSelection(course.id, { stopPropagation: () => {} } as React.MouseEvent)}
                      onClick={() => handleCourseClick(course)}
                      onPreview={e => { e.stopPropagation(); navigate(`/course-preview/${course.id}`); }}
                      onMove={e => openMoveCourseDialog(course, e)}
                      category={getCategoryById(course.category_id)}
                    />
                  ))}
                </SortableContext>
              </tbody>
            </table>
          </div>
        </DndContext>
      )}
      </>
      )}

      </div>
      </TabsContent>
      {showRtnWorkspace && !rtnNavigation.invalidTarget && <TabsContent value="rtn" className="min-w-0">
        <RostechnadzorWorkspace organizationId={organizationId} actorId={actor?.id ?? null} isAdminView={rtnPresentation === "admin"} onUsageChanged={() => void refetchLimits()} navigation={rtnNavigation} onNavigate={target => setSearchParams(current => withRtnWorkspaceNavigation(current, { workspace: "rtn", ...target }))} />
      </TabsContent>}
      <CategoryDialog open={showCategoryDialog} onOpenChange={setShowCategoryDialog} editingCategory={editingCategory} name={newCategoryName} setName={setNewCategoryName} color={newCategoryColor} setColor={setNewCategoryColor} isCreating={isCreatingCategory} onSubmit={handleCreateCategory} />
      <CreateCourseDialog open={showCreateCourseDialog} onOpenChange={setShowCreateCourseDialog} title={newCourseTitle} setTitle={setNewCourseTitle} description={newCourseDescription} setDescription={setNewCourseDescription} categoryId={newCourseCategoryId} setCategoryId={setNewCourseCategoryId} categories={categories} showInlineNewCategory={showInlineNewCategory} setShowInlineNewCategory={setShowInlineNewCategory} inlineNewCategoryName={inlineNewCategoryName} setInlineNewCategoryName={setInlineNewCategoryName} inlineNewCategoryColor={inlineNewCategoryColor} setInlineNewCategoryColor={setInlineNewCategoryColor} isCreating={isCreatingCourse} onSubmit={handleCreateCourse} />
      <MoveCourseDialog open={showMoveCourseDialog} onOpenChange={setShowMoveCourseDialog} movingCourse={movingCourse} targetCategoryId={targetCategoryId} setTargetCategoryId={setTargetCategoryId} categories={categories} isMoving={isMovingCourse} onSubmit={handleMoveCourse} />
      <BulkDeleteDialog open={showBulkDeleteConfirm} onOpenChange={setShowBulkDeleteConfirm} count={selectedCourseIds.size} isDeleting={isDeletingCourses} onConfirm={handleBulkDelete} />
      <TransferCourseDialog
        open={!!transferCourse}
        onOpenChange={(o) => { if (!o) setTransferCourse(null); }}
        courseId={transferCourse?.id || null}
        courseTitle={transferCourse?.title || null}
        currentOrganizationId={organizationId}
        onTransferred={refresh}
      />
    </Tabs>
    </CourseCountsStateContext.Provider>
  );
});
