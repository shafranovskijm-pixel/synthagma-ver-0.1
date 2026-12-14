import { deleteUnusedCourses } from "./courseDeletion";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { fetchUserRolesBatched } from "@/utils/fetchUserRolesBatched";
import type { Course, CourseCategory, Enrollment } from "@/types";

// ============= Courses API =============

export type CourseCreationErrorCode =
  | "invalid_input"
  | "plan_limit"
  | "invalid_category"
  | "permission_denied"
  | "network"
  | "unknown";

export class CourseCreationError extends Error {
  readonly code: CourseCreationErrorCode;

  constructor(code: CourseCreationErrorCode, message: string) {
    super(message);
    this.name = "CourseCreationError";
    this.code = code;
  }
}

export function normalizeNullableCourseId(value?: string | null): string | null {
  const normalized = value?.trim();
  const placeholder = normalized?.toLowerCase();
  if (!normalized || placeholder === "none" || placeholder === "__none__") {
    return null;
  }
  return normalized;
}

function courseCreationErrorCode(error: unknown): CourseCreationErrorCode {
  const record = (error && typeof error === "object")
    ? error as Record<string, unknown>
    : {};
  const code = String(record.code ?? "");
  const hasStatus = record.status !== undefined || record.statusCode !== undefined;
  const status = Number(record.status ?? record.statusCode ?? 0);
  const message = `${record.message ?? ""} ${record.details ?? ""} ${record.hint ?? ""}`.toLowerCase();

  if (/course.*limit|max(?:imum)?.*course|лимит.*курс/.test(message)) return "plan_limit";
  if (code === "23503" || /category_id|course_categories/.test(message)) return "invalid_category";
  if (code === "42501" || code === "PGRST301" || /row-level security|permission denied|not authorized/.test(message)) {
    return "permission_denied";
  }
  if ((hasStatus && (status === 0 || status >= 500)) || /fetch failed|network|timeout|connection/.test(message)) {
    return "network";
  }
  return "unknown";
}

export function toCourseCreationError(error: unknown): CourseCreationError {
  if (error instanceof CourseCreationError) return error;
  const code = courseCreationErrorCode(error);
  const messages: Record<CourseCreationErrorCode, string> = {
    invalid_input: "Заполните название курса и повторите попытку",
    plan_limit: "Достигнут лимит курсов тарифа. Удалите ненужный курс или смените тариф",
    invalid_category: "Выбранная категория недоступна. Выберите другую категорию",
    permission_denied: "Недостаточно прав для создания курса",
    network: "Не удалось связаться с сервером. Проверьте интернет и повторите попытку",
    unknown: "Не удалось создать курс. Повторите попытку",
  };
  return new CourseCreationError(code, messages[code]);
}

export function courseCreationErrorMessage(error: unknown): string {
  return toCourseCreationError(error).message;
}

export async function fetchCourses(organizationId: string): Promise<Course[]> {
  const { data: coursesData, error } = await supabase
    .from("courses")
    .select("id, source_course_id, title, description, is_published, created_at, updated_at, organization_id, system_key, category_id, duration, skip_video_identification, require_final_test_photo, sequential_lessons, allow_video_seek, training_form, notify_on_completion, completion_notify_emails, cover_image_url, catalog_order, price, hidden_from_catalog")
    .eq("organization_id", organizationId)
    .order("catalog_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching courses:", error);
    throw error;
  }

  if (!coursesData || coursesData.length === 0) return [];

  return coursesData.map((course) => ({
    id: course.id,
    source_course_id: course.source_course_id ?? null,
    title: course.title,
    description: course.description,
    is_published: course.is_published,
    created_at: course.created_at,
    updated_at: course.updated_at,
    organization_id: course.organization_id,
    system_key: course.system_key,
    category_id: course.category_id,
    duration: course.duration,
    lessonsCount: 0,
    studentsCount: 0,
    skip_video_identification: course.skip_video_identification ?? false,
    require_final_test_photo: course.require_final_test_photo === true,
    sequential_lessons: course.sequential_lessons ?? false,
    allow_video_seek: course.allow_video_seek ?? true,
    training_form: course.training_form ?? "Очная",
    notify_on_completion: course.notify_on_completion ?? false,
    completion_notify_emails: course.completion_notify_emails ?? null,
    cover_image_url: course.cover_image_url ?? null,
    catalog_order: course.catalog_order ?? 0,
    price: course.price ?? 0,
    hidden_from_catalog: course.hidden_from_catalog ?? false,
  }));
}

