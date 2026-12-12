import { classifiedCourseTitle } from "@/lib/courseClassification";
import { useEffect, useRef, useState } from "react";
import { BarChart3, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { fetchSavedStudentAttempt, fetchStudentLearningResults, type StudentLearningCourse } from "@/api/studentLearningResults";
import { LearningOutcomeCard } from "./LearningOutcomeCard";
import { useAuth } from "@/hooks/useAuth";
import { captureOfflineActor, isOfflineActorCurrent } from "@/utils/courseCache";

function dateLabel(value: string | null): string {
  return value ? new Date(value).toLocaleString("ru-RU") : "—";
}

function SavedAttempt({ organizationId, userId, lessonId, completedAt }: {
  organizationId: string; userId: string; lessonId: string; completedAt: string;
}) {
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof fetchSavedStudentAttempt>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setFailed(false);
    fetchSavedStudentAttempt(organizationId, userId, lessonId, completedAt).then(value => {
      if (current) setResult(value);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [open, retry, organizationId, userId, lessonId, completedAt]);
  if (!open) return <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setOpen(true)}>Показать последнюю попытку</Button>;
  if (failed) return <div role="alert">Не удалось загрузить попытку. <Button variant="link" size="sm" onClick={() => setRetry(v => v + 1)}>Повторить</Button></div>;
  if (!result) return <span role="status">Загрузка попытки…</span>;
  return <div>Последняя попытка: {result.score}/{result.maxScore} · {Math.round(result.score * 100 / result.maxScore)}%
    <div className="text-xs text-muted-foreground">{result.passed === null ? "Итог не подтверждён" : result.passed ? "Сдан" : "Не сдан"} · {dateLabel(completedAt)}</div>
  </div>;
}

export function LearningResultsTab({ organizationId, userId, observedAccessKey = "" }: { organizationId: string; userId: string; observedAccessKey?: string }) {
  const { user, userRole, loading: authLoading } = useAuth();
  const authorityRevision = captureOfflineActor(user?.id);
  const target = JSON.stringify([user?.id, userRole, authorityRevision, authLoading, organizationId, userId, observedAccessKey]);
  const currentScope = useRef({ target, generation: 0 });
  if (currentScope.current.target !== target) currentScope.current = { target, generation: currentScope.current.generation + 1 };
  const generation = currentScope.current.generation;
  const scope = JSON.stringify([target, generation]);
  const canRead = !authLoading && !!user && isOfflineActorCurrent(user.id, authorityRevision);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ scope: string; rows: StudentLearningCourse[]; loading: boolean; error: string | null }>(
    { scope, rows: [], loading: true, error: null },
  );
  useEffect(() => {
    let cancelled = false;
    const current = () => !cancelled && currentScope.current.generation === generation && canRead && !!user
      && isOfflineActorCurrent(user.id, authorityRevision);
    setState({ scope, rows: [], loading: canRead, error: null });
    if (!current()) return () => { cancelled = true; };
    fetchStudentLearningResults(organizationId, userId).then(rows => {
      if (current()) setState({ scope, rows, loading: false, error: null });
    }).catch((error: unknown) => {
      const value = error as { code?: string; status?: number; statusCode?: number } | null;
      const denied = ["42501", "PGRST301", "PGRST302"].includes(value?.code || "")
        || [401, 403].includes(value?.status || value?.statusCode || 0);
      if (current()) setState({ scope, rows: [], loading: false, error: denied
        ? "Не удалось подтвердить доступ к результатам обучения. Обновите права доступа."
        : "Не удалось загрузить результаты обучения. Повторите попытку." });
    });
    return () => { cancelled = true; };
  }, [organizationId, userId, scope, revision]);
  const loading = authLoading || canRead && (state.scope !== scope || state.loading);
  const rows = canRead && state.scope === scope ? state.rows : [];
  const error = !canRead && !authLoading ? "Не удалось подтвердить доступ к результатам обучения. Обновите права доступа."
    : canRead && state.scope === scope ? state.error : null;
  return <section className="space-y-4" aria-label="Результаты обучения ученика">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h3 className="font-semibold flex items-center gap-2"><BarChart3 className="w-5 h-5 text-primary" />Результаты обучения</h3>
        <p className="text-sm text-muted-foreground mt-1">Текущее прохождение каждого курса и очные зачёты. Прежние попытки сохраняются в истории тестирования.</p>
      </div>
      <Button variant="outline" onClick={() => setRevision(v => v + 1)} disabled={loading}><RefreshCw className="w-4 h-4 mr-2" />Обновить</Button>
    </div>
    {loading ? <div className="py-12 flex justify-center"><SigmaSpinner size="lg" /></div>
      : error ? <div role="alert" className="rounded-xl border p-6"><p>{error}</p><Button variant="outline" className="mt-3" onClick={() => setRevision(v => v + 1)}>Повторить</Button></div>
        : rows.length === 0 ? <p className="text-muted-foreground py-8">Ученик не зачислен на курсы.</p>
          : rows.map(course => <article key={course.enrollment_id} className="rounded-xl border bg-card p-4 space-y-3">
            <div className="flex flex-wrap justify-between gap-2"><h4 className="font-semibold">{classifiedCourseTitle(course.course_title, course.course_id)}</h4><span className="text-sm">{course.manual_credited_at ? "Зачтено организацией" : course.status === "completed" ? "Курс завершён" : course.status === "active" ? "Обучается" : course.status === "cancelled" ? "Назначение отменено" : "Не завершён"}</span></div>
            <p className="text-sm text-muted-foreground">Прогресс: {course.progress}% · Время: {Math.floor(course.time_spent / 60)} мин{course.completed_at ? ` · Завершён: ${dateLabel(course.completed_at)}` : ""}</p>
            {course.learning_progress_reset_at && <p className="text-xs text-muted-foreground">Новое прохождение после сброса {dateLabel(course.learning_progress_reset_at)}. Прежние результаты сохранены и не восстанавливают текущий прогресс.</p>}
            {course.tests.length === 0 ? <p className="text-sm text-muted-foreground">В курсе нет тестов.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
              <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-3">Тест</th><th className="pr-3">Результат</th><th className="pr-3">Статус</th><th className="pr-3">Попытки текущего прохождения</th><th>Дата</th></tr></thead>
              <tbody>{course.tests.map(test => {
                const currentAttempts = test.current_run_attempts_used ?? test.attempts_used;
                const savedAttempts = test.historical_attempts_used ?? test.attempts_used;
                const showResult = currentAttempts > 0 || !!test.manual_credited_at;
                const savedOnly = !showResult && savedAttempts > 0 && course.learning_progress_epoch === "0"
                  && !course.learning_progress_reset_at && !!test.last_historical_attempt_at;
                return <tr key={test.lesson_id} className="border-b last:border-0">
                <td className="py-3 pr-3">{test.lesson_title}</td>
                <td className="pr-3">{savedOnly ? <SavedAttempt key={JSON.stringify([scope, revision, test.last_historical_attempt_at])} organizationId={organizationId} userId={userId} lessonId={test.lesson_id} completedAt={test.last_historical_attempt_at!} /> : <>
                  {!showResult || test.percent === null ? "—" : `${test.score}/${test.max_score} · ${test.percent}%`}<div className="text-xs text-muted-foreground">{test.passing_score === null ? "Проходной балл не сохранён" : `Проходной: ${test.passing_score}%`}</div></>}</td>
                <td className="pr-3">{test.manual_credited_at ? "Зачтено организацией" : savedOnly ? "Есть сохранённая попытка" : currentAttempts === 0 ? "Не начат" : test.passed === true ? "Сдан" : test.passed === false ? "Не сдан" : "Итог не подтверждён"}</td>
                <td className="pr-3">{currentAttempts}{savedAttempts > currentAttempts && <div className="text-xs text-muted-foreground">Сохранено попыток за всё время: {savedAttempts}</div>}</td><td>{showResult ? dateLabel(test.manual_credited_at || test.completed_at) : "—"}</td>
              </tr>;
              })}</tbody>
            </table></div>}
            <LearningOutcomeCard organizationId={organizationId} studentUserId={userId} courseId={course.course_id} enrollmentId={course.enrollment_id} observedAccessKey={observedAccessKey} />
          </article>)}
  </section>;
}
