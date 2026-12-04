import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ManagedRtnBankPassport } from "@/components/course-learning/ManagedRtnBankPassport";
import { isManagedRtnOrganization } from "@/lib/managedRtnCourseDiscovery";
import { isManagedRtnOfficialDateEvidence, type ManagedRtnOfficialDateKind } from "@/lib/managedRtnCoursePassport";
import { assignManagedRtnCourse, configureManagedRtnCourse, getManagedRtnCourseManagement, getManagedRtnCourseSetup, recordManagedRtnSourceEvidence, setManagedRtnCourseBinding, setManagedRtnService, setManagedRtnSourcePolicy } from "@/api/rtn-course-bridge";

type ManagedRtnCourseManagerProps = {
  courseId: string;
  organizationId: string;
  courseStudents: ReadonlyArray<{ name: string; enrollment_id: string | null }>;
};

export function ManagedRtnCourseManager(props: ManagedRtnCourseManagerProps) {
  if (!isManagedRtnOrganization(props.organizationId)) return null;
  return <Manager key={`${props.organizationId}:${props.courseId}`} {...props} />;
}
function Manager({ courseId, organizationId, courseStudents }: ManagedRtnCourseManagerProps) {
  const { user, userRole } = useAuth();
  const canReadManagement = !!user && !!userRole && userRole !== "student";
  const scope = { courseId, organizationId };
  const key = JSON.stringify([user?.id, userRole, organizationId, courseId]);
  const authority = useRef(key), mounted = useRef(true); authority.current = key;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && authority.current === key;
  const query = useQuery({ queryKey: ["managed-rtn-management", key], queryFn: () => getManagedRtnCourseManagement(scope), enabled: canReadManagement, retry: false, staleTime: 0, gcTime: 0 });
  const data = canReadManagement && !query.isError ? query.data : undefined;
  const setup = useQuery({ queryKey: ["managed-rtn-setup", key], queryFn: () => getManagedRtnCourseSetup(scope), enabled: !!data?.can_configure, retry: false, staleTime: 0, gcTime: 0 });
  const [selected, setSelected] = useState<string[]>([]), [test, setTest] = useState(""), [parent, setParent] = useState("");
  const [release, setRelease] = useState(""), [label, setLabel] = useState("");
  const [source, setSource] = useState(""), [date, setDate] = useState(""), [dateKind, setDateKind] = useState<ManagedRtnOfficialDateKind>("edition_on");
  const [url, setUrl] = useState(""), [note, setNote] = useState(""), [verified, setVerified] = useState(false), [minimum, setMinimum] = useState("");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    if (!current() || busy || query.isFetching || query.isError) return;
    setBusy(true); setMessage(null);
    try { await action(); if (current()) { setSelected([]); const refreshed = await query.refetch(); if (refreshed.isError) throw refreshed.error; if (data?.can_configure) { const checked = await setup.refetch(); if (checked.isError) throw checked.error; } if (current()) setMessage("Состояние сохранено и повторно проверено."); } }
    catch (e) { if (current()) setMessage(e instanceof Error ? e.message : "Действие не подтверждено."); }
    finally { if (current()) setBusy(false); }
  };
  const s = !setup.isError ? setup.data : undefined;
  const sourceRow = s?.source_originals.find(x => x.id === source);
  const chosen = s?.eligible_releases.find(x => x.binding.release_id === release);
  const disabled = busy || query.isFetching;
  const evidenceDate = dateKind === "unknown_date" ? { officialDate: null, dateKind } as const : { officialDate: date, dateKind };
  const sourceDateValid = isManagedRtnOfficialDateEvidence(evidenceDate.officialDate, evidenceDate.dateKind);
  const evidenceDisabled = disabled || !verified || !sourceRow || !sourceDateValid || !url || note.trim().length < 20 || note.trim().length > 4000;
  const studentNames = new Map(courseStudents.filter(s => s.enrollment_id && s.name.trim()).map(s => [s.enrollment_id, s.name.trim()]));
  const currentEpochs = new Map(data?.enrollments.map(e => [e.enrollment_id, e.learning_epoch]) ?? []);
  if (!canReadManagement) return null;
  return <section className="mb-6 min-w-0 space-y-4 rounded-xl border p-4" aria-label="Подключённый банк Ростехнадзора">
    <h3 className="font-semibold">Банк Ростехнадзора в курсе</h3>
    <p className="text-sm text-muted-foreground">Подключение меняет новые попытки выбранного теста. Прежние вопросы, результаты, зачисления и практика сохраняются. Учебные ответы и объяснения разработаны СИНТАГМОЙ.</p>
    {query.isPending && <p role="status">Проверяем доступ и редакцию…</p>}
    {query.isError && <p role="alert">{query.error instanceof Error ? query.error.message : "Проверка недоступна."}</p>}
    <Button size="sm" variant="outline" disabled={disabled} onClick={() => void query.refetch()}>Обновить состояние</Button>
    {data && <><p className="text-sm">{data.configured ? "Обязательная замена теста настроена." : "Банк не подключён: действует обычный тест курса."} Сервис: {data.service_enabled ? "включён" : "выключен"}.{!data.course_published ? " Курс не опубликован." : ""}</p>
      {data.binding && <ManagedRtnBankPassport passport={data.binding} />}
      {data.configured && !data.binding && <p role="status">Ожидается проверенная учебная редакция. Новые попытки прежнего теста выключены.</p>}
      <fieldset disabled={disabled || !data.can_assign} className="space-y-2"><legend className="font-medium">Подготовить тест зачисленным слушателям</legend>{data.enrollments.length === 0 && <p className="text-sm">Зачисленных слушателей нет. Новые зачисления здесь не создаются.</p>}{data.enrollments.map((e, index) => <label key={e.enrollment_id} className="flex items-start gap-2 text-sm"><input type="checkbox" checked={selected.includes(e.enrollment_id)} disabled={!e.can_prepare || !studentNames.has(e.enrollment_id)} onChange={ev => setSelected(v => ev.target.checked ? [...v, e.enrollment_id] : v.filter(id => id !== e.enrollment_id))} /><span>{studentNames.get(e.enrollment_id) || `Слушатель ${index + 1} · имя пока не загружено`}{e.assignment_id ? " · тест уже подготовлен" : ""}{!e.can_prepare ? " · сейчас недоступно" : ""}</span></label>)}<Button disabled={!data.can_assign || !data.binding || !selected.length} onClick={() => void run(() => assignManagedRtnCourse(scope, selected, data.binding!.binding.id))}>Подготовить выбранным ({selected.length})</Button></fieldset>
      <section className="space-y-2" aria-label="Результаты подключённого теста">
        <h4 className="font-medium">Результаты теста по банку Ростехнадзора</h4>
        <p className="text-sm text-muted-foreground">Сохранённых попыток подключённого банка: {data.attempts.length}. История обычных тестов остаётся в отчёте ниже.</p>
        {data.attempts.length > 0 && <div className="max-w-full overflow-x-auto"><table className="w-full min-w-[36rem] text-left text-sm" aria-label="Результаты теста по банку Ростехнадзора">
          <thead><tr className="border-b"><th className="p-2">Слушатель</th><th className="p-2">Отправлено (местное время)</th><th className="p-2">Верных ответов</th><th className="p-2">Оценка</th><th className="p-2">Статус</th><th className="p-2">Прохождение</th></tr></thead>
          <tbody>{data.attempts.map(attempt => {
            const isCurrent = attempt.is_current_learning_context && currentEpochs.get(attempt.enrollment_id) === attempt.learning_epoch;
            return <tr key={attempt.attempt_id} className="border-b align-top">
              <td className="p-2">{studentNames.get(attempt.enrollment_id) || "Имя слушателя пока не загружено"}</td>
              <td className="p-2">{attempt.submitted_at ? <time dateTime={attempt.submitted_at}>{new Date(attempt.submitted_at).toLocaleString("ru-RU")}</time> : "Ещё не отправлен"}</td>
              <td className="p-2">{attempt.correct ?? "—"} / {attempt.total}</td>
              <td className="p-2">{attempt.score === null ? "—" : String(attempt.score) + "%"}</td>
              <td className="p-2">{attempt.status === "active" ? "В работе" : attempt.passed ? "Пройден" : "Не пройден"}</td>
              <td className="p-2">{isCurrent ? "Текущее прохождение" : "Предыдущее прохождение"}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      </section>
    </>}
    {data?.can_configure && <details className="space-y-3"><summary className="cursor-pointer font-medium">Настройки администратора</summary>
      {setup.isError && <p role="alert">{setup.error instanceof Error ? setup.error.message : "Не удалось проверить настройки."}</p>}
      {s && <div className="space-y-4 pt-3">
        <p className="text-sm">Минимальная дата официальной редакции: {s.minimum_official_edition_on ?? "не установлена; принимается последняя проверенная редакция любого года"}.</p>
        <label className="block text-sm">Необязательная минимальная дата<Input type="date" value={minimum} onChange={e => setMinimum(e.target.value)} /></label><Button size="sm" disabled={disabled} onClick={() => void run(() => setManagedRtnSourcePolicy(organizationId, minimum || null))}>Сохранить политику даты</Button>
        {!s.configured && <fieldset disabled={disabled} className="space-y-2"><legend className="font-medium">Настроить обязательную замену теста</legend><p className="text-sm">Настройка фиксирует тест и область банка. До выбора проверенной редакции новые попытки этого теста будут недоступны.</p><label className="block text-sm">Тест курса<select className="block max-w-full rounded border p-2" value={test} onChange={e => setTest(e.target.value)}><option value="">Выберите тест</option>{s.available_tests.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label><label className="block text-sm">Область официального банка<select className="block max-w-full rounded border p-2" value={parent} onChange={e => setParent(e.target.value)}><option value="">Выберите область</option>{s.available_parent_banks.map(x => <option key={x.id} value={x.id}>{x.code} · {x.title}</option>)}</select></label><Button disabled={!test || !parent || disabled} onClick={() => void run(() => configureManagedRtnCourse(scope, test, parent, s.available_parent_banks.find(x => x.id === parent)!.code))}>Настроить замену выбранного теста</Button></fieldset>}
        {s.configured && <><fieldset disabled={disabled} className="space-y-2">
          <legend className="font-medium">Проверка первичного источника</legend>
          <p className="text-sm">Дата официального банка подтверждается первичным документом; дата загрузки и заголовок каталога её не заменяют. Запись проверки неизменяема. Автоматическая загрузка не обязательна при проверенном ручном получении оригинала.</p>
          <label className="block text-sm">Сохранённый оригинал<select className="block max-w-full rounded border p-2" value={source} onChange={e => { setSource(e.target.value); setVerified(false); }}><option value="">Выберите оригинал</option>{s.source_originals.map(x => <option key={x.id} value={x.id}>{x.id} · SHA {x.sha256.slice(0, 12)}</option>)}</select></label>
          {sourceRow && <p className="break-all text-xs">SHA-256: {sourceRow.sha256}</p>}
          <label className="block text-sm">Значение даты<select className="block max-w-full rounded border p-2" value={dateKind} onChange={e => { const next = e.target.value as ManagedRtnOfficialDateKind; setDateKind(next); setVerified(false); if (next === "unknown_date") setDate(""); }}><option value="edition_on">Дата редакции</option><option value="approved_on">Утверждён</option><option value="effective_from">Применяется с</option><option value="unknown_date">Дата редакции не указана в первичном источнике</option></select></label>
          {dateKind !== "unknown_date" ? <label className="block text-sm">Дата официального банка<Input type="date" value={date} onChange={e => { setDate(e.target.value); setVerified(false); }} /></label> : <p role="note" className="text-sm">Официальная дата банка не установлена. Проверьте сам оригинал и актуальность; дату скачивания или заголовок каталога не подставляйте.</p>}
          {dateKind === "unknown_date" && s.minimum_official_edition_on !== null && <p role="note" className="text-sm">Неизвестная дата не удовлетворяет установленному минимуму {s.minimum_official_edition_on}. Проверку можно сохранить, но подключение редакции и новые попытки будут недоступны.</p>}
          <label className="block text-sm">Первичный источник<Input value={url} onChange={e => { setUrl(e.target.value); setVerified(false); }} placeholder="https://…" /></label>
          <label className="block text-sm">Результат проверки актуальности<textarea className="block min-h-20 w-full rounded border p-2" value={note} maxLength={4000} onChange={e => { setNote(e.target.value); setVerified(false); }} /></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)} />{dateKind === "unknown_date" ? "Оригинал, область и нормативная актуальность проверены; дата редакции в подтверждённом первичном источнике не указана. Это не согласие клиента и не подтверждение оплаты." : "Оригинал, дата, область и нормативная актуальность проверены; это не согласие клиента и не подтверждение оплаты."}</label>
          <Button disabled={evidenceDisabled} onClick={() => void run(() => recordManagedRtnSourceEvidence({ parentBankId: s.parent_bank_id!, sourceRevisionId: sourceRow!.id, sha256: sourceRow!.sha256, ...evidenceDate, url, note, accepted: true }))}>Зафиксировать проверку</Button>
          <Button variant="outline" disabled={evidenceDisabled} onClick={() => void run(() => recordManagedRtnSourceEvidence({ parentBankId: s.parent_bank_id!, sourceRevisionId: sourceRow!.id, sha256: sourceRow!.sha256, ...evidenceDate, url, note, accepted: false }))}>Отозвать допуск новых попыток по оригиналу</Button>
        </fieldset>
        <fieldset disabled={disabled} className="space-y-2"><legend className="font-medium">Проверенная учебная редакция</legend><select aria-label="Учебная редакция" className="block max-w-full rounded border p-2" value={release} onChange={e => setRelease(e.target.value)}><option value="">Выберите проверенную редакцию</option>{s.eligible_releases.map(x => <option key={x.binding.release_id} value={x.binding.release_id}>{x.scope.area_code} · {x.scope.question_count} из {x.scope.source_question_count} · {x.dates.official_edition_on ?? "дата источником не указана"}</option>)}</select>{chosen && <ManagedRtnBankPassport passport={chosen} />}<label className="block text-sm">Фактическая область и ограничения охвата<Input value={label} maxLength={240} onChange={e => setLabel(e.target.value)} placeholder="Например: только Б.1.1; неполная программа Б.1" /></label><Button disabled={disabled || !chosen || label.trim().length < 10} onClick={() => void run(() => setManagedRtnCourseBinding(scope, release, label))}>Подключить выбранную редакцию</Button>{s.binding && <Button variant="outline" disabled={disabled} onClick={() => void run(() => setManagedRtnCourseBinding(scope, null, "Новые попытки остановлены администратором"))}>Остановить новые попытки этого теста</Button>}</fieldset></>}
        <Button variant="outline" disabled={disabled} onClick={() => void run(() => setManagedRtnService(organizationId, !s.service_enabled))}>{s.service_enabled ? "Выключить новые попытки организации" : "Включить сервис новых попыток организации"}</Button>
      </div>}
    </details>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