// Phase 4B.1.b: fetchCourseLessonCounts / fetchCourseStudentCounts removed.
// Per-course counts now come from the SECURITY DEFINER RPC
// get_organization_course_overview via src/api/organizationSummary.ts,
// which returns both counts in a single round-trip.

export async function fetchCourse(courseId: string): Promise<Course | null> {
  const { data, error } = await supabase
    .from("courses")
    .select(`*, lessons(count)`)
    .eq("id", courseId)
    .single();

  if (error) {
    console.error("Error fetching course:", error);
    return null;
  }

  return {
    ...data,
    lessonsCount: data.lessons?.[0]?.count || 0
  } as Course;
}

export async function createCourse(
  organizationId: string,
  title: string,
  description?: string,
  categoryId?: string
): Promise<Course> {
  const normalizedOrganizationId = organizationId.trim();
  const normalizedTitle = title.trim();
  if (!normalizedOrganizationId || !normalizedTitle) {
    throw new CourseCreationError("invalid_input", "Заполните название курса и повторите попытку");
  }

  const { data, error } = await supabase
    .from("courses")
    .insert({
      organization_id: normalizedOrganizationId,
      title: normalizedTitle,
      description: description?.trim() || null,
      category_id: normalizeNullableCourseId(categoryId),
      is_published: false
    })
    .select()
    .single();

  if (error) {
    const safeError = toCourseCreationError(error);
    console.error("Error creating course:", safeError.code);
    throw safeError;
  }

  if (!data) throw toCourseCreationError(null);
  return data as Course;
}

export async function updateCourse(courseId: string, updates: Partial<Course>): Promise<boolean> {
  const { error } = await supabase
    .from("courses")
    .update(updates)
    .eq("id", courseId);

  if (error) {
    console.error("Error updating course:", error);
    return false;
  }

  return true;
}

export async function deleteCourse(courseId: string): Promise<boolean> {
  try { await deleteUnusedCourses([courseId]); return true; }
  catch { return false; }
}

export async function publishCourse(courseId: string, isPublished: boolean): Promise<boolean> {
  const { data, error } = await supabase
    .from("courses")
    .update({ is_published: isPublished })
    .eq("id", courseId)
    .select("is_published")
    .maybeSingle();

  // An UPDATE without a matching/RLS-visible row may complete without a
  // PostgREST error. Treat the operation as successful only when the server
  // returns the requested persisted value, so callers never show an
  // optimistic publication state that was not actually saved.
  return !error && data?.is_published === isPublished;
}

// A local draft can inherit reviewed teaching documents, never an order or
// practice marks. Do not opt other tenants or transferred courses into this pilot.
const practiceOwner = "cdd87239-1b04-47c9-8cd6-7ad57af4c54b";
const practiceHeader = "id,course_id,name,type,sort_order,file_url,library_document_id,library_category,module_id,visible_to_students,allow_download,updated_at";
const practiceBody = `${practiceHeader},description` as const;
type PracticeHeader = Omit<Tables<"course_documents">, "description" | "created_at">;

function isLocalPractice(d: PracticeHeader, course: string, type: string) {
  return !!d.id && d.course_id === course && d.type === type &&
    d.visible_to_students === true && d.allow_download === false && d.file_url === null &&
    d.library_document_id === null && d.library_category === null && d.module_id === null;
}

type DraftPracticeDocument = {
  name: string;
  type: string;
  description: string;
  visible_to_students: true;
  allow_download: false;
  sort_order: number;
};
export class CourseCopyError extends Error {
  constructor(readonly draftCreated: boolean, message: string) { super(message); }
}

export class PracticeCopyError extends CourseCopyError {
  constructor(draftCreated: boolean) {
    super(draftCreated, draftCreated
      ? "Черновик создан, но перенос тренажёра не подтверждён. Проверьте черновик перед публикацией."
      : "Не удалось проверить тренажёр исходного курса. Копия не создана.");
  }
}

