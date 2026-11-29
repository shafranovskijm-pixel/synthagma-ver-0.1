import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CheckCircle2, Clock3, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getRtnAnswersPage, getRtnAnswersRequest, processRtnAnswersRequest, requestRtnAnswers } from "@/api/rtn-answers";
import { RtnApiError } from "@/api/rostechnadzor";
import { canAssignRtnBank, type RtnBank } from "@/types/rostechnadzor";
import type { RtnAnswersRequest, RtnAnswersStatus } from "@/types/rtn-answers";

const labels: Record<RtnAnswersStatus, string> = {
  not_requested: "Ответы для этого курса ещё не запрошены",
  queued: "Запрос сохранён · ожидает обработки",
  running: "Готовим ответы для выбранного курса",
  needs_review: "Ответы подготовлены · ожидают проверки",
  needs_sources: "Для подготовки нужны дополнительные нормативные источники",
  failed: "Подготовка остановилась",
  stale: "Источник изменился · нужен новый запрос",
  ready: "Проверенные учебные ответы доступны",
};
const inProgress = (data: RtnAnswersRequest | undefined) => data?.status === "queued" || data?.status === "running";
export function officialQuestionsEffectiveLabel(sha256: string | null, effectiveFrom?: string | null): string | null {
  return sha256 === "d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db" && effectiveFrom === "2026-09-01"
    ? "Официальный перечень применяется с 01.09.2026" : null;
}
export function officialQuestionsApprovalLabel(sha256: string | null, approvedOn?: string | null): string | null {
  if (sha256 === "3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53" && approvedOn === "2024-08-01") return "Официальные вопросы утверждены: 01.08.2024";
  if (sha256 === "d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db" && approvedOn === "2026-08-10") return "Официальные вопросы утверждены: 10.08.2026";
  return null;
}
const keyFor = (actor: string, org: string, bank: string | null) => ["rtn-answers-request", actor, org, bank] as const;

