import { supabase } from "@/integrations/supabase/client";

export interface StudentLearningTest {
  lesson_id: string;
  lesson_title: string;
  score: number | null;
  max_score: number | null;
  percent: number | null;
  passing_score: number | null;
  passed: boolean | null;
  attempts_used: number;
  current_run_attempts_used?: number;
  historical_attempts_used?: number;
  last_historical_attempt_at?: string | null;
  current_completed?: boolean;
  completed_at: string | null;
  manual_credited_at: string | null;
}
export interface StudentLearningCourse {
  enrollment_id: string;
  course_id: string;
  course_title: string;
  progress: number;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  time_spent: number;
  learning_progress_epoch?: string;
  learning_progress_reset_at?: string | null;
  manual_credited_at: string | null;
  tests: StudentLearningTest[];
}

export async function fetchSavedStudentAttempt(organizationId: string, userId: string, lessonId: string, completedAt: string) {
  const { data, error } = await supabase.rpc("get_test_attempt_history", {
    p_organization_id: organizationId, p_user_id: userId, p_lesson_id: lessonId,
  });
  if (error) throw error;
  const matches = Array.isArray(data) ? data.filter(row => row && typeof row === "object" && !Array.isArray(row)
    && row.organization_id === organizationId && row.lesson_id === lessonId
    && row.status === "completed" && row.completed_at === completedAt) : [];
  const row = matches.length === 1 ? matches[0] : null;
  if (!row || typeof row !== "object" || Array.isArray(row)
    || typeof row.score !== "number" || !Number.isInteger(row.score) || row.score < 0
    || typeof row.max_score !== "number" || !Number.isInteger(row.max_score) || row.max_score < 1 || row.score > row.max_score) {
    throw new Error("Сохранённый результат не подтверждён");
  }
  return { score: row.score, maxScore: row.max_score, passed: typeof row.passed === "boolean" ? row.passed : null };
}

export async function fetchStudentLearningResults(organizationId: string, userId: string): Promise<StudentLearningCourse[]> {
  if (!organizationId || !userId) throw new Error("Не указаны организация и ученик");
  const { data, error } = await supabase.rpc("get_student_learning_results" as never, {
    p_organization_id: organizationId, p_user_id: userId,
  } as never);
  if (error) throw error;
  const result = data as { organization_id?: string; user_id?: string; courses?: StudentLearningCourse[] } | null;
  if (result?.organization_id !== organizationId || result.user_id !== userId || !Array.isArray(result.courses)) {
    throw new Error("Сервер не подтвердил результаты ученика");
  }
  const seen = new Set<string>();
  for (const course of result.courses) {
    if (!course.enrollment_id || seen.has(course.enrollment_id) || !Array.isArray(course.tests)) {
      throw new Error("Получены неполные результаты обучения");
    }
    seen.add(course.enrollment_id);
  }
  return result.courses;
}
