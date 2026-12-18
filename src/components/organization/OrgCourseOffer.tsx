import { useEffect, useState } from "react";
import {
  ArrowDown, ArrowUp, Check, Copy, ExternalLink, FileText, Inbox,
  Loader2, RefreshCw, Search, Undo2, X,
} from "lucide-react";
import {
  courseOfferUrl, loadOfferManager, markCourseQuote, saveCourseOffer, type CourseOfferManager,
} from "@/api/courseOffers";
import { loadOrganizationShowcase, type OrganizationShowcaseData } from "@/api/organizationShowcase";
import { MARKETPLACE_ORG_ID } from "@/constants/marketplace";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const MAX_COURSES = 100;
type Scope = { organizationId: string; actor: string; slug: string };
type Source = { manager: CourseOfferManager; courses: OrganizationShowcaseData["courses"] };
type Quote = CourseOfferManager["requests"][number];

// The settings panel supplies the authorised actor. Never reuse private requests across scopes.
export function OrgCourseOffer({ organizationId, actor, slug }: Scope) {
  if (!actor || !slug || !organizationId || organizationId === MARKETPLACE_ORG_ID) return null;
  return <OfferPanel key={JSON.stringify([organizationId, actor, slug])} org={organizationId} slug={slug} />;
}

function OfferPanel({ org, slug }: { org: string; slug: string }) {
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<Source | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    Promise.all([loadOfferManager(org), loadOrganizationShowcase(slug)])
      .then(([manager, store]) => {
        if (!current) return;
        if (!store || store.is_platform || store.public_slug !== slug) {
          setFailed(true);
          return;
        }
        setSource({ manager, courses: store.courses });
      })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [org, slug, attempt]);

  function reload() {
    setSource(null);
    setFailed(false);
    setAttempt(n => n + 1);
  }

  return (
    <Card className="min-w-0 overflow-hidden rounded-2xl">
      <CardHeader className="gap-1 p-4 sm:p-6">
        <CardTitle className="flex items-center gap-2 text-lg">
          <FileText aria-hidden className="h-5 w-5 shrink-0 text-primary" />
          Коммерческое предложение
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Выберите курсы для отдельной страницы с кнопкой «Запросить стоимость».
          После обновления все получатели увидят новую подборку по той же ссылке.
          Общая витрина и цены курсов останутся прежними.
        </p>
      </CardHeader>
      <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
        {failed ? (
          <div role="alert" className="space-y-2 text-sm">
            <p>Не удалось загрузить предложение. Проверьте доступ к настройкам центра и подключение.</p>
            <Button type="button" variant="outline" onClick={reload}>Повторить загрузку</Button>
          </div>
        ) : source ? (
          <OfferEditor org={org} slug={slug} source={source} reload={reload} />
        ) : <p role="status" className="text-sm text-muted-foreground">Загружаем курсы и запросы…</p>}
      </CardContent>
    </Card>
  );
}