/** One selected programme only. No request, poll or answer-page load for catalogue cards. */
export function useRtnAnswersFlow({ actorId, organizationId, bankId, allowed }: {
  actorId: string; organizationId: string; bankId: string | null; allowed: boolean;
}) {
  const client = useQueryClient();
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [pollUntil, setPollUntil] = useState(0);
  const [dispatchMessage, setDispatchMessage] = useState<{ bankId: string; text: string } | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    setPollUntil(bankId ? Date.now() + 60_000 : 0);
    setDispatchMessage(null);
  }, [bankId]);
  useEffect(() => {
    const change = () => { const next = document.visibilityState === "visible"; setVisible(next); if (next && bankId) setPollUntil(Date.now() + 60_000); };
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, [bankId]);
  const queryKey = keyFor(actorId, organizationId, bankId);
  const request = useMutation({
    mutationFn: (selectedBankId: string) => requestRtnAnswers(organizationId, selectedBankId),
    onMutate: async selectedBankId => {
      setDispatchMessage(null); setPollUntil(Date.now() + 60_000);
      await client.cancelQueries({ queryKey: keyFor(actorId, organizationId, selectedBankId), exact: true });
    },
    onSuccess: async (receipt, selectedBankId) => {
      const exactKey = keyFor(actorId, organizationId, selectedBankId);
      client.setQueryData(exactKey, receipt);
      if (receipt.status !== "queued" || !receipt.request_id) return;
      try { await processRtnAnswersRequest(organizationId, selectedBankId, receipt.request_id); }
      catch (error) {
        if (mounted.current) setDispatchMessage({ bankId: selectedBankId, text: error instanceof RtnApiError && error.code === "forbidden"
          ? error.message : "Запрос сохранён. Автоматическая обработка продолжится; обновите состояние." });
      }
      // Dispatch200/202 is not progress. Read the same durable server request.
      if (mounted.current) void client.invalidateQueries({ queryKey: exactKey, exact: true });
    },
  });
  const state = useQuery({
    // A just-opened dialog must not race a stale pre-request GET against POST.
    queryKey, enabled: allowed && !!bankId && visible && !request.isPending,
    queryFn: ({ signal }) => getRtnAnswersRequest(organizationId, bankId!, signal),
    retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
    refetchInterval: query => visible && !query.state.error && inProgress(query.state.data) && Date.now() < pollUntil ? 5000 : false,
    refetchIntervalInBackground: false,
  });
  const data = state.isError ? undefined : state.data;
  const pageContext = data ? [data.request_id, data.source_revision_id, data.bank_revision_id, data.source_generation, data.release_id, data.status, data.processed_questions, data.prepared_questions, data.held_questions].join(":") : "";
  const pageKey = ["rtn-answers-pages", actorId, organizationId, bankId, pageContext];
  const pages = useInfiniteQuery({
    queryKey: pageKey,
    enabled: allowed && !!bankId && visible && !!data && (data.prepared_questions > 0 || data.held_questions > 0),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => getRtnAnswersPage(organizationId, bankId!, pageParam, signal),
    getNextPageParam: last => last.next_offset ?? undefined,
    retry: false, staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  return { state, request, data, pages, dispatchMessage: dispatchMessage?.bankId === bankId ? dispatchMessage.text : null,
    refresh: () => {
      setPollUntil(Date.now() + 60_000); void state.refetch();
      // Reset only the selected context: retry a failed page and reload first20,
      // never refetch every manually loaded page or another catalogue course.
      void client.resetQueries({ queryKey: pageKey, exact: true });
    } };
}

export function RtnAnswersPanel({ flow, bank, banks, canRequest, onOpenNotifications }: {
  flow: ReturnType<typeof useRtnAnswersFlow>; bank: RtnBank; banks: RtnBank[];
  canRequest: boolean;
  onOpenNotifications: () => void;
}) {
  const { state, request, data, pages } = flow;
  const busy = request.isPending;
  const training = data?.status === "ready" ? banks.find(b => b.id === data.training_bank_id && b.release_id === data.release_id && canAssignRtnBank(b)) : undefined;
  const questions = pages.isError ? [] : pages.data?.pages.flatMap(p => p.questions) ?? [];
  const canAsk = !data || ["not_requested", "needs_sources", "failed", "stale"].includes(data.status);
  return <section className="min-w-0 space-y-3 border-t border-border pt-4" aria-label="Учебные ответы">
    <h3 className="font-semibold">Учебные ответы</h3>
    {state.isPending && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Проверяем сохранённое состояние…</p>}
    {state.isError && <p role="alert" className="text-sm text-destructive">{state.error instanceof Error ? state.error.message : "Не удалось получить состояние ответов."}</p>}
    {data && <div className="space-y-2">
      {officialQuestionsApprovalLabel(data.source_sha256, data.official_question_approved_on) && <p className="text-sm text-muted-foreground">{officialQuestionsApprovalLabel(data.source_sha256, data.official_question_approved_on)}</p>}
      {officialQuestionsEffectiveLabel(data.source_sha256, data.official_question_effective_from) && <p className="text-sm text-muted-foreground">{officialQuestionsEffectiveLabel(data.source_sha256, data.official_question_effective_from)}</p>}
      <p role="status" className="flex items-start gap-2 text-sm font-medium">{data.status === "ready" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}{labels[data.status]}</p>
      <p className="text-sm text-muted-foreground">{data.status === "ready" ? "Проверенные ответы" : "Подготовлено ответов"}: {data.prepared_questions}{data.total_questions === null ? " · общее количество не подтверждено" : ` из ${data.total_questions}`}.</p>
      {data.held_questions > 0 && <p className="text-sm text-muted-foreground">Без оценки: {data.held_questions}. Эти вопросы не включаются в оцениваемый тест.</p>}
      {data.status === "ready" && data.coverage.kind === "partial" && <p className="text-sm text-muted-foreground">Доступна проверенная часть программы. Остальные вопросы пока не входят в этот выпуск.</p>}
      {data.status === "needs_review" && <p className="text-sm text-muted-foreground">Это учебные проекты ответов. Тестирование откроется после предметной проверки и выпуска редакции.</p>}
      {data.status === "ready" && !training && <p className="text-sm text-muted-foreground">Для назначения обновите список курсов: доступ к выпущенной редакции должен быть подтверждён сервером.</p>}
    </div>}
    {request.isError && request.variables === bank.id && <p role="alert" className="text-sm text-destructive">{request.error instanceof Error ? request.error.message : "Не удалось сохранить запрос. Обновите состояние перед повтором."}</p>}
    {flow.dispatchMessage && <p role="status" className="text-sm text-muted-foreground">{flow.dispatchMessage}</p>}
    <div className="flex flex-wrap gap-2">
      {canAsk && <Button size="sm" disabled={!canRequest || busy || state.isError} onClick={() => request.mutate(bank.id)} className="h-auto min-h-10 gap-2 whitespace-normal">{busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <BookOpen className="h-4 w-4 shrink-0" />}Получить ответы</Button>}
      <Button variant="outline" size="sm" disabled={state.isFetching || busy} onClick={flow.refresh} className="h-auto min-h-10 gap-2 whitespace-normal"><RefreshCw className="h-4 w-4 shrink-0" />Обновить состояние</Button>
    </div>
    {!canRequest && <p className="text-xs text-muted-foreground">Запросить подготовку может сотрудник с правом управления курсами.</p>}
    {pages.isFetching && !pages.data && <p role="status" className="text-sm text-muted-foreground">Загружаем ответы выбранного курса…</p>}
    {pages.isError && <p role="alert" className="text-sm text-destructive">Не удалось загрузить ответы. Обновите состояние или откройте курс заново.</p>}
    {questions.length > 0 && <div className="min-w-0 space-y-3" aria-label="Ответы выбранного курса">{questions.map(q => <article key={q.id} className="min-w-0 space-y-2 rounded-lg border border-border p-3">
      <p className={`text-xs font-medium ${q.review_status === "verified_release" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-800 dark:text-amber-300"}`}>{q.review_status === "verified_release" ? "Проверенный учебный ответ" : q.review_status === "held" ? "Без оценки · нужен дополнительный разбор" : "Проект ответа · ожидает проверки"}</p>
      <h4 className="break-words text-sm font-medium">{q.number}. {q.text}</h4>
      {q.options.length > 0 && <ul className="space-y-1 text-sm">{q.options.map(o => <li key={o.id} className="break-words">{q.correct_option_ids.includes(o.id) ? "✓ " : "— "}{o.text}</li>)}</ul>}
      {q.explanation && <p className="break-words text-sm text-muted-foreground">{q.explanation}</p>}
      {q.evidence.length > 0 && <ul className="space-y-1 text-xs">{q.evidence.map((e, i) => <li key={`${e.url}:${i}`}><a href={e.url} target="_blank" rel="noopener noreferrer" className="break-words text-primary underline underline-offset-4">{e.citation}</a></li>)}</ul>}
    </article>)}</div>}
    {pages.hasNextPage && <Button variant="outline" size="sm" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>Показать ещё 20</Button>}
    <Button variant="outline" size="sm" className="h-auto min-h-10 whitespace-normal" onClick={onOpenNotifications}>Настроить уведомления о вопросах</Button>
    <p className="text-xs text-muted-foreground">В настройках можно выбрать изменения вопросов и выпуски учебных редакций по направлению. Новости подключаются отдельно по вашему выбору.</p>
    <p className="text-xs text-muted-foreground">Учебные ответы подготовлены для обучения. Они не являются официальным ключом Ростехнадзора.</p>
  </section>;
}
