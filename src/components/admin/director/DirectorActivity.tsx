import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, History, RefreshCw, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import "./DirectorActivity.css";

const FILTERS = [
  ["all", "Все"],
  ["day", "Вход за 24 часа"],
  ["week", "Вход за 7 суток"],
  ["recent", "Посещение за 5 минут"],
] as const;
const PAGE_SIZE = 30;
type Filter = typeof FILTERS[number][0];
type Props = { openOrg: (id: string) => void; initialFilter?: Filter; enabled?: boolean };
type Visit = {
  user_id: string;
  name: string;
  organization_id: string | null;
  organization: string | null;
  last_sign_in_at: string | null;
  last_visit_at: string | null;
};
type Page = { rows: Visit[]; total: number };
type Query = { search: string; filter: Filter; page: number };
type Result = { query: Query; data: Page | "error" | "denied" };

// Narrow local contract until the generated Supabase types include this RPC.
const visits = supabase as unknown as {
  rpc(name: "director_visits", args: { p_search: string; p_filter: Filter; p_page: number }): {
    abortSignal(signal: AbortSignal): PromiseLike<{ data: Page | null; error: { code?: string } | null }>;
  };
};

const dateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
});

function VisitTime({ value }: { value: string | null }) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? <time dateTime={date.toISOString()}>{dateTime.format(date)}</time>
    : <span className="dir-activity-muted">Нет отметки</span>;
}

export function DirectorActivity({ openOrg, initialFilter = "all", enabled = true }: Props) {
  const { user, userRole, loading, authError } = useAuth();
  if (!enabled) return null;
  if (loading) return <p role="status">Проверяем доступ…</p>;
  if (!user || userRole !== "admin" || authError) return <p role="alert">Нет доступа к активности.</p>;
  // Drop all names and search state on account changes. The RPC checks the owner's right.
  return <ActivityList key={user.id + ":" + initialFilter} openOrg={openOrg} initialFilter={initialFilter} />;
}