async function prepareDraftPractice(course: {
  id: string; title: string; source_course_id: string | null;
}): Promise<{origin: string; documents: DraftPracticeDocument[]; warning: string; checkReturnedBody: boolean} | null> {
  const { classifiedCourseOrigin } = await import("@/lib/courseClassification");
  const origin = classifiedCourseOrigin(course.title, course.id, course.source_course_id);
  if (!origin) return null;
  const { releaseIndex } = await import("@/lib/practiceReleaseIndex");
  const expected = releaseIndex.filter(r => r.course === origin);
  if (!expected.length) return null;

  const { WORKBOOK_TYPE, availableWorkbooks, readWorkbook } = await import("@/lib/practiceWorkbook");
  const scoped = <Columns extends string>(columns: Columns) => supabase.from("course_documents").select(columns)
    .eq("course_id", course.id).eq("type", WORKBOOK_TYPE).eq("visible_to_students", true)
    .eq("allow_download", false).is("file_url", null).is("library_document_id", null)
    .is("library_category", null).is("module_id", null);
  const resolve = (rows: PracticeHeader[]) => availableWorkbooks(course.id,
    rows.map(d => ({...d,documentType:d.type})), course.title, course.source_course_id);
  const direct = course.id.toLowerCase() === origin;
  // Match the learner's full set of visible names before applying the stricter
  // copy policy. Otherwise an ineligible namesake could silently resolve a
  // conflict and reactivate an area that the learner cannot open.
  const copyHeaders = async () => {
    const {data, error, count} = await supabase.from("course_documents").select(practiceHeader, {count:"exact"})
      .eq("course_id", course.id).eq("type", WORKBOOK_TYPE).eq("visible_to_students", true)
      .is("file_url", null).is("library_document_id", null).is("library_category", null);
    if (error || !data || data.length !== count) throw new PracticeCopyError(false);
    return data;
  };
  const selectEligible = (rows: PracticeHeader[]) => {
    const allowed = new Set(rows.filter(d => isLocalPractice(d, course.id, WORKBOOK_TYPE)).map(d => d.id));
    return resolve(rows).filter(r => allowed.has(r.document))
      .map(r => r.readingDocument && !allowed.has(r.readingDocument) ? {...r, readingDocument:undefined} : r);
  };
  // Direct, single-edition originals keep their one scoped read. Read only
  // metadata to identify current areas in copies and multi-edition packs.
  let selected: PracticeHeader[] | undefined;
  let releases: ReturnType<typeof availableWorkbooks> = [];
  if (!direct || expected.some(r => "supersedes" in r)) {
    const {data, error} = direct ? await scoped(practiceHeader) : {data:await copyHeaders(), error:null};
    if (error || !data) throw new PracticeCopyError(false);
    const headers = direct ? data.filter(d => isLocalPractice(d, course.id, WORKBOOK_TYPE)) : data;
    releases = selectEligible(headers);
    if (releases.some(r => r.label && !headers.some(d => d.id === r.document && d.name === r.label))) {
      throw new PracticeCopyError(false);
    }
    const ids = releases.flatMap(r => r.readingDocument ? [r.document, r.readingDocument] : [r.document]);
    selected = headers.filter(d => ids.includes(d.id));
    if (selected.length !== ids.length) throw new PracticeCopyError(false);
  }
  // In copies, select by local label so a second row appearing under that
  // label between reads cannot silently disambiguate an assignment by ID.
  const keys = selected ? selected.map(d => direct ? d.id : d.name)
    : expected.map(r => direct ? r.document : r.label);
  const {data, error} = keys.length ? await scoped(practiceBody).in(direct ? "id" : "name", keys)
    : {data: [], error: null};
  if (error || !data) throw new PracticeCopyError(false);
  const visible = data.filter(d => isLocalPractice(d, course.id, WORKBOOK_TYPE));
  if (!selected) releases = resolve(visible);
  else if (visible.length !== selected.length || !selected.every(h => visible.some(d =>
    d.id === h.id && d.name === h.name && d.sort_order === h.sort_order && d.updated_at === h.updated_at))) {
    throw new PracticeCopyError(false);
  }
  const documents: DraftPracticeDocument[] = [];
  const getBody = (id: string, label?: string) => {
    const d = visible.find(doc => doc.id === id);
    if (!d?.description || (label && d.name !== label)) throw new PracticeCopyError(false);
    documents.push({name:d.name, type:WORKBOOK_TYPE, description:d.description,
      visible_to_students:true, allow_download:false, sort_order:d.sort_order});
    return d.description;
  };
  for (const release of releases) {
    const body = getBody(release.document, release.label);
    const extra = release.readingDocument ? getBody(release.readingDocument) : undefined;
    await readWorkbook(body, release, extra);
  }
  // A conflicting module or download may have appeared while loading the
  // selected bodies. Check lightweight headers again before the first write.
  if (!direct && selected?.length) {
    const latest = await copyHeaders();
    const current = selectEligible(latest);
    if (current.length !== releases.length || !releases.every(r => current.some(now =>
      now.code === r.code && now.document === r.document && now.readingDocument === r.readingDocument)) ||
      !selected.every(h => latest.some(d => d.id === h.id && d.name === h.name &&
        d.sort_order === h.sort_order && d.updated_at === h.updated_at))) {
      throw new PracticeCopyError(false);
    }
  }
  // Compare areas, not the number of files. Archive versions and reading
  // supplements must never count as additional areas with answer checking.
  const codes = [...new Set(expected.map(r => r.code))];
  const missing = codes.filter(code => !releases.some(r => r.code === code));
  const archived = releases.filter(r => r.archived).map(r => r.code);
  const review = releases.filter(r => !r.archived && !(Date.now() < Date.parse(r.expires ?? ""))).map(r => r.code);
  const warning = [
    missing.length && "Не перенесены тренажёры " + missing.join(", ") + ".",
    archived.length && "Только архив — " + archived.join(", ") + ".",
    review.length && "На пересмотре — " + review.join(", ") + ".",
  ].filter(Boolean).join(" ");
  // Budget a second copy of each selected body only when multiple older
  // bodies were actually skipped per area. Never double a single-book read.
  const checkReturnedBody = releases.length > 0 && releases.every(r => (r.previous?.length ?? 0) >= 2);
  return {origin, documents, warning, checkReturnedBody};
}

