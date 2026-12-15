import { ManagedRtnCourseManager } from "@/components/organization/ManagedRtnCourseManager";
import { classifiedCourseTitle } from "@/lib/courseClassification";
import React, { lazy, Suspense, useRef, useState, useEffect } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MoreVertical, ImagePlus, Wand2 } from "lucide-react";
import { useOrgFeatures } from "@/hooks/useOrgFeatures";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { CourseDocumentsManager } from "@/components/organization/CourseDocumentsManager";
import { CoursePracticeDisclosure } from "@/components/organization/CoursePracticeSummary";
import { CancelCourseAssignmentButton } from "@/components/organization/CancelCourseAssignmentButton";
import { CourseLibraryManager } from "@/components/course-library/CourseLibraryManager";
import { RequirePerm } from "@/hooks/useStaffPermissions";
// EnrollmentHistory pulls in recharts (~200KB) — load it only when the history tab is opened
const EnrollmentHistory = lazy(() => import("@/components/organization/EnrollmentHistory").then(m => ({ default: m.EnrollmentHistory })));
import { CourseTestReport } from "@/components/organization/CourseTestReport";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Users, BookOpen, Eye, Edit, TrendingUp, CheckCircle2, FileText, History, CheckSquare, Plus, Trash2, Settings, RotateCcw, Search, UserPlus, ClipboardCheck, Bell, Globe, ExternalLink, Trophy, ArrowLeft, type LucideIcon } from "lucide-react";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { CourseRemindersTab } from "@/components/organization/CourseRemindersTab";
import { CourseGroupsTab } from "@/components/organization/CourseGroupsTab";
import { CoursePageSettingsContent } from "@/components/course-editor/CoursePageSettingsContent";
import { CourseSettingsTabbed } from "@/components/organization/CourseSettingsTabbed";
import { CourseAtlasSettings } from "./CourseAtlasSettings";
import { EnrollmentRequestsTab } from "@/components/organization/EnrollmentRequestsTab";
import { CourseAchievementsTab } from "@/components/organization/CourseAchievementsTab";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { formatCourseTestResult, safePercent } from "@/lib/courseTestResult";
import type { CourseStudentPageRow, TestResultDetail } from "@/api/courseStudents";
import { isCourseElectronicLibraryEnabled } from "@/lib/courseLibrary";

import { useCourseDetails } from "@/hooks/useCourseDetails";

// Lazy-loaded heavy chunks. We expose the import factories so we can also
// prefetch them in the background as soon as the course card opens — this
// makes the "Конструктор" / "Превью" tabs feel instant instead of waiting
// for the chunk to download on click.
const importCourseBuilder = () => import("@/pages/CourseBuilder");
const importCoursePreviewView = () =>
  import("@/components/course-preview/CoursePreviewView").then(m => ({ default: m.CoursePreviewView }));
const CourseBuilder = lazy(importCourseBuilder);
const CoursePreviewView = lazy(importCoursePreviewView);

interface Course {
  organization_id?: string;
  source_course_id?: string | null;
  id: string; title: string; description: string | null; is_published: boolean; created_at: string;
  lessonsCount?: number; studentsCount?: number; duration?: string; category_id?: string | null;
  cover_image_url?: string | null;
  skip_video_identification?: boolean;
  require_final_test_photo?: boolean; sequential_lessons?: boolean; allow_video_seek?: boolean;
  training_form?: string | null; retraining_period_months?: number | null;
  frdo_program_type?: string | null; frdo_document_type?: string | null; frdo_professional_area?: string | null;
  frdo_specialty_group?: string | null; frdo_qualification_name?: string | null; frdo_profession_name?: string | null;
  frdo_qualification_rank?: string | null; frdo_duration_hours?: number | null; frdo_financing_source?: string | null;
  frdo_education_form?: string | null;
  landing_content?: unknown;
}

interface Student { id: string; user_id: string; enrollment_id: string | null; name: string; email: string; progress: number; status: string | null; }

type CourseTabKey = "students" | "materials" | "history" | "tests" | "landing" | "settings" | "reminders" | "groups" | "requests" | "achievements" | "editor" | "preview";

type GroupKey = "editor" | "students" | "library" | "page" | "settings";
type TabGroup = { key: GroupKey; label: string; icon: LucideIcon; subTabs: CourseTabKey[]; beta?: boolean };

const BASE_TAB_GROUPS: TabGroup[] = [
  { key: "editor",   label: "Конструктор",     icon: Edit,     subTabs: [] },
  { key: "students", label: "Ученики",         icon: Users,    subTabs: ["students", "requests", "groups", "history", "tests", "achievements", "reminders"] },
  { key: "page",     label: "Страница курса",  icon: Globe,    subTabs: ["landing"], beta: true },
  { key: "settings", label: "Настройки",       icon: Settings, subTabs: ["settings"] },
];

const LIBRARY_TAB_GROUP: TabGroup = {
  key: "library",
  label: "Электронная библиотека",
  icon: BookOpen,
  subTabs: ["materials"],
};

function getTabGroups(electronicLibraryEnabled: boolean): TabGroup[] {
  if (!electronicLibraryEnabled) return BASE_TAB_GROUPS;
  return [
    BASE_TAB_GROUPS[0],
    BASE_TAB_GROUPS[1],
    LIBRARY_TAB_GROUP,
    ...BASE_TAB_GROUPS.slice(2),
  ];
}

