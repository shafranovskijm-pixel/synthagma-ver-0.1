import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ManagedRtnBankPassport } from "./ManagedRtnBankPassport";
import type { ManagedRtnCourseBridge } from "@/hooks/course-learning/useManagedRtnCourseBridge";
import { managedRtnTrainingProvider } from "@/lib/managedRtnTrainingProvider";
import { creditManagedRtnCourseTest } from "@/api/rtn-course-bridge";
import { TrainingEntry, type OpenTraining } from "@/components/student/rtn/StudentRtnCourses";
import { useRtnNavigationGuard } from "@/components/student/rtn/useRtnNavigationGuard";
import type { ManagedAttemptSummary } from "@/types/rtn-course-bridge";

const states: Record<string, string> = {
  awaiting_assignment: "Преподаватель ещё не подготовил тест для вашего зачисления.",
  service_disabled: "Новые попытки сейчас выключены. Сохранённые результаты доступны ниже.",
  review_required: "Перед новыми попытками требуется проверка источника или нормативных оснований.",
  entitlement_denied: "Доступ к банку сейчас не подтверждён. Обратитесь к организации.",
  history_only: "Эта редакция доступна для просмотра сохранённых попыток.",
  course_unpublished: "Курс сейчас не опубликован. Новые попытки недоступны.",
};