// A partial draft must never be reported as complete or published by the transfer dialog.
async function copyDraftLessons(courseId: string, draftId: string) {
  let section = "уроков";
  try {
    const { data: lessons, count: lessonCount, error: lessonsError } = await supabase
      .from("lessons")
      .select("*", { count: "exact" })
      .eq("course_id", courseId)
      .order("order_index");

    if (lessonsError || !lessons || (lessonCount != null && lessonCount !== lessons.length)) throw new Error();
    if (lessons.length > 0) {
      // Insert lessons one by one to get ID mapping
      const lessonMapping = new Map<string, string>();
      const identities = new Set(lessons.map(l => l.id));

      for (const lesson of lessons) {
        const { data: newLesson, error: lessonError } = await supabase
          .from("lessons")
          .insert({
            course_id: draftId,
            title: lesson.title,
            type: lesson.type,
            content: lesson.content,
            order_index: lesson.order_index,
            test_questions_count: lesson.test_questions_count,
            test_passing_score: lesson.test_passing_score,
            test_questions_to_show: lesson.test_questions_to_show,
            test_max_attempts: lesson.test_max_attempts ?? null,
            test_max_attempts_per_day: lesson.test_max_attempts_per_day ?? null,
            test_show_answers: lesson.test_show_answers ?? true,
            is_locked: lesson.is_locked ?? false,
          })
          .select("id")
          .single();

        if (lessonError || !newLesson?.id || identities.has(newLesson.id)) throw new Error();
        identities.add(newLesson.id);
        lessonMapping.set(lesson.id, newLesson.id);
      }

      section = 'вопросов теста';
      const testLessons = lessons.filter(l => l.type === "test");
      for (const lesson of testLessons) {
        const newLessonId = lessonMapping.get(lesson.id);
        if (!newLessonId) throw new Error();

        const { data: questions, count, error } = await supabase
          .from("test_questions")
          .select("*", { count: "exact" })
          .eq("lesson_id", lesson.id);

        if (error || !questions || (count != null && count !== questions.length)) throw new Error();
        if (questions.length > 0) {
          const newQuestions = questions.map(q => ({
            lesson_id: newLessonId,
            question: q.question,
            options: q.options,
            correct_answer: q.correct_answer,
            order_index: q.order_index,
            explanation: q.explanation,
            image_url: q.image_url,
            is_bank_question: q.is_bank_question,
          }));

          const saved = await supabase.from("test_questions").insert(newQuestions, { count: "exact" });
          if (saved.error || (saved.count != null && saved.count !== newQuestions.length)) throw new Error();
        }
      }

      section = 'вложений';
      for (const lesson of lessons) {
        const newLessonId = lessonMapping.get(lesson.id);
        if (!newLessonId) throw new Error();

        const { data: attachments, count, error } = await supabase
          .from("lesson_attachments")
          .select("*", { count: "exact" })
          .eq("lesson_id", lesson.id);

        if (error || !attachments || (count != null && count !== attachments.length)) throw new Error();
        if (attachments.length > 0) {
          const newAttachments = attachments.map(a => ({
            lesson_id: newLessonId,
            name: a.name,
            file_url: a.file_url,
            file_type: a.file_type,
            file_size: a.file_size,
            category: a.category,
            order_index: a.order_index,
          }));

          const saved = await supabase.from("lesson_attachments").insert(newAttachments, { count: "exact" });
          if (saved.error || (saved.count != null && saved.count !== newAttachments.length)) throw new Error();
        }
      }
    }
  } catch {
    // The server may already have committed a write. Keep the draft and avoid blind retries.
    throw new CourseCopyError(true, `Черновик создан. Не удалось подтвердить перенос ${section}. Проверьте копию перед публикацией.`);
  }
}

