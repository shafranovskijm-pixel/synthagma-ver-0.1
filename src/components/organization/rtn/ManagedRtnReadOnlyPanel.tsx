import { energySheets } from "@/lib/rtnEnergyScope";
import { StaffEnergyProfile } from "@/components/shared/RtnEnergyProfile";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { getRtnWorkspace } from "@/api/rostechnadzor";
import type { RtnWorkspaceNavigation, RtnWorkspaceNavigationTarget } from "@/lib/rtnWorkspaceNavigation";
import type { RtnWorkspace } from "@/types/rostechnadzor";
import { RtnQuestionBankIdentity } from "./RtnQuestionBankIdentity";
import { RtnUpdatesFeed } from "./RtnUpdatesFeed";
import { rtnQuestionBankOfficialUrl } from "@/lib/rtnQuestionBankIdentity";

interface Props {
  organizationId: string;
  actorId: string | null;
  navigation: RtnWorkspaceNavigation;
  onNavigate: (target: Omit<RtnWorkspaceNavigationTarget, "workspace">) => void;
  onBack: () => void;
}
const box = "min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5";
function dateLabel(value: string | null | undefined, time = false): string {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit" } as const : {}) }).format(date) : "Не подтверждено";
}
function scoreLabel(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? `${value}%` : "Не подтверждено";
}
function countLabel(correct: number | null | undefined, total: number | null | undefined): string {
  return typeof correct === "number" && Number.isInteger(correct) && correct >= 0
    && typeof total === "number" && Number.isInteger(total) && total >= correct ? ` · ${correct} из ${total}` : "";
}