export function ManagedRtnCourseTest({ bridge }: { bridge: ManagedRtnCourseBridge }) {
  const [opened, setOpened] = useState<OpenTraining | null>(null);
  const [creditId, setCreditId] = useState<string | null>(null);
  const [creditState, setCreditState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const closeReady = useRef(true);
  const onCloseReadiness = (ready: boolean) => { closeReady.current = ready; if (ready) setBlocked(false); };
  useRtnNavigationGuard({ open: !!opened, isCloseReadyRef: closeReady, onBlocked: () => setBlocked(true) });
  const unit = bridge.unit, scope = bridge.learningScope;
  const provider = useMemo(() => unit && scope ? managedRtnTrainingProvider({ unit, scope, current: bridge.canReadTraining }) : null,
    [unit, scope?.courseId, scope?.organizationId, scope?.enrollmentId, scope?.epoch, bridge.scopeKey]);
  const openedProvider = useRef<typeof provider>(null);
  const openHistory = (h: ManagedAttemptSummary) => {
    if (!unit || !scope || !bridge.canReadTraining()) return;
    const assignment = { ...(unit.assignment ?? { organization_id: scope.organizationId, bank_id: unit.bank.id, code: unit.bank.code, title: "Сохранённая попытка", status: "completed", assigned_at: h.started_at, access_allowed: true, can_start: false }),
      id: h.assignment_id, assignment_id: h.assignment_id, last_attempt_id: h.attempt_id, last_score: h.score, last_passed: h.passed };
    openedProvider.current = provider;
    setOpened({ assignment, mode: h.status === "active" && h.current_writable ? "resume" : "result" });
  };
  const credit = async (attemptId = creditId) => {
    if (!attemptId || !scope || !unit || !bridge.isCurrent() || creditState === "saving") return;
    setCreditState("saving"); setError(null);
    try {
      await creditManagedRtnCourseTest(scope, unit.test_lesson_id, attemptId);
      if (!bridge.isCurrent()) return;
      setCreditState("saved"); await bridge.refreshProgress(); await bridge.refetch();
    } catch (e) { if (bridge.isCurrent()) { setCreditState("idle"); setError(e instanceof Error ? e.message : "Не удалось подтвердить зачёт теста."); } }
  };
  return <section className="min-w-0 space-y-4" aria-label="Тест по подключённому банку Ростехнадзора">
    <h1 className="text-xl font-semibold">Подготовка по банку Ростехнадзора</h1>
    <p className="text-sm text-muted-foreground">Учебный тренажёр. Варианты ответов и объяснения подготовлены СИНТАГМОЙ; результат не заменяет официальную аттестацию.</p>
    {bridge.passport && <ManagedRtnBankPassport passport={bridge.passport} />}
    {bridge.offline ? <p role="status">Для проверки редакции и тестирования подключитесь к Интернету.</p> : bridge.mode !== "learner" ? <p role="status">Предпросмотр сотрудника. Попытки и прогресс слушателя здесь не создаются.</p>
      : bridge.checking && !unit ? <p role="status">Проверяем редакцию и текущее зачисление…</p>
      : bridge.error ? <p role="alert">{bridge.error instanceof Error ? bridge.error.message : "Не удалось подтвердить редакцию."}</p>
      : !unit ? <p role="status">Подключение банка требует подготовки преподавателем. Новые попытки прежнего теста выключены; история сохранена.</p>
      : states[unit.state] && <p role="status">{states[unit.state]}</p>}
    <Button size="sm" variant="outline" disabled={bridge.offline || bridge.checking} onClick={() => void bridge.refetch()}>Проверить состояние</Button>
    {unit && provider && unit.assignment && bridge.mode === "learner" && unit.can_start && !bridge.offline && <Button disabled={bridge.checking} onClick={() => { openedProvider.current = provider; setOpened({ assignment: unit.assignment!, mode: unit.active_attempt ? "resume" : "start" }); }}>{unit.active_attempt ? "Продолжить текущую попытку" : "Открыть подготовку и начать тест"}</Button>}
    {unit && bridge.mode === "learner" && <div className="space-y-2"><h2 className="font-medium">История редакций и попыток</h2>{unit.history.length === 0 && <p className="text-sm text-muted-foreground">Сохранённых попыток по подключённому банку пока нет.</p>}{unit.history.map(h => <div key={h.attempt_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"><span>{new Date(h.started_at).toLocaleDateString("ru-RU")} · {h.status === "active" ? "Начатая попытка" : `${h.correct} из ${h.total} (${h.score}%)`}{!h.is_current_learning_context ? " · предыдущее прохождение" : ""}</span><Button size="sm" variant="outline" disabled={bridge.offline || bridge.checking} onClick={() => openHistory(h)}>{h.status === "active" && h.current_writable ? "Продолжить" : "Посмотреть"}</Button>{h.passed && h.is_current_learning_context && h.enrollment_id === scope?.enrollmentId && h.learning_epoch === scope?.epoch && <Button size="sm" disabled={creditState === "saving" || bridge.offline || bridge.checking} onClick={() => void credit(h.attempt_id)}>Зачесть этот тест</Button>}</div>)}</div>}
    {creditId && creditState !== "saved" && <div className="space-y-2 rounded-lg border p-3"><p className="text-sm">Результат сохранён. Подтвердите зачёт этого теста в текущем прохождении курса.</p><Button disabled={creditState === "saving" || bridge.checking} onClick={() => void credit()}>{creditState === "saving" ? "Проверяем результат…" : "Зачесть пройденный тест"}</Button></div>}
    {creditState === "saved" && <p role="status">Тест зачтён. Остальные занятия и практика учитываются отдельно.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Dialog open={!!opened} onOpenChange={value => { if (!value) { if (closeReady.current) setOpened(null); else setBlocked(true); } }}><DialogContent className="max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-3xl overflow-y-auto p-4 sm:p-6"><DialogHeader><DialogTitle>{opened?.displayTitle || "Учебная попытка"}</DialogTitle><DialogDescription>Редакция и вопросы сохраняются вместе с попыткой.</DialogDescription></DialogHeader>{blocked && <p role="alert">Дождитесь подтверждения сохранения ответов или отправки перед закрытием.</p>}{opened && openedProvider.current && <TrainingEntry key={`${bridge.scopeKey}:${opened.assignment.id}:${opened.assignment.last_attempt_id ?? opened.mode}`} opened={opened} provider={openedProvider.current} scopeKey={bridge.scopeKey} accessConfirmed={bridge.canReadTraining()} accessChecking={bridge.checking} onCloseReadiness={onCloseReadiness} onRecheckAccess={() => void bridge.refetch()} onVersionTitle={(id, mode, title) => setOpened(v => v?.assignment.id === id && v.mode === mode ? { ...v, displayTitle: title } : v)} onUpdated={() => void bridge.refetch()} onSubmitted={result => { if (bridge.isCurrent() && result.passed) { setCreditId(result.attempt_id); setCreditState("idle"); } }} />}</DialogContent></Dialog>
  </section>;
}