export async function duplicateCourse(
  courseId: string,
  targetOrganizationId?: string,
  onPracticeWarning?: (message: string) => void
): Promise<Course | null> {
  // Get original course
  const { data: original } = await supabase
    .from("courses")
    .select("*")
    .eq("id", courseId)
    .single();

  if (!original) return null;

  const destOrgId = targetOrganizationId || original.organization_id;
  const isTransfer = !!targetOrganizationId && targetOrganizationId !== original.organization_id;

  let practice: Awaited<ReturnType<typeof prepareDraftPractice>> = null;
  if (!isTransfer && destOrgId === practiceOwner && original.id === courseId && !original.source_order_id) {
    try {
      practice = await prepareDraftPractice(original);
    } catch {
      throw new PracticeCopyError(false);
    }
  }
  // Create new course
  const { data: newCourse, error } = await supabase
    .from("courses")
    .insert({
      organization_id: destOrgId,
      ...(practice?.documents.length ? { source_course_id: practice.origin } : {}),
      title: isTransfer ? original.title : `${original.title} (копия)`,
      description: original.description,
      category_id: original.category_id,
      duration: original.duration,
      is_published: false,
      sequential_lessons: original.sequential_lessons,
      allow_video_seek: original.allow_video_seek,
      skip_video_identification: original.skip_video_identification,
      require_final_test_photo: original.require_final_test_photo === true,
      training_form: original.training_form,
      notify_on_completion: original.notify_on_completion,
      completion_notify_emails: original.completion_notify_emails,
      default_access_days: original.default_access_days,
    })
    .select()
    .single();

  if (error || !newCourse) return null;
  if (practice?.documents.length && (!newCourse.id || newCourse.id === practice.origin ||
      newCourse.title !== `${original.title} (копия)` || newCourse.organization_id !== destOrgId ||
      newCourse.source_course_id !== practice.origin || newCourse.id === original.id ||
      newCourse.source_order_id || newCourse.is_published !== false)) {
    throw new PracticeCopyError(true);
  }

  if (!newCourse.id || newCourse.id === courseId || newCourse.organization_id !== destOrgId || newCourse.is_published !== false) {
    throw new CourseCopyError(true, "Не удалось подтвердить создание черновика. Проверьте список курсов перед повтором.");
  }
  await copyDraftLessons(courseId, newCourse.id);

  if (practice?.documents.length) {
    try {
      // One atomic batch. Never retry an uncertain insert or delete a created draft.
      const insert = practice.documents.map(d => ({...d,course_id:newCourse.id}));
      // Always verify the returned assignments. When requesting bodies, compare
      // them to the exact strings already checked by readWorkbook. The learner
      // reader independently verifies every stored body against its digest.
      const batch = supabase.from("course_documents").insert(insert);
      const { data, error } = practice.checkReturnedBody
        ? await batch.select(practiceBody) : await batch.select(practiceHeader);
      if (error || data?.length !== insert.length || new Set(data.map(row => row.id)).size !== insert.length ||
          !practice.documents.every(d => data.some(row => isLocalPractice(row, newCourse.id, d.type) &&
            row.name === d.name && row.sort_order === d.sort_order &&
            (!practice.checkReturnedBody || ("description" in row && row.description === d.description))))) {
        throw new PracticeCopyError(true);
      }
    } catch {
      throw new PracticeCopyError(true);
    }
  }
  if (practice?.warning) onPracticeWarning?.(practice.warning);
  return newCourse as Course;
}