/** Presentation only: existing server RPCs still authorize every organization and event read. */
export function ManagedRtnReadOnlyPanel(props: Props) {
  if (!props.actorId || props.navigation.invalidTarget) return <p role="status">Не удалось подтвердить ссылку или текущую учётную запись.</p>;
  return <ManagedRtnReadOnlyContent key={`${props.actorId}:${props.organizationId}`} {...props} actorId={props.actorId} />;
}
function ManagedRtnReadOnlyContent({ organizationId, actorId, navigation, onNavigate, onBack }: Props & { actorId: string }) {
  const query = useQuery({
    queryKey: ["managed-rtn-read-only", actorId, organizationId],
    queryFn: () => getRtnWorkspace(organizationId),
    retry: false, staleTime: 0, gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false,
  });
  const workspace = query.data;
  const bank = navigation.bankId ? workspace?.banks.find(item => item.id === navigation.bankId) : null;
  return <section className="min-w-0 space-y-4" aria-label="История подготовки Ростехнадзора">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold">История подготовки Ростехнадзора</h2><p className="text-sm text-muted-foreground">Источники, редакции и прежние результаты. Новые редакции готовят администраторы СИНТАГМЫ.</p></div>
      <Button variant="outline" className="min-h-10" onClick={onBack}>К обычным курсам</Button>
    </div>
    {query.isLoading ? <p role="status">Загружаем историю…</p> : query.isError ? <div role="alert" className={box}><p>Не удалось загрузить историю подготовки.</p><Button variant="outline" onClick={() => void query.refetch()}>Повторить загрузку</Button></div> : !workspace?.access.allowed ? <p role="status" className={box}>История подготовки недоступна для этого кабинета. Обычные курсы открываются отдельно.</p> : <>
      <div role="group" aria-label="Просмотр истории и источников" className="flex flex-wrap gap-2">
        {([["training", "История и результаты"], ["changes", "Изменения"], ["sources", "Банки и источники"]] as const).map(([view, label]) => <Button key={view} variant={navigation.view === view ? "default" : "outline"} className="min-h-10" aria-pressed={navigation.view === view} onClick={() => onNavigate({ view })}>{label}</Button>)}
      </div>
      {navigation.view === "changes" ? <RtnUpdatesFeed organizationId={organizationId} actorId={actorId} banks={workspace.banks} eventId={navigation.eventId} onSelectEvent={eventId => onNavigate({ view: "changes", eventId })} onOpenBank={bankId => onNavigate({ view: "sources", bankId })} />
        : navigation.bankId && !bank ? <p role="status" className={box}>Банк по этой ссылке недоступен. Выберите банк из списка заново.</p> : <>
          {navigation.view === "sources" && <section className={box} aria-label="Официальные банки и редакции"><h3 className="font-medium">Банки и источники</h3><p className="text-sm text-muted-foreground">Паспорт относится к конкретному банку и его редакции.</p>{(bank ? [bank] : workspace.banks).map(item => <article key={item.id} className="min-w-0 space-y-2 border-t border-border pt-3"><h4 className="font-medium">{energySheets.get(item.code) ?? `${item.code} · ${item.title}`}</h4><RtnQuestionBankIdentity bank={item} officialUrl={rtnQuestionBankOfficialUrl(item.document_url) ?? rtnQuestionBankOfficialUrl(item.source_url)} />{item.release_id && <p className="break-all text-xs text-muted-foreground">Учебная редакция: {item.release_id}</p>}<p className="text-xs text-muted-foreground">Последняя успешная проверка источника: {dateLabel(item.last_success_at)}</p></article>)}{!workspace.banks.length && <p className="text-sm text-muted-foreground">Подтверждённых банков для этого кабинета пока нет.</p>}</section>}
          {navigation.view === "training" && <TrainingHistory workspace={workspace} bankId={navigation.bankId} onOpenBank={bankId => onNavigate({ view: "sources", bankId })} />}
        </>}
    </>}
  </section>;
}
function TrainingHistory({ workspace, bankId, onOpenBank }: { workspace: RtnWorkspace; bankId: string | null; onOpenBank: (id: string) => void }) {
  if (!workspace.access.can_view_results) return <p role="status" className={box}>Для просмотра истории нужны действующие права на учеников и курсы организации.</p>;
  const assignments = workspace.assignments.filter(item => !bankId || item.bank_id === bankId);
  const results = workspace.results.filter(item => !bankId || item.bank_id === bankId);
  const bankTitle = (id: string) => { const bank = workspace.banks.find(item => item.id === id); return bank ? (energySheets.get(bank.code) ?? `${bank.code} · ${bank.title}`) : "Программа подготовки"; };
  const studentName = (id: string, provided: string | null | undefined) => provided || workspace.students.find(item => item.id === id)?.full_name || "Ученик";
  return <div className="space-y-4">
    <StaffEnergyProfile key={bankId ?? "all"} banks={workspace.banks.filter(item => !bankId || item.id === bankId)} />
    <section className={box} aria-label="Сохранённые назначения подготовки"><h3 className="font-medium">Назначения подготовки</h3>{!assignments.length && <p className="text-sm text-muted-foreground">Назначений пока нет.</p>}{assignments.map(item => <article key={item.id} className="space-y-1 border-t border-border pt-3 text-sm"><p className="font-medium">{bankTitle(item.bank_id)}</p><p>{studentName(item.student_id, item.student_name)} · Назначено: {dateLabel(item.assigned_at, true)}</p><Button variant="link" className="h-auto min-h-10 p-0" onClick={() => onOpenBank(item.bank_id)}>Банк и источник</Button></article>)}</section>
    <section className={box} aria-label="Сохранённые результаты подготовки"><h3 className="font-medium">Прежние результаты</h3>{!results.length && <p className="text-sm text-muted-foreground">Завершённых попыток пока нет.</p>}{results.map(result => <article key={result.attempt_id} className="space-y-1 border-t border-border pt-3 text-sm"><p className="font-medium">{result.title || bankTitle(result.bank_id)}</p><p>{studentName(result.student_id, result.student_name)} · {dateLabel(result.submitted_at, true)}</p><p>{result.passed === true ? "Зачтено" : result.passed === false ? "Не зачтено" : "Статус не подтверждён"} · {scoreLabel(result.score)}{countLabel(result.correct, result.total)}</p><p className="break-all text-xs text-muted-foreground">Редакция результата: {result.release_id}</p></article>)}</section>
  </div>;
}