function OfferEditor({ org, slug, source, reload }: {
  org: string; slug: string; source: Source; reload: () => void;
}) {
  const { manager, courses } = source;
  const byId = new Map(courses.map(c => [c.id, c]));
  const [saved, setSaved] = useState(() => ({
    active: manager.active, revision: manager.revision, ids: manager.course_ids,
  }));
  const savedVisible = saved.ids.filter(id => byId.has(id));
  const missing = saved.ids.length - savedVisible.length;
  const [ids, setIds] = useState(() => savedVisible);
  const [ordered, setOrdered] = useState(false);
  const [search, setSearch] = useState("");
  const [confirmOff, setConfirmOff] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const changed = ids.length !== savedVisible.length || ids.some((id, i) => id !== savedVisible[i]);
  const canShare = saved.active && savedVisible.length > 0 && !changed && !conflict && !saving && !confirmOff;
  const url = courseOfferUrl(slug);
  const query = search.trim().toLocaleLowerCase("ru");
  const rows = ordered
    ? ids.map(id => byId.get(id)!)
    : courses.filter(c => !query || c.title.toLocaleLowerCase("ru").includes(query));

  function edit(next: string[]) {
    setNotice("");
    setCopyFailed(false);
    setIds(next);
    if (!next.length) setOrdered(false);
  }

  function move(index: number, offset: number) {
    const target = index + offset;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    edit(next);
  }

  async function save(active: boolean) {
    if (saving || conflict || refreshing || (active && (!ids.length || ids.length > MAX_COURSES))) return;
    setNotice("");
    setError("");
    setSaving(true);
    setConfirmOff(false);
    // Turning off a link never publishes or saves an unfinished selection.
    const next = active ? ids : savedVisible;
    try {
      const revision = await saveCourseOffer(org, next, active, saved.revision);
      setSaved({ ids: next, revision, active });
      setNotice(active ? "Подборка опубликована." : "Ссылка отключена. Запросы сохранены.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить подборку.");
      setConflict(true);
    } finally {
      setSaving(false);
    }
  }

  async function copyLink() {
    if (!canShare) return;
    setNotice("");
    try {
      await navigator.clipboard.writeText(url);
      setCopyFailed(false);
      setNotice("Ссылка на предложение скопирована.");
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-xl border border-primary/15 bg-primary/5 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-sm font-medium">
            <span className={cn("h-2 w-2 rounded-full", saved.active && savedVisible.length ? "bg-emerald-500" : "bg-muted-foreground/50")} />
            {saved.active ? savedVisible.length ? "Опубликовано" : "Нет доступных курсов" : "Ссылка отключена"}
          </span>
          {changed && <span className="text-xs text-muted-foreground">Изменения не сохранены</span>}
        </div>
        {canShare && (
          <>
            <p className="select-all break-all text-sm text-muted-foreground">{url}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={copyLink}>
                <Copy aria-hidden />Копировать ссылку
              </Button>
              <Button variant="outline" asChild className="rounded-xl">
                <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden />Открыть предложение</a>
              </Button>
            </div>
            {copyFailed && <p role="alert" className="text-sm">Выделите и скопируйте адрес выше вручную.</p>}
          </>
        )}
        {saved.active && changed && !conflict && (
          <p className="text-sm text-muted-foreground">До сохранения получатели видят предыдущую версию.</p>
        )}
        {!saved.active && <p className="text-sm text-muted-foreground">Ссылка появится после публикации.</p>}
        {missing > 0 && (
          <p role="status" className="text-sm">
            Скрытых или снятых с публикации курсов — {missing}. Получатели их не видят.
            При сохранении они будут исключены из подборки.
          </p>
        )}
      </div>

      <fieldset disabled={saving || confirmOff || conflict} className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold" aria-live="polite">Выбрано {ids.length} из {MAX_COURSES}</h4>
          <div className="flex flex-wrap items-center gap-1">
            <Button type="button" size="sm" variant={ordered ? "secondary" : "outline"} className="rounded-xl"
              disabled={!ids.length} aria-pressed={ordered} onClick={() => setOrdered(!ordered)}>
              {ordered ? "Все курсы" : "Порядок показа"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={!ids.length}
              onClick={() => edit([])}>Очистить выбор</Button>
          </div>
        </div>
        {!ordered && courses.length > 0 && (
          <div className="relative">
            <Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input type="search" className="rounded-xl pl-9" aria-label="Поиск курса для предложения"
              placeholder="Поиск по названию" value={search} onChange={event => setSearch(event.target.value)} />
          </div>
        )}
        {!courses.length ? (
          <p className="text-sm text-muted-foreground">Опубликуйте хотя бы один курс в общей витрине центра.</p>
        ) : !rows.length ? (
          <p className="text-sm text-muted-foreground">По этому названию ничего не найдено.</p>
        ) : (
          <ul aria-label={ordered ? "Порядок курсов" : "Курсы витрины"}
            className="max-h-80 divide-y overflow-y-auto rounded-xl border">
            {rows.map((course, index) => {
              const selected = ids.includes(course.id);
              return (
                <li key={course.id} className={cn("flex items-center gap-2 px-3 text-sm", selected && "bg-primary/5")}>
                  {ordered ? (
                    <>
                      <span className="tabular-nums text-muted-foreground">{index + 1}</span>
                      <span className="min-w-0 flex-1 py-3 [overflow-wrap:anywhere]">{course.title}</span>
                      <div className="flex shrink-0">
                        <Button type="button" size="icon" variant="ghost" aria-label={"Выше — " + course.title}
                          disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
                        <Button type="button" size="icon" variant="ghost" aria-label={"Ниже — " + course.title}
                          disabled={index === ids.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
                        <Button type="button" size="icon" variant="ghost" aria-label={"Убрать — " + course.title}
                          onClick={() => edit(ids.filter(id => id !== course.id))}><X /></Button>
                      </div>
                    </>
                  ) : (
                    <label className="flex min-h-12 w-full cursor-pointer items-center gap-3 py-3">
                      <input type="checkbox" aria-label={course.title} checked={selected} className="h-5 w-5 shrink-0 accent-primary"
                        disabled={!selected && ids.length >= MAX_COURSES}
                        onChange={() => edit(selected ? ids.filter(id => id !== course.id) : [...ids, course.id])} />
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{course.title}</span>
                      {selected && <span aria-hidden className="text-xs font-medium text-primary">{ids.indexOf(course.id) + 1}</span>}
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {ids.length >= MAX_COURSES && <p className="text-sm text-muted-foreground">В подборке может быть до 100 курсов.</p>}
      </fieldset>

      {conflict ? (
        <div role="alert" className="space-y-2 text-sm">
          <p>{error || "Другой сотрудник изменил предложение."} При загрузке сохранённой версии локальные изменения сбросятся.</p>
          <Button type="button" variant="outline" className="h-auto whitespace-normal rounded-xl" onClick={reload}>
            Загрузить сохранённую версию
          </Button>
        </div>
      ) : confirmOff ? (
        <div className="space-y-2 text-sm">
          <p>Закрыть страницу для всех получателей ссылки? Сохранятся запросы и доступные курсы из опубликованной версии.</p>
          {changed && <p>Последние изменения останутся в редакторе до ухода со страницы.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" onClick={() => save(false)}>Подтвердить отключение</Button>
            <Button type="button" variant="outline" onClick={() => setConfirmOff(false)}>Отмена</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" className="h-auto min-h-10 whitespace-normal rounded-xl"
            disabled={saving || refreshing || !ids.length || (saved.active && !changed && !missing)} onClick={() => save(true)}>
            {saving ? <Loader2 aria-hidden className="animate-spin" /> : <Check aria-hidden />}
            {saved.active ? "Обновить подборку" : "Опубликовать подборку"}
          </Button>
          {changed && <Button type="button" variant="outline" className="rounded-xl" disabled={saving}
            onClick={() => edit(savedVisible)}>Отменить изменения</Button>}
          {saved.active && <Button type="button" variant="ghost" className="rounded-xl text-destructive"
            disabled={saving || refreshing} onClick={() => setConfirmOff(true)}>Отключить ссылку</Button>}
        </div>
      )}
      {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
      <QuoteInbox org={org} initial={manager.requests} revision={saved.revision} disabled={saving || confirmOff}
        onRefreshing={setRefreshing} onConflict={() => setConflict(true)} />
    </div>
  );
}

function QuoteInbox({ org, initial, revision, disabled, onConflict, onRefreshing }: {
  org: string; initial: Quote[]; revision: number; disabled: boolean;
  onConflict: () => void; onRefreshing: (value: boolean) => void;
}) {
  const [requests, setRequests] = useState(initial);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const fresh = requests.filter(r => !r.handled).length;
  const busy = disabled || !!pending;

  async function update(request?: Quote) {
    if (busy) return;
    if (!request) onRefreshing(true);
    setPending(request?.id || "refresh");
    setError("");
    try {
      if (request) {
        await markCourseQuote(org, request.id, !request.handled);
        setRequests(rows => rows.map(row => row.id === request.id ? { ...row, handled: !row.handled } : row));
      } else {
        const latest = await loadOfferManager(org);
        setRequests(latest.requests);
        if (latest.revision !== revision) onConflict();
      }
    } catch {
      if (!request) setRequests([]);
      setError(request ? "Не удалось изменить статус. Обновите запросы." : "Не удалось получить запросы. Проверьте доступ и повторите.");
    } finally {
      setPending("");
      if (!request) onRefreshing(false);
    }
  }

  return (
    <section aria-label="Запросы стоимости" className="space-y-3 border-t pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex flex-wrap items-center gap-2 font-semibold">
          <Inbox className="h-5 w-5 text-primary" aria-hidden />Запросы стоимости
          {fresh > 0 && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">Новых — {fresh}</span>}
        </h4>
        <Button type="button" variant="outline" size="sm" className="rounded-xl" disabled={busy} onClick={() => update()}>
          <RefreshCw aria-hidden className={pending === "refresh" ? "animate-spin" : ""} />Обновить запросы
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!error && !requests.length && (
        <p className="text-sm text-muted-foreground">Здесь появятся запросы с вашей страницы предложения.</p>
      )}
      <ul className="max-h-96 space-y-2 overflow-y-auto">
        {requests.map(row => (
          <li key={row.id} className="space-y-2 rounded-xl border p-3 text-sm [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className={row.handled ? "text-muted-foreground" : "font-medium text-primary"}>
                {row.handled ? "Обработано" : "Новый запрос"}
              </span>
              <time className="text-muted-foreground" dateTime={row.created_at}>
                {new Date(row.created_at).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}
              </time>
            </div>
            <p className="font-medium">{row.course_title}</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p>{row.name} · {row.people} чел.</p>
                <p className="select-all text-muted-foreground">{row.email}</p>
              </div>
              <Button type="button" variant="outline" size="sm" className="rounded-xl" disabled={busy}
                onClick={() => update(row)}>
                {row.handled ? <><Undo2 aria-hidden />Вернуть в новые</> : <><Check aria-hidden />Обработано</>}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