const SUB_TAB_META: Record<CourseTabKey, { label: string; icon: any; description?: string }> = {
  editor:       { label: "Конструктор",   icon: Edit },
  students:     { label: "Ученики",       icon: Users,          description: "Список зачисленных, прогресс и управление доступом" },
  requests:     { label: "Заявки",        icon: ClipboardCheck, description: "Запросы на запись, ожидающие подтверждения" },
  groups:       { label: "Группы",        icon: Users,          description: "Группировка учеников по потокам и датам" },
  history:      { label: "История",       icon: History,        description: "Хронология зачислений, завершений и отчислений" },
  achievements: { label: "Достижения",    icon: Trophy,         description: "Награды и медали, выдаваемые на этом курсе" },
  reminders:    { label: "Напоминания",   icon: Bell,           description: "Автоматические письма о сроках переаттестации" },
  landing:      { label: "Страница курса",icon: Globe },
  preview:      { label: "Просмотр",      icon: Eye },
  materials:    { label: "Материалы",     icon: FileText },
  settings:     { label: "Настройки",     icon: Settings },
  tests:        { label: "Результаты тестов", icon: CheckSquare, description: "Отчёт по результатам тестирования учеников" },
};

function getGroupForTab(tab: CourseTabKey, tabGroups: readonly TabGroup[]): GroupKey {
  for (const g of tabGroups) {
    if (g.key === "editor" && tab === "editor") return "editor";
    if (g.subTabs.includes(tab)) return g.key;
  }
  return "editor";
}

interface CourseDetailsContentProps {
  course: Course; courseStudents: Student[]; organizationId: string | null;
  activeTab: CourseTabKey;
  onTabChange: (tab: CourseTabKey) => void;
  onEnrollStudent: () => void; onCourseDeleted?: () => void; onCourseUpdated?: () => void;
  /** Enrollment membership changed (bulk enroll/unenroll, group enrollment, request approval). */
  onEnrollmentChanged?: () => void;
  /** Student ↔ group binding changed (assign/move between groups). */
  onStudentGroupingChanged?: () => void;
  /** Student population changed (create new profile inside a group). */
  onStudentPopulationChanged?: () => void;
  /** Group directory changed (create/update/delete a group). */
  onGroupDirectoryChanged?: () => void;
  onBack?: () => void;
}