// ============= Categories API =============

export async function fetchCategories(organizationId: string): Promise<CourseCategory[]> {
  const { data, error } = await supabase
    .from("course_categories")
    .select("*")
    .eq("organization_id", organizationId);

  if (error) {
    console.error("Error fetching categories:", error);
    return [];
  }

  return ((data || []) as CourseCategory[]).sort((a, b) => {
    const orderA = a.order_index ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.order_index ?? Number.MAX_SAFE_INTEGER;

    if (orderA !== orderB) {
      return orderA - orderB;
    }

    return a.name.localeCompare(b.name, "ru");
  });
}

export async function createCategory(
  organizationId: string,
  name: string,
  color: string
): Promise<CourseCategory | null> {
  const { data, error } = await supabase
    .from("course_categories")
    .insert({ organization_id: organizationId, name, color })
    .select()
    .single();

  if (error) {
    console.error("Error creating category:", error);
    return null;
  }

  return data as CourseCategory;
}

export async function updateCategory(categoryId: string, updates: Partial<CourseCategory>): Promise<boolean> {
  const { error } = await supabase
    .from("course_categories")
    .update(updates)
    .eq("id", categoryId);

  return !error;
}

export async function deleteCategory(categoryId: string): Promise<boolean> {
  // Remove category from courses first
  await supabase
    .from("courses")
    .update({ category_id: null })
    .eq("category_id", categoryId);

  const { error } = await supabase
    .from("course_categories")
    .delete()
    .eq("id", categoryId);

  return !error;
}

// ============= Course Enrollments API =============

export async function fetchCourseEnrollments(courseId: string): Promise<Enrollment[]> {
  const { data, error } = await supabase
    .from("enrollments")
    .select("*")
    .eq("course_id", courseId);

  if (error) {
    console.error("Error fetching enrollments:", error);
    return [];
  }

  return data as Enrollment[];
}

/**
 * Fetch students for a course using batch queries (no N+1).
 * Uses a single batch RPC call for passwords instead of per-student queries.
 */
export async function fetchCourseStudents(courseId: string, courseTitle: string): Promise<any[]> {
  const { data: enrollments } = await supabase
    .from("enrollments")
    .select("id, user_id, progress, status")
    .eq("course_id", courseId);

  if (!enrollments || enrollments.length === 0) return [];

  const userIds = Array.from(new Set(enrollments.map(e => e.user_id)));

  // Batch fetch profiles
  const { data: profilesData } = await supabase
    .from("profiles")
    .select("id, user_id, full_name, email, login, organization_id")
    .in("user_id", userIds);

  if (!profilesData || profilesData.length === 0) return [];

  // Get organization_id from first profile for batch password decryption
  const orgId = profilesData[0]?.organization_id;

  // Batch fetch passwords — single RPC call instead of N calls
  const passwordMap = new Map<string, string>();
  if (orgId) {
    const { data: passwordData } = await supabase
      .rpc("get_decrypted_student_passwords", { p_organization_id: orgId });
    if (passwordData) {
      for (const row of passwordData) {
        if (row.decrypted_password) {
          passwordMap.set(row.user_id, row.decrypted_password);
        }
      }
    }
  }

  // Build profile map
  const profileMap = new Map(profilesData.map(p => [p.user_id, p]));

  const students: any[] = [];
  for (const enrollment of enrollments) {
    const profile = profileMap.get(enrollment.user_id);
    if (profile) {
      students.push({
        id: profile.id,
        user_id: profile.user_id,
        enrollment_id: enrollment.id,
        name: profile.full_name || "Без имени",
        email: profile.email || "",
        login: profile.login || null,
        generated_password: passwordMap.get(profile.user_id) || null,
        course: courseTitle,
        course_id: courseId,
        progress: enrollment.progress,
        lastActivity: null,
        status: enrollment.status
      });
    }
  }

  return students;
}
