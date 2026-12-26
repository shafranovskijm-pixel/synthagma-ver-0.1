import { ArrowRight, BookOpen, CheckCircle2, Clock, FileText } from "lucide-react";
import { WorkspaceHero } from "@/components/workspace/WorkspaceHero";
import type { StudentCourse } from "@/hooks/useStudentDashboard";
import { classifiedCourseTitle } from "@/lib/courseClassification";
import { proxiedAssetUrl } from "@/utils/proxyFetch";

interface StudentTodayProps {
  courses: readonly StudentCourse[];
  onCourseClick: (courseId: string, isEnrolled: boolean) => void;
  workspaceKey: string;
  isVideoIdentified: boolean;
  canContinue: boolean;
  onDocuments?: () => void;
  orgName?: string | null;
  orgDescription?: string | null;
  logoUrl?: string | null;
  coverUrl?: string | null;
  coverPosition?: string;
  totalProgress?: number;
  totalTimeSpent?: number;
  totalCompletedLessons?: number;
  formatTime?: (seconds: number) => string;
}

const validPercent = (value?: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;

const hasLessonCount = (course: StudentCourse) =>
  Number.isSafeInteger(course.totalLessons) && course.totalLessons > 0 &&
  Number.isSafeInteger(course.completedLessons) && course.completedLessons >= 0 &&
  course.completedLessons <= course.totalLessons;

const started = (course: StudentCourse) =>
  (validPercent(course.progress) && course.progress > 0) ||
  (hasLessonCount(course) && course.completedLessons > 0);

// The dashboard has no last-visited timestamp, current lesson or lesson order.
// Keep catalogue order within each priority. Never infer a lesson from a count.
function pickCourse(courses: readonly StudentCourse[]) {
  const assigned = courses.filter(course => course.id && course.title?.trim() &&
    (course.status === "in_progress" || course.status === "completed"));
  const active = assigned.filter(course => course.status === "in_progress");
  return active.find(started) ?? active[0] ?? assigned[0];
}

function CourseProgress({ course }: { course: StudentCourse }) {
  // Library-only cards can have neither lesson counts nor progress.
  const counted = hasLessonCount(course);
  const measured = validPercent(course.progress) && (course.progress > 0 || counted);
  const label = [
    counted && ("Пройдено уроков " + course.completedLessons + " из " + course.totalLessons),
    measured && Math.round(course.progress) + "%",
  ].filter(Boolean).join(" · ");
  if (!label) return null;
  return (
    <div className="mb-2 w-[350px] max-w-full">
      {measured && (
        <div role="progressbar" aria-label="Прогресс по курсу" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={course.progress} className="mb-2 h-1 overflow-hidden rounded-full bg-white/20">
          <div className="h-full rounded-full bg-[#56f1fc]" style={{ width: course.progress + "%" }} />
        </div>
      )}
      <span className="block text-xs leading-relaxed text-slate-200">{label}</span>
    </div>
  );
}

export function StudentToday({
  courses, onCourseClick, workspaceKey, isVideoIdentified, canContinue, onDocuments,
  orgName, orgDescription, logoUrl, coverUrl, coverPosition,
  totalProgress, totalTimeSpent, totalCompletedLessons, formatTime,
}: StudentTodayProps) {
  const course = pickCourse(courses);
  // Identity and enrollment are independent. The learning route validates the actual grant.
  const identityNotice = course?.skip_video_identification === false && !isVideoIdentified;
  const completed = course?.status === "completed";
  const title = course ? classifiedCourseTitle(course.title, course.id, course.source_course_id) : orgName || "Учебный центр";
  const action = completed ? "Открыть курс"
    : !course || !hasLessonCount(course) ? "Открыть курс" : started(course) ? "Продолжить" : "Начать курс";
  const eyebrow = !course ? "Обучение" : completed ? "Курс завершён" : started(course) ? "В процессе" : "Назначенный курс";
  const description = !course ? orgDescription || undefined : undefined;
  const showAverage = courses.length > 1 && validPercent(totalProgress);
  const showTime = formatTime && totalTimeSpent != null && Number.isFinite(totalTimeSpent) && totalTimeSpent > 0;
  const showLessons = totalCompletedLessons != null && Number.isSafeInteger(totalCompletedLessons)
    && totalCompletedLessons > 0 && (courses.length > 1 || !course || !hasLessonCount(course));

  return (
    <section aria-labelledby="student-today-title" className="min-w-0 space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="student-today-title" className="font-display text-[34px] font-medium leading-tight tracking-[-.035em] sm:text-[48px]">
          Моё обучение
        </h1>
        {onDocuments && (
          <button type="button" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium hover:underline" onClick={onDocuments}>
            <FileText aria-hidden className="size-4" /> Мои документы
            {identityNotice && <span className="size-2 rounded-full bg-amber-500" role="img" aria-label="Идентификация пока не подтверждена" />}
            <ArrowRight aria-hidden className="size-4" />
          </button>
        )}
      </div>
      <WorkspaceHero workspaceKey={workspaceKey} coverUrl={coverUrl} coverPosition={coverPosition}
        eyebrow={eyebrow} title={title} description={description}>
        {course && (
          <div className="min-w-0 max-w-full space-y-5">
            <CourseProgress course={course} />
            {canContinue && (
              <button type="button" data-hero-action onClick={() => onCourseClick(course.id, true)}>
                {action} <ArrowRight aria-hidden className="size-4" />
              </button>
            )}
          </div>
        )}
      </WorkspaceHero>

      {(logoUrl || (course && (orgName || orgDescription)) || showTime || showLessons || showAverage) && (
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 text-xs text-muted-foreground sm:text-sm">
          {(logoUrl || (course && (orgName || orgDescription))) && (
            <div className="flex min-w-0 items-center gap-3">
              {logoUrl && <img src={proxiedAssetUrl(logoUrl)} alt="" className="size-10 shrink-0 rounded-lg bg-white object-contain p-1" />}
              {course && <div className="min-w-0 break-words">
                {orgName && <span className="block font-medium text-foreground">{orgName}</span>}
                {orgDescription && <span className="line-clamp-2">{orgDescription}</span>}
              </div>}
            </div>
          )}
          {(showTime || showLessons || showAverage) && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2" role="group" aria-label="Итого по курсам">
              {showAverage && <span className="inline-flex items-center gap-1.5"><BookOpen aria-hidden className="size-4" />Средний прогресс {totalProgress}%</span>}
              {showLessons && <span className="inline-flex items-center gap-1.5"><CheckCircle2 aria-hidden className="size-4" />Пройдено уроков {totalCompletedLessons}</span>}
              {showTime && <span className="inline-flex items-center gap-1.5"><Clock aria-hidden className="size-4" />{formatTime(totalTimeSpent)}</span>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