export function CourseDetailsContent({
  course, courseStudents, organizationId, activeTab, onTabChange, onEnrollStudent,
  onCourseDeleted, onCourseUpdated,
  onEnrollmentChanged, onStudentGroupingChanged, onStudentPopulationChanged, onGroupDirectoryChanged,
  onBack,
}: CourseDetailsContentProps) {
  const { isEnabled } = useOrgFeatures(organizationId);
  const [atlasSaving, setAtlasSaving] = useState(false);
  const isFrdoEnabled = isEnabled('frdo');
  const electronicLibraryEnabled = isCourseElectronicLibraryEnabled(course.landing_content);
  const tabGroups = getTabGroups(electronicLibraryEnabled);
  // useCourseDetails covers course-scoped enrollment mutations (bulk
  // enroll/unenroll/progress reset) — enrollment invalidations only.
  const h = useCourseDetails(course, courseStudents, organizationId, onCourseUpdated, onEnrollmentChanged, onCourseDeleted);

  const groupsCallbacks = {
    onEnrollmentChanged,
    onGroupingChanged: onStudentGroupingChanged,
    onStudentPopulationChanged,
    onGroupDirectoryChanged,
  };

  // Prefetch heavy chunks (course builder + preview) in the background as soon
  // as the course card mounts. By the time the user clicks "Конструктор" or
  // "Превью" the JS is already cached, so the tab opens almost instantly.
  useEffect(() => {
    const idle = (cb: () => void) => {
      if (typeof (window as any).requestIdleCallback === "function") {
        (window as any).requestIdleCallback(cb, { timeout: 1500 });
      } else {
        setTimeout(cb, 200);
      }
    };
    idle(() => { importCourseBuilder().catch(() => {}); });
    idle(() => { importCoursePreviewView().catch(() => {}); });
  }, []);

  const coverInputRef = useRef<HTMLInputElement>(null);
  const [isGeneratingCover, setIsGeneratingCover] = useState(false);

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    const ext = file.name.split(".").pop() || "jpg";
    const path = `covers/${course.id}/${Date.now()}.${ext}`;
    const t = toast.loading("Загружаем обложку…");
    try {
      const { error: upErr } = await supabase.storage.from("course-files").upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from("course-files").getPublicUrl(path);
      const { error: updErr } = await supabase.from("courses").update({ cover_image_url: pub.publicUrl }).eq("id", course.id);
      if (updErr) throw updErr;
      toast.success("Обложка обновлена", { id: t });
      onCourseUpdated?.();
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || "Не удалось загрузить обложку", { id: t });
    }
  };

  const handleGenerateCover = async () => {
    if (isGeneratingCover) return;
    setIsGeneratingCover(true);
    const t = toast.loading("Генерируем обложку с ИИ…");
    try {
      const { data, error } = await supabase.functions.invoke("generate-cover", { body: { courseId: course.id, type: "course" } });
      if (error) throw error;
      if (!data?.url) throw new Error("Не получили URL обложки");
      toast.success("Обложка сгенерирована", { id: t });
      onCourseUpdated?.();
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || "Не удалось сгенерировать обложку", { id: t });
    } finally {
      setIsGeneratingCover(false);
    }
  };

  const activeGroup = getGroupForTab(activeTab, tabGroups);

  const handleGroupClick = (group: GroupKey) => {
    if (group === "editor") {
      onTabChange("editor");
      return;
    }
    const g = tabGroups.find(x => x.key === group);
    if (!g || g.subTabs.length === 0) return;
    // If we're already in this group, do nothing; else jump to its first sub-tab
    if (activeGroup !== group) onTabChange(g.subTabs[0]);
  };

  const currentGroupDef = tabGroups.find(g => g.key === activeGroup);
  const showSubTabs = !!currentGroupDef && currentGroupDef.subTabs.length > 1;

  return (
    <>
      {/* Hero banner with course cover */}
      <div className="relative overflow-hidden rounded-2xl border border-border/40 mb-4">
        <div
          className="relative h-44 md:h-56 w-full"
          style={
            course.cover_image_url
              ? { backgroundImage: `url(${course.cover_image_url})`, backgroundSize: "cover", backgroundPosition: "center" }
              : undefined
          }
        >
          {!course.cover_image_url && (
            <div className="absolute inset-0 bg-gradient-to-br from-primary/30 via-accent/20 to-primary/40" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/40 to-black/20" />

          {onBack && (
            <button
              onClick={onBack}
              className="absolute top-4 left-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/15 backdrop-blur-md text-white text-sm font-medium hover:bg-white/25 transition-colors border border-white/20"
            >
              <ArrowLeft className="w-4 h-4" />
              Все курсы
            </button>
          )}

          <div className="absolute inset-x-0 bottom-0 p-5 md:p-6">
            <div className="flex items-end justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <h2 className="text-white text-2xl md:text-3xl font-semibold drop-shadow-md mb-2 truncate">{classifiedCourseTitle(course.title, course.id, course.source_course_id)}</h2>
                <div className="flex items-center gap-3 text-sm text-white/90 flex-wrap">
                  <span className={cn(
                    "px-2 py-1 rounded-full text-xs font-medium backdrop-blur-md border",
                    course.is_published ? "bg-sigma-green/30 text-white border-white/30" : "bg-white/15 text-white/90 border-white/20"
                  )}>
                    {course.is_published ? 'Опубликован' : 'Черновик'}
                  </span>
                  <div className="flex items-center gap-1">
                    <Users className="w-4 h-4" />
                    {h.isLoadingStats ? (
                      <span className="opacity-80">… учеников</span>
                    ) : h.statsErrorKind ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="opacity-80">Статистика недоступна</span>
                        <button
                          onClick={h.retryStats}
                          className="underline text-xs hover:opacity-100 opacity-90"
                          type="button"
                        >
                          Повторить
                        </button>
                      </span>
                    ) : (
                      <>{h.totalStudents} учеников</>
                    )}
                  </div>
                  <div className="flex items-center gap-1"><BookOpen className="w-4 h-4" />{course.lessonsCount == null ? "Количество уроков недоступно" : `${course.lessonsCount} уроков`}</div>
                </div>
              </div>
            </div>
          </div>

          <input ref={coverInputRef} type="file" accept="image/*" hidden onChange={handleCoverUpload} />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="absolute top-4 right-4 inline-flex items-center justify-center h-9 w-9 rounded-full bg-white/15 backdrop-blur-md text-white hover:bg-white/25 transition-colors border border-white/20"
                aria-label="Действия"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => coverInputRef.current?.click()}>
                <ImagePlus className="w-4 h-4 mr-2" />Изменить обложку
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleGenerateCover} disabled={isGeneratingCover}>
                <Wand2 className="w-4 h-4 mr-2" />{isGeneratingCover ? "Генерируем…" : "Сгенерировать с ИИ"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => h.setShowDeleteConfirm(true)}>
                <Trash2 className="w-4 h-4 mr-2" />Удалить курс
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {organizationId && activeTab !== "materials" && (
        <RequirePerm perm="courses.write">
          <CoursePracticeDisclosure organizationId={organizationId} courseId={course.id}
            title={course.title} sourceCourseId={course.source_course_id} />
        </RequirePerm>
      )}
      {/* Course-level navigation groups. The library is course-gated. */}
      <div className="mb-3 flex items-center justify-center">
        <div className="inline-flex items-center gap-1 bg-muted/60 backdrop-blur-sm rounded-xl p-1.5 border border-border/40 flex-wrap">
          {tabGroups.map(g => {
            const Icon = g.icon;
            const isActive = activeGroup === g.key;
            return (
              <button
                key={g.key}
                onClick={() => handleGroupClick(g.key)}
                aria-label={g.label}
                className={cn(
                  "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 whitespace-nowrap",
                  isActive
                    ? "bg-background text-primary shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/60"
                )}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {g.label}
                {g.beta && <Badge variant="secondary" className="rounded-full px-1.5 py-0 text-[10px]">Beta</Badge>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-tabs (only for groups that have sub-sections) — vertical for students, horizontal for others */}
      {showSubTabs && activeGroup !== "students" && (
        <div className="mb-4 flex items-center justify-center">
          <div className="inline-flex items-center gap-1 overflow-x-auto bg-background/60 rounded-lg p-1 border border-border/40">
            {currentGroupDef!.subTabs.map(st => {
              const meta = SUB_TAB_META[st];
              const Icon = meta.icon;
              const isActive = activeTab === st;
              return (
                <button
                  key={st}
                  onClick={() => onTabChange(st)}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all whitespace-nowrap",
                    isActive
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  )}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Content panel — split layout for students group, full-width for others */}
      {showSubTabs && activeGroup === "students" && (
        <div className="mb-2 px-6">
          <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4">
            <aside className="space-y-1.5">
              {currentGroupDef!.subTabs.map(st => {
                const meta = SUB_TAB_META[st];
                const Icon = meta.icon;
                const isActive = activeTab === st;
                return (
                  <button
                    key={st}
                    onClick={() => onTabChange(st)}
                    className={cn(
                      "w-full text-left flex items-start gap-3 px-3 py-3 rounded-xl transition-all border",
                      isActive
                        ? "bg-primary/10 border-primary/30 shadow-sm"
                        : "bg-card/40 border-border/40 hover:border-border hover:bg-card"
                    )}
                  >
                    <div className={cn(
                      "shrink-0 w-9 h-9 rounded-lg flex items-center justify-center transition-colors",
                      isActive ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"
                    )}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className={cn("text-sm font-medium leading-tight", isActive && "text-primary")}>{meta.label}</div>
                      {meta.description && (
                        <div className="text-[11px] text-muted-foreground leading-snug mt-0.5">{meta.description}</div>
                      )}
                    </div>
                  </button>
                );
              })}
            </aside>
            <div className="min-w-0">
              {activeTab === "students" && <StudentsSection h={h} organizationId={organizationId} courseTitle={course.title} />}
              {activeTab === "requests" && <EnrollmentRequestsTab courseId={course.id} defaultAccessDays={h.defaultAccessDays} onRefreshStudents={onEnrollmentChanged} />}
              {activeTab === "history" && (
                <Suspense fallback={<div className="flex justify-center py-8 text-sm text-muted-foreground">Загрузка истории…</div>}>
                  <EnrollmentHistory courseId={course.id} organizationId={organizationId || ""} courseName={course.title} />
                </Suspense>
              )}
              {activeTab === "tests" && <><ManagedRtnCourseManager courseId={course.id} organizationId={organizationId || ""} courseStudents={h.courseStudents} /><CourseTestReport courseId={course.id} courseName={course.title} organizationId={organizationId || ""} /></>}
              {activeTab === "groups" && <CourseGroupsTab courseId={course.id} organizationId={organizationId || ""} refreshCallbacks={groupsCallbacks} />}
              {activeTab === "achievements" && organizationId && <CourseAchievementsTab courseId={course.id} organizationId={organizationId} />}
              {activeTab === "reminders" && (
                <CourseRemindersTab courseId={course.id} organizationId={organizationId || ""}
                  retrainingPeriodMonths={h.retrainingPeriod}
                  reminderAdvanceDays={h.reminderAdvanceDays}
                  onPeriodChange={async (months) => { h.setRetrainingPeriod(months); await h.updateCourseSetting("retraining_period_months", months, months ? `Периодичность: ${months} мес.` : "Периодичность отключена"); }}
                  onAdvanceDaysChange={async (days) => { h.setReminderAdvanceDays(days); await h.updateCourseSetting("reminder_advance_days", days, `Напоминание за ${days} дней`); }}
                  notifyOnCompletion={h.notifyOnCompletion}
                  completionNotifyEmails={h.completionNotifyEmails}
                  onNotifyOnCompletionChange={async (v) => { h.setNotifyOnCompletion(v); await h.updateCourseSetting("notify_on_completion", v, v ? "Уведомления включены" : "Уведомления отключены"); }}
                  onCompletionNotifyEmailsChange={async (v) => { h.setCompletionNotifyEmails(v || null); try { const { error } = await supabase.from("courses").update({ completion_notify_emails: v || null } as any).eq("id", course.id); if (error) throw error; onCourseUpdated?.(); } catch (e) { console.error(e); } }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Content panel for non-students groups */}
      {!(showSubTabs && activeGroup === "students") && (
        <div className={cn("flex-1 min-w-0", activeTab === "editor" ? "" : "p-6")}>
          {activeTab === "students" && <StudentsSection h={h} organizationId={organizationId} courseTitle={course.title} />}
        {activeTab === "requests" && <EnrollmentRequestsTab courseId={course.id} defaultAccessDays={h.defaultAccessDays} onRefreshStudents={onEnrollmentChanged} />}
        {activeTab === "materials" && electronicLibraryEnabled && organizationId && (
          <div className="space-y-6">
            <CourseLibraryManager courseId={course.id} courseName={course.title} organizationId={organizationId} />
            <RequirePerm perm="courses.write">
              <details className="rounded-2xl border bg-muted/20 p-4">
                <summary className="cursor-pointer text-sm font-medium">Прочие файлы курса — прежний раздел</summary>
                <p className="mb-4 mt-2 text-xs text-muted-foreground">Старые материалы сохранены для совместимости. Новые ресурсы образовательной программы добавляйте выше.</p>
                <CourseDocumentsManager courseId={course.id} courseName={course.title} embedded={true} />
              </details>
            </RequirePerm>
          </div>
        )}
        {activeTab === "materials" && !electronicLibraryEnabled && (
          <CourseDocumentsManager courseId={course.id} courseName={course.title} embedded={true} />
        )}
        {activeTab === "history" && (
          <Suspense fallback={<div className="flex justify-center py-8 text-sm text-muted-foreground">Загрузка истории…</div>}>
            <EnrollmentHistory courseId={course.id} organizationId={organizationId || ""} courseName={course.title} />
          </Suspense>
        )}
        {activeTab === "tests" && <><ManagedRtnCourseManager courseId={course.id} organizationId={organizationId || ""} courseStudents={h.courseStudents} /><CourseTestReport courseId={course.id} courseName={course.title} organizationId={organizationId || ""} /></>}
        {activeTab === "landing" && (
          <div className="space-y-4">
            <div className="bg-gradient-to-r from-primary/10 to-accent/10 rounded-xl p-4 border border-primary/20 cursor-pointer hover:shadow-md transition-all" onClick={() => h.navigate(`/course/${course.id}/landing-editor`)}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3"><div className="p-2 rounded-lg bg-primary/20"><Globe className="w-5 h-5 text-primary" /></div><div><h4 className="font-semibold text-sm">Визуальный редактор</h4><p className="text-xs text-muted-foreground">Настройте продающую страницу курса</p></div></div>
                <Button variant="outline" size="sm" className="rounded-lg gap-2"><ExternalLink className="w-4 h-4" />Открыть редактор</Button>
              </div>
            </div>
            <CoursePageSettingsContent courseId={course.id} courseTitle={course.title} courseDescription={course.description || undefined} />
          </div>
        )}
        {activeTab === "settings" && (
          <CourseSettingsTabbed course={course} isFrdoEnabled={isFrdoEnabled} isSavingSettings={h.isSavingSettings || atlasSaving}
            appearance={<RequirePerm perm="courses.write">
              <CourseAtlasSettings course={course} organizationId={organizationId}
                busy={h.isSavingSettings || atlasSaving} onBusy={setAtlasSaving} onSaved={onCourseUpdated} />
            </RequirePerm>}
            courseStudents={h.courseStudents as any}
            skipVideoId={h.skipVideoId} onToggleSkipVideoId={h.handleToggleSkipVideoId}
            requireFinalTestPhoto={h.requireFinalTestPhoto} onToggleRequireFinalTestPhoto={h.handleToggleRequireFinalTestPhoto}
            sequentialLessons={h.sequentialLessons} onToggleSequentialLessons={h.handleToggleSequentialLessons}
            allowVideoSeek={h.allowVideoSeek} onToggleAllowVideoSeek={h.handleToggleAllowVideoSeek}
            copyProtection={h.copyProtection} onToggleCopyProtection={h.handleToggleCopyProtection}
            videoWatermark={h.videoWatermark} onToggleVideoWatermark={h.handleToggleVideoWatermark}
            externalCardUrl={h.externalCardUrl} setExternalCardUrl={h.setExternalCardUrl}
            onUpdateExternalCardUrl={h.handleUpdateExternalCardUrl}
            defaultAccessDays={h.defaultAccessDays} setDefaultAccessDays={h.setDefaultAccessDays}
            onUpdateDefaultAccessDays={h.handleUpdateDefaultAccessDays}
            requireEnrollmentApproval={h.requireEnrollmentApproval} onToggleRequireEnrollmentApproval={h.handleToggleRequireEnrollmentApproval}
            trainingForm={h.trainingForm} onUpdateTrainingForm={h.handleUpdateTrainingForm}
            frdoSettings={h.frdoSettings} onUpdateFrdoSettings={h.handleUpdateFrdoSettings}
            collectDocuments={h.collectDocuments} onToggleCollectDocuments={h.handleToggleCollectDocuments}
            requirePassport={h.requirePassport} onToggleRequirePassport={h.handleToggleRequirePassport}
            requireSnils={h.requireSnils} onToggleRequireSnils={h.handleToggleRequireSnils}
            requireEducationDocument={h.requireEducationDocument} onToggleRequireEducationDocument={h.handleToggleRequireEducationDocument}
            requireBirthCertificate={h.requireBirthCertificate} onToggleRequireBirthCertificate={h.handleToggleRequireBirthCertificate}
          />
        )}
        {activeTab === "reminders" && (
          <CourseRemindersTab courseId={course.id} organizationId={organizationId || ""}
            retrainingPeriodMonths={h.retrainingPeriod}
            reminderAdvanceDays={h.reminderAdvanceDays}
            onPeriodChange={async (months) => { h.setRetrainingPeriod(months); await h.updateCourseSetting("retraining_period_months", months, months ? `Периодичность: ${months} мес.` : "Периодичность отключена"); }}
            onAdvanceDaysChange={async (days) => { h.setReminderAdvanceDays(days); await h.updateCourseSetting("reminder_advance_days", days, `Напоминание за ${days} дней`); }}
            notifyOnCompletion={h.notifyOnCompletion}
            completionNotifyEmails={h.completionNotifyEmails}
            onNotifyOnCompletionChange={async (v) => { h.setNotifyOnCompletion(v); await h.updateCourseSetting("notify_on_completion", v, v ? "Уведомления включены" : "Уведомления отключены"); }}
            onCompletionNotifyEmailsChange={async (v) => { h.setCompletionNotifyEmails(v || null); try { const { error } = await supabase.from("courses").update({ completion_notify_emails: v || null } as any).eq("id", course.id); if (error) throw error; onCourseUpdated?.(); } catch (e) { console.error(e); } }}
          />
        )}
        {activeTab === "groups" && <CourseGroupsTab courseId={course.id} organizationId={organizationId || ""} refreshCallbacks={groupsCallbacks} />}
        {activeTab === "achievements" && organizationId && <CourseAchievementsTab courseId={course.id} organizationId={organizationId} />}
        {activeTab === "editor" && <Suspense fallback={<div className="flex items-center justify-center py-16"><SigmaSpinner size="lg" /></div>}><CourseBuilder embedded embeddedCourseId={course.id} onExitEditor={() => onTabChange("students")} /></Suspense>}
        {activeTab === "preview" && <Suspense fallback={<div className="flex items-center justify-center py-16"><SigmaSpinner size="lg" /></div>}><CoursePreviewView courseId={course.id} embedded onNavigateToEditor={() => onTabChange("editor")} /></Suspense>}
        </div>
      )}

      {/* Reset Progress */}
      <AlertDialog open={!!h.resetConfirmStudent} onOpenChange={(open) => !open && h.setResetConfirmStudent(null)}>
        <AlertDialogContent className="rounded-2xl"><AlertDialogHeader><AlertDialogTitle>Сбросить прогресс?</AlertDialogTitle><AlertDialogDescription>Учебный прогресс ученика "{h.resetConfirmStudent?.name}" будет сброшен, ручной зачёт отменён. История тестов, результаты и использованные попытки сохранятся. Лимиты попыток не сбрасываются.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel className="rounded-xl" disabled={h.isResetting}>Отмена</AlertDialogCancel><AlertDialogAction className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => h.resetConfirmStudent && h.handleResetProgress(h.resetConfirmStudent)} disabled={h.isResetting}>{h.isResetting ? <><SigmaSpinner size="sm" className="mr-2" />Сброс...</> : <><RotateCcw className="w-4 h-4 mr-2" />Сбросить</>}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>

      {/* Delete Course */}
      <AlertDialog open={h.showDeleteConfirm} onOpenChange={h.setShowDeleteConfirm}>
        <AlertDialogContent className="rounded-2xl"><AlertDialogHeader><AlertDialogTitle>Удалить курс?</AlertDialogTitle><AlertDialogDescription>Курс "{course.title}" и все связанные данные будут удалены безвозвратно.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel className="rounded-xl" disabled={h.isDeleting}>Отмена</AlertDialogCancel><AlertDialogAction className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={h.handleDeleteCourse} disabled={h.isDeleting}>{h.isDeleting ? <><SigmaSpinner size="sm" className="mr-2" />Удаление...</> : <><Trash2 className="w-4 h-4 mr-2" />Удалить</>}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function StudentsSection({ h, organizationId, courseTitle }: {
  h: ReturnType<typeof useCourseDetails>;
  organizationId: string | null;
  courseTitle: string;
}) {
  const courseStudents = h.courseStudents;
  const total = h.totalFilteredStudents;
  const remaining = Math.max(0, total - courseStudents.length);
  const nextChunk = Math.min(10, remaining);
  const [detailsStudent, setDetailsStudent] = useState<CourseStudentPageRow | null>(null);


  const availableRemaining = Math.max(0, h.availableTotalFiltered - h.availableStudents.length);
  const availableNextChunk = Math.min(20, availableRemaining);

  const errorLabel = (kind: string | null) =>
    kind === "permission" ? "Недостаточно прав для просмотра списка."
    : kind === "unauthorized" ? "Сессия истекла — войдите заново."
    : kind === "network" ? "Проблема с сетью или прокси."
    : "Не удалось загрузить данные.";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Ученики курса</h3>
        <Popover open={h.enrollPopoverOpen} onOpenChange={h.setEnrollPopoverOpen}>
          <PopoverTrigger asChild><Button className="btn-gradient rounded-xl gap-2"><Plus className="w-4 h-4" />Зачислить ученика</Button></PopoverTrigger>
          <PopoverContent className="w-80 p-0" align="end">
            <div className="p-3 border-b border-border"><div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" /><Input placeholder="Поиск учеников..." value={h.enrollSearchQuery} onChange={(e) => h.setEnrollSearchQuery(e.target.value)} className="pl-9 rounded-lg" /></div></div>
            <ScrollArea className="h-64">
              {h.isLoadingAvailable && h.availableStudents.length === 0 ? (
                <div className="flex items-center justify-center py-8"><SigmaSpinner /></div>
              ) : h.availableErrorKind ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground px-4">
                  <span>{errorLabel(h.availableErrorKind)}</span>
                  <Button variant="ghost" size="sm" onClick={h.retryAvailable}>Повторить</Button>
                </div>
              ) : h.availableStudents.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground text-sm">Нет доступных учеников</div>
              ) : (
                <div className="p-2 space-y-1">
                  {h.availableStudents.map(s => {
                    const checked = h.selectedToEnroll.has(s.user_id);
                    return (
                      <div
                        key={s.user_id}
                        role="button"
                        tabIndex={0}
                        className="flex items-center gap-3 p-2 rounded-lg hover:bg-secondary/50 cursor-pointer transition-colors"
                        onClick={() => h.toggleStudentToEnroll(s.user_id)}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); h.toggleStudentToEnroll(s.user_id); } }}
                      >
                        {/* Checkbox is presentational — the row owns the toggle so
                            clicking anywhere (checkbox or row) fires exactly one
                            toggle. Stop pointer propagation just in case. */}
                        <Checkbox
                          checked={checked}
                          onClick={(e) => e.stopPropagation()}
                          onCheckedChange={() => h.toggleStudentToEnroll(s.user_id)}
                          tabIndex={-1}
                        />
                        <div className="flex-1 min-w-0"><div className="font-medium text-sm truncate">{s.name}</div><div className="text-xs text-muted-foreground truncate">{s.email}</div></div>
                      </div>
                    );
                  })}
                  <div className="pt-1 text-[11px] text-muted-foreground text-center">
                    Показано {h.availableStudents.length} из {h.availableTotalFiltered}
                  </div>
                  {h.nextAvailablePageErrorKind && (
                    <div className="flex flex-col items-center gap-1 pt-1 text-xs text-muted-foreground">
                      <span>{errorLabel(h.nextAvailablePageErrorKind)}</span>
                      <Button variant="ghost" size="sm" onClick={h.retryNextAvailablePage}>Повторить</Button>
                    </div>
                  )}
                  {availableRemaining > 0 && !h.nextAvailablePageErrorKind && (
                    <Button variant="ghost" size="sm" className="w-full rounded-lg text-xs text-muted-foreground" onClick={h.loadMoreAvailable} disabled={h.isLoadingAvailable}>
                      {h.isLoadingAvailable ? "Загрузка..." : `Показать ещё ${availableNextChunk}`}
                    </Button>
                  )}
                </div>
              )}
            </ScrollArea>
            {h.selectedToEnroll.size > 0 && <div className="p-3 border-t border-border"><Button className="w-full btn-gradient rounded-lg gap-2" onClick={h.handleEnrollSelected} disabled={h.isEnrolling}>{h.isEnrolling ? <><SigmaSpinner size="sm" />Зачисление...</> : <><UserPlus className="w-4 h-4" />Зачислить ({h.selectedToEnroll.size})</>}</Button></div>}
          </PopoverContent>
        </Popover>
      </div>

      {/* Course-wide stats — driven exclusively by get_course_students_stats,
          independent from the search query and status filter. */}
      {h.isLoadingStats ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {[0,1,2,3].map(i => (
            <div key={i} className="h-16 rounded-xl bg-secondary/40 animate-pulse" />
          ))}
        </div>
      ) : h.statsErrorKind ? (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-secondary/40 border border-border/40 text-sm text-muted-foreground">
          <span>Статистика недоступна: {errorLabel(h.statsErrorKind).toLowerCase()}</span>
          <Button variant="outline" size="sm" onClick={h.retryStats}>Повторить</Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <div className="p-3 rounded-xl bg-secondary/40 border border-border/40">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Всего</div>
            <div className="text-xl font-semibold">{h.totalStudents}</div>
          </div>
          <div className="p-3 rounded-xl bg-secondary/40 border border-border/40">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Активных</div>
            <div className="text-xl font-semibold">{h.activeStudents}</div>
          </div>
          <div className="p-3 rounded-xl bg-secondary/40 border border-border/40">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Завершили</div>
            <div className="text-xl font-semibold">{h.completedStudents}</div>
          </div>
          <div className="p-3 rounded-xl bg-secondary/40 border border-border/40">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Средний прогресс</div>
            <div className="text-xl font-semibold">{h.avgProgress}%</div>
          </div>
        </div>
      )}


      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Поиск по имени, email или логину..."
            value={h.studentsSearchQuery}
            onChange={(e) => h.setStudentsSearchQuery(e.target.value)}
            className="pl-9 rounded-lg"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-secondary/50 text-xs">
          {(["all", "active", "completed"] as const).map((k) => (
            <button
              key={k}
              onClick={() => h.setStudentsStatusFilter(k)}
              className={cn(
                "px-3 py-1.5 rounded-md transition-colors",
                h.studentsStatusFilter === k ? "bg-background shadow-sm font-medium" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {k === "all" ? "Все" : k === "active" ? "Активные" : "Завершившие"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-secondary/50 text-xs">
          {(["all", "passed", "failed", "not_started"] as const).map((k) => (
            <button
              key={k}
              onClick={() => h.setStudentsResultFilter(k)}
              className={cn(
                "px-3 py-1.5 rounded-md transition-colors",
                h.studentsResultFilter === k ? "bg-background shadow-sm font-medium" : "text-muted-foreground hover:text-foreground"
              )}
              title="Фильтр по результатам тестов"
            >
              {k === "all" ? "Все результаты" : k === "passed" ? "Сдали" : k === "failed" ? "Не сдали" : "Не проходили"}
            </button>
          ))}
        </div>
      </div>

      {h.isLoadingStudents && courseStudents.length === 0 ? (
        <div className="flex items-center justify-center py-12"><SigmaSpinner /></div>
      ) : h.studentsErrorKind ? (
        <div className="flex flex-col items-center gap-3 py-12 text-muted-foreground">
          <span>{errorLabel(h.studentsErrorKind)}</span>
          <Button variant="outline" size="sm" onClick={h.retryStudents}>Повторить</Button>
        </div>
      ) : courseStudents.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground"><Users className="w-12 h-12 mx-auto mb-4 opacity-50" /><p>{h.studentsSearchQuery || h.studentsStatusFilter !== "all" || h.studentsResultFilter !== "all" ? "Никто не найден по заданным фильтрам" : "Нет зачисленных учеников"}</p></div>
      ) : (
        <>
          <div className="space-y-2">{courseStudents.map((s: any) => (
            <CourseStudentRow key={s.enrollment_id || s.id} student={s} onOpenDetails={setDetailsStudent} onResetProgress={h.setResetConfirmStudent}
              organizationId={organizationId} courseTitle={courseTitle} onAssignmentCancelled={h.refreshStudents} />
          ))}</div>
          <div className="flex flex-col items-center gap-2 pt-2">
            <div className="text-xs text-muted-foreground">Показано {courseStudents.length} из {total}</div>
            {h.nextStudentsPageErrorKind ? (
              <div className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
                <span>{errorLabel(h.nextStudentsPageErrorKind)}</span>
                <Button variant="outline" size="sm" onClick={h.retryNextStudentsPage}>Повторить</Button>
              </div>
            ) : remaining > 0 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={h.loadMoreStudents}
                disabled={h.isFetchingMoreStudents}
              >
                {h.isFetchingMoreStudents ? "Загрузка..." : `Показать ещё ${nextChunk}`}
              </Button>
            ) : null}
          </div>
        </>
      )}
      <CourseStudentTestDetailsDialog student={detailsStudent} onClose={() => setDetailsStudent(null)} />
    </div>
  );
}

function toneClass(tone: "success" | "danger" | "neutral" | "muted"): string {
  switch (tone) {
    case "success": return "bg-sigma-green/10 text-sigma-green border-sigma-green/20";
    case "danger":  return "bg-destructive/10 text-destructive border-destructive/20";
    case "neutral": return "bg-secondary text-foreground border-border";
    case "muted":
    default:        return "bg-muted text-muted-foreground border-transparent";
  }
}

function CourseStudentRow({
  student, onOpenDetails, onResetProgress, organizationId, courseTitle, onAssignmentCancelled,
}: {
  student: CourseStudentPageRow;
  onOpenDetails: (s: CourseStudentPageRow) => void;
  onResetProgress: (s: CourseStudentPageRow) => void;
  organizationId: string | null;
  courseTitle: string;
  onAssignmentCancelled: () => void;
}) {
  const badge = formatCourseTestResult(student);
  const progressPct = Math.min(student.progress ?? 0, 100);
  const isClickable = student.tests_total > 0 && student.tests_attempted > 0;
  return (
    <div className="flex items-center justify-between p-4 bg-secondary/50 rounded-xl gap-3">
      <div className="min-w-0 flex-1">
        <div className="font-medium truncate">{student.name}</div>
        <div className="text-sm text-muted-foreground truncate">{student.email}</div>
        <div className="text-xs text-muted-foreground mt-1">
          {progressPct >= 100
            ? "Курс завершён"
            : `Пройдено ${Math.round(progressPct)}% курса`}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {organizationId && student.enrollment_id && <CancelCourseAssignmentButton
          enrollmentId={student.enrollment_id} organizationId={organizationId} courseTitle={courseTitle} studentName={student.name}
          progress={student.progress} timeSpent={student.time_spent || 0} status={student.status} completedAt={student.completed_at}
          hasTestAttempts={student.tests_attempted > 0} onCancelled={onAssignmentCancelled}
        />}
        <button
          type="button"
          disabled={!isClickable}
          onClick={() => isClickable && onOpenDetails(student)}
          className={cn(
            "text-right rounded-lg px-3 py-2 border transition-colors",
            toneClass(badge.tone),
            isClickable ? "hover:brightness-95 cursor-pointer" : "cursor-default"
          )}
          title={isClickable ? "Показать подробности" : undefined}
        >
          <div className="text-sm font-semibold whitespace-nowrap">{badge.title}</div>
          {badge.subtitle && (
            <div className="text-[11px] opacity-80 whitespace-nowrap">{badge.subtitle}</div>
          )}
        </button>
        <span className={`px-2 py-1 rounded-full text-xs ${student.status === 'completed' ? 'bg-sigma-green/10 text-sigma-green' : 'bg-primary/10 text-primary'}`}>
          {student.status === 'completed' ? 'Завершил' : 'Активный'}
        </span>
        {student.progress > 0 && student.enrollment_id && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-destructive"
            onClick={() => onResetProgress(student)}
            title="Сбросить прогресс"
          >
            <RotateCcw className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

function CourseStudentTestDetailsDialog({
  student, onClose,
}: { student: CourseStudentPageRow | null; onClose: () => void }) {
  const details: TestResultDetail[] = student?.test_details ?? [];
  return (
    <Dialog open={!!student} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="rounded-2xl max-w-lg">
        <DialogHeader>
          <DialogTitle>Результаты тестирования</DialogTitle>
          <DialogDescription>{student?.name}</DialogDescription>
        </DialogHeader>
        {details.length === 0 ? (
          <div className="py-6 text-sm text-muted-foreground text-center">Нет данных о попытках.</div>
        ) : (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto">
            {details.map((d) => {
              const percent = safePercent(d.score, d.max_score, d.percent);
              return (
                <div key={d.lesson_id} className="rounded-xl border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-medium text-sm truncate">{d.lesson_title || "Тест"}</div>
                    <span className={cn(
                      "text-[11px] px-2 py-0.5 rounded-full border whitespace-nowrap",
                      d.passed ? "bg-sigma-green/10 text-sigma-green border-sigma-green/20"
                               : "bg-destructive/10 text-destructive border-destructive/20"
                    )}>
                      {d.manual_credited_at ? "Зачтено организацией" : d.passed ? "Сдан" : "Не сдан"}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <div>{d.manual_credited_at ? "Последняя онлайн-попытка: " : "Баллы: "}<span className="text-foreground font-medium">{d.score != null && d.max_score != null ? `${d.score} из ${d.max_score}` : "—"}</span></div>
                    <div>Результат: <span className="text-foreground font-medium">{percent != null ? `${percent}%` : "—"}</span></div>
                    <div>Проходной балл: <span className="text-foreground font-medium">{d.passing_score}%</span></div>
                    <div>Завершено попыток: <span className="text-foreground font-medium">{d.attempts_used}{d.max_attempts ? ` из ${d.max_attempts}` : ""}</span></div>
                    {d.manual_credited_at && <div className="col-span-2">Очный зачёт: <span className="text-foreground font-medium">{new Date(d.manual_credited_at).toLocaleString("ru-RU")}</span></div>}
                    <div className="col-span-2">Дата онлайн-попытки: <span className="text-foreground font-medium">{d.completed_at ? new Date(d.completed_at).toLocaleString("ru-RU") : "—"}</span></div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