function ActivityList({ openOrg, initialFilter = "all" }: Props) {
  const panel = useRef<HTMLElement>(null);
  const [query, setQuery] = useState<Query>({ search: "", filter: initialFilter, page: 0 });
  const [result, setResult] = useState<Result | null>(null);
  const { search, filter, page } = query;
  const data = result?.query === query ? result.data : null;
  const refresh = () => setQuery(current => ({ ...current }));
  const changeSearch = (value: string) => setQuery(current => ({ ...current, search: value, page: 0 }));
  const changePage = (next: number) => {
    panel.current?.scrollIntoView({ block: "start" });
    setQuery({ ...query, page: next });
  };

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timeout: number | undefined;
    const load = async () => {
      timeout = window.setTimeout(() => {
        if (signal.aborted) return;
        controller.abort();
        setResult({ query, data: "error" });
      }, 20000);
      try {
        const { data: response, error } = await visits.rpc("director_visits", {
          p_search: search.trim(), p_filter: filter, p_page: page,
        }).abortSignal(signal);
        if (signal.aborted) return;
        if (error || response === null) {
          setResult({ query, data: !error || error.code === "42501" ? "denied" : "error" });
        } else if (!Number.isSafeInteger(response.total) || response.total < 0 || !Array.isArray(response.rows)) {
          setResult({ query, data: "error" });
        } else if (page > 0 && page * PAGE_SIZE >= response.total) {
          // A time window can shrink while the last page is open.
          setQuery(current => current === query
            ? { ...query, page: Math.max(0, Math.ceil(response.total / PAGE_SIZE) - 1) } : current);
        } else {
          setResult({ query, data: response });
        }
      } catch {
        if (!signal.aborted) setResult({ query, data: "error" });
      } finally {
        window.clearTimeout(timeout);
      }
    };
    const timer = window.setTimeout(load, search.trim() ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query, search, filter, page]);

  const ready = data && typeof data === "object" ? data : null;
  const pages = ready ? Math.ceil(ready.total / PAGE_SIZE) : 0;
  const range = ready && ready.total > 0
    ? (page * PAGE_SIZE + 1) + "–" + (page * PAGE_SIZE + ready.rows.length) + " из " + ready.total.toLocaleString("ru-RU")
    : "";
  return (
    <section ref={panel} className="dir-activity" aria-label="Активность пользователей">
      <div className="dir-activity-tools">
        <div className="dir-activity-bar">
          <div className="dir-activity-search">
            <Search size={17} aria-hidden />
            <input type="text" value={search} autoComplete="off" spellCheck={false}
              aria-label="Поиск по имени или организации" placeholder="Имя или организация"
              onChange={event => changeSearch(event.target.value)} />
            {search && <button type="button" aria-label="Очистить поиск" onClick={() => changeSearch("")}><X size={16} aria-hidden /></button>}
          </div>
          <button type="button" className="dir-activity-btn" onClick={refresh} disabled={!data} aria-label="Обновить активность">
            <RefreshCw size={15} aria-hidden /><span>Обновить</span>
          </button>
        </div>
        <div className="dir-activity-filters" role="group" aria-label="Период и вид активности">
          {FILTERS.map(([key, label]) => (
            <button type="button" key={key} aria-pressed={filter === key}
              onClick={() => setQuery({ ...query, filter: key, page: 0 })}>{label}</button>
          ))}
        </div>
        <div className="dir-activity-info">
          <span>Вход отмечается при авторизации, посещение — при активности на сайте. Время местное.</span>
          <strong aria-live="polite">{range}</strong>
        </div>
      </div>
      {!data && <p className="dir-activity-notice" role="status">Загружаем активность…</p>}
      {(data === "error" || data === "denied") && (
        <div className="dir-activity-notice" role="alert">
          {data === "denied" ? "Нет доступа к активности." : "Не удалось загрузить активность."}
          <button type="button" className="dir-activity-btn" onClick={refresh}>Повторить</button>
        </div>
      )}
      {ready && !ready.rows.length && (
        <div className="dir-activity-notice" role="status">
          {search.trim() || filter !== "all" ? <>
            Пользователи с такими условиями не найдены.
            <button type="button" className="dir-activity-btn"
              onClick={() => setQuery({ search: "", filter: "all", page: 0 })}>Сбросить фильтры</button>
          </> : "Отметок активности пока нет."}
        </div>
      )}
      {ready && ready.rows.length > 0 && (
        <table aria-label="Последний вход и посещение">
          <thead><tr>
            <th scope="col">Пользователь</th><th scope="col">Организация</th>
            <th scope="col">Последний вход</th><th scope="col">Последнее посещение</th>
            <th scope="col" aria-label="Действия" />
          </tr></thead>
          <tbody>
            {ready.rows.map(row => (
              <tr key={row.user_id}>
                <th scope="row">{row.name?.trim() || "Имя не указано"}</th>
                <td>{row.organization_id
                  ? <button type="button" className="dir-activity-org" onClick={() => openOrg(row.organization_id!)}>
                      {row.organization?.trim() || "Открыть организацию"}
                    </button>
                  : <span className="dir-activity-muted">{row.organization || "Без организации"}</span>}</td>
                <td data-label="Последний вход"><VisitTime value={row.last_sign_in_at} /></td>
                <td data-label="Последнее посещение"><VisitTime value={row.last_visit_at} /></td>
                <td><Link to={"/admin/user/" + encodeURIComponent(row.user_id) + "?studentSection=activity"}
                  className="dir-activity-history" aria-label={"История пользователя " + (row.name || "без имени")}>
                  <History size={15} aria-hidden />История
                </Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pages > 1 && (
        <nav className="dir-activity-pages" aria-label="Страницы активности">
          <button type="button" className="dir-activity-btn" disabled={page === 0} aria-label="Предыдущая страница"
            onClick={() => changePage(page - 1)}><ChevronLeft size={17} aria-hidden />Назад</button>
          <span>Страница {page + 1} из {pages}</span>
          <button type="button" className="dir-activity-btn" disabled={page + 1 >= pages} aria-label="Следующая страница"
            onClick={() => changePage(page + 1)}>Далее<ChevronRight size={17} aria-hidden /></button>
        </nav>
      )}
    </section>
  );
}
