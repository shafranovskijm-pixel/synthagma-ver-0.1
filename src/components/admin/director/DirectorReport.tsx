import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronRight, CircleAlert,
  Copy, FileCheck2, Flag, MessageSquare, Search, Users, X,
} from "lucide-react";
import layers from "@/assets/director-layers.svg";
import type { WorkspaceMode } from "@/components/workspace/WorkspaceMode";
import { DirectorHero } from "./DirectorHero";
import "./director-report.css";

type Status = { tone: string; status: string };
type Role = Status & {
  name: string;
  full?: string;
  department: string;
  mode: string;
  responsibility: string;
  goal?: string;
  task?: string;
  last: string;
  checked: string;
  value: string;
  measure: string;
  next: string;
  cards: string[];
  url?: string;
};
type Task = Status & {
  id: string;
  title: string;
  summary: string;
  owner: string;
  when: string;
  evidence: string;
  success: string;
  link?: string;
  label?: string;
};
type Decision = {
  id: string;
  title: string;
  brief: string;
  why: string;
  delay: string;
  options: [string, string][];
};

export type DirectorData = {
  asOf: string;
  period: string;
  next: string;
  weekly: string;
  goal: string;
  roles: Record<string, Role>;
  tasks: Task[];
  decision: Decision | null;
  log: [string, string, string][];
  short: [string, string, string, string][];
  long: [string, string, string][];
  stats: Record<string, number | null>;
  focus: string[];
  priorities: string[];
};

type Panel = { kind: "role" | "task"; id: string };
type OpenPanel = (panel: Panel) => void;

function ChatLink({ id, role }: { id: string; role?: Role }) {
  const url = role?.url;
  if (typeof url !== "string" || !/^codex:\/\/threads\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(url)) {
    return <span className="dr-meta">Чат недоступен</span>;
  }
  return (
    <a className="dr-action" href={url} rel="noreferrer">
      <MessageSquare size={16} /> Открыть чат {id} <ArrowUpRight size={15} />
    </a>
  );
}

function Badge({ item }: { item: Status }) {
  return <span className="dr-badge" data-tone={item.tone}>{item.status}</span>;
}

function Detail({ label, children }: { label: string; children?: ReactNode }) {
  return children ? <div className="dr-detail"><h3>{label}</h3><p>{children}</p></div> : null;
}

function Section({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="dr-box">
      <div className="dr-between dr-head"><h2>{title}</h2>{action}</div>
      {children}
    </section>
  );
}

function Timeline({ rows }: { rows: DirectorData["log"] }) {
  return rows.length ? rows.map(([when, title, text], i) => (
    <article className="dr-event" key={i}>
      <span className="dr-caption">{when}</span>
      <h3>{title}</h3>
      <p>{text}</p>
    </article>
  )) : <p className="dr-empty">Записей пока нет</p>;
}

function DecisionCard({ pick, onOpen }: { pick: Decision | null; onOpen: () => void }) {
  return (
    <section className="dr-hero">
      <img src={layers} alt="" className="dr-layers" />
      <div className="dr-hero-label">
        <span><FileCheck2 size={14} />{pick ? "На решение" : "Всё рассмотрено"}</span>
        {pick?.id}
      </div>
      <h2>{pick?.title || "Нет открытых вопросов"}</h2>
      <p>{pick?.brief || "Ход выполнения принятых решений можно проверить в задачах."}</p>
      <button type="button" className="dr-action" onClick={onOpen}>
        {pick ? "Рассмотреть решение" : "Открыть задачи"} <ArrowRight size={17} />
      </button>
    </section>
  );
}

function DecisionForm({ decision, coordinator }: { decision: Decision; coordinator: Role }) {
  const [option, setOption] = useState(0);
  const [draft, setDraft] = useState(decision.options[0]?.[1] ?? "");
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const ref = useRef<HTMLTextAreaElement>(null);
  const name = useId();
  function edit(text: string) {
    setDraft(text);
    setStatus("idle");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      if (ref.current?.value === draft) setStatus("copied");
    } catch {
      ref.current?.focus();
      ref.current?.select();
      setStatus("manual");
    }
  }
  return (
    <section className="dr-box dr-pad dr-stack">
      <fieldset className="dr-options">
        <legend>Ваше решение</legend>
        {decision.options.map(([label, text], i) => (
          <label key={i}>
            <input type="radio" name={name} checked={option === i} onChange={() => { setOption(i); edit(text); }} />
            {label}
          </label>
        ))}
      </fieldset>
      <label className="dr-draft">
        Черновик поручения
        <textarea ref={ref} rows={6} value={draft} onChange={e => edit(e.target.value)} />
      </label>
      <p className="dr-meta" role="status">
        {status === "copied" ? "Скопировано. Вставьте поручение в чат 00 и отправьте."
          : status === "manual" ? "Текст выделен. Скопируйте его вручную и вставьте в чат 00."
          : "Скопируйте текст и отправьте его в чат 00. Пока вы этого не сделали, решение остаётся черновиком."}
      </p>
      <div className="dr-actions">
        <button type="button" className="dr-action dr-primary" onClick={copy} disabled={!draft.trim()}>
          {status === "copied" ? <Check size={16} /> : <Copy size={16} />}
          {status === "copied" ? "Скопировано" : "Скопировать"}
        </button>
        <ChatLink id="00" role={coordinator} />
      </div>
    </section>
  );
}

function Team({ roles, open }: { roles: DirectorData["roles"]; open: OpenPanel }) {
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [status, setStatus] = useState("");
  const people = Object.entries(roles).sort(([a], [b]) => a.localeCompare(b));
  const needle = query.toLowerCase().trim();
  const matches = people.filter(([id, role]) =>
    (!department || role.department === department) &&
    (!status || role.status === status) &&
    [id, role.name, role.full, role.responsibility, role.goal, role.task, role.last, role.next,
      role.mode, ...role.cards].join(" ").toLowerCase().includes(needle)
  );
  return (
    <>
      <div className="dr-filters">
        <label><Search size={17} /><input type="search" placeholder="Роль, номер или задача" aria-label="Поиск по команде"
          value={query} onChange={e => setQuery(e.target.value)} /></label>
        <select aria-label="Направление" value={department} onChange={e => setDepartment(e.target.value)}>
          <option value="">Все направления</option>
          {Array.from(new Set(people.map(([, role]) => role.department))).map(t => <option key={t}>{t}</option>)}
        </select>
        <select aria-label="Состояние" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Все состояния</option>
          {Array.from(new Set(people.map(([, role]) => role.status))).map(t => <option key={t}>{t}</option>)}
        </select>
      </div>
      <div className="dr-between">
        <span className="dr-meta" role="status">Показано {matches.length} из {people.length}</span>
        {(query || department || status) && (
          <button type="button" className="dr-link" onClick={() => { setQuery(""); setDepartment(""); setStatus(""); }}>
            Сбросить фильтры <X size={14} />
          </button>
        )}
      </div>
      <div className="dr-grid">
        {matches.map(([id, r]) => (
          <button type="button" key={id} className="dr-box dr-pad dr-tile" onClick={() => open({ kind: "role", id })}>
            <span className="dr-between">
              <span className="dr-identity">
                <span className="dr-number">{id}</span>
                <span><strong>{r.name}</strong><span className="dr-meta">{r.department} · {r.mode}</span></span>
              </span>
              <Badge item={r} />
            </span>
            <span>{r.responsibility}</span>
            <span className="dr-result"><span className="dr-caption">Последний результат</span>{r.last}</span>
            <span className="dr-between">
              <span className="dr-meta">{r.value}</span>
              <span className="dr-link">Подробнее <ArrowRight size={15} /></span>
            </span>
          </button>
        ))}
      </div>
      {!matches.length && <p className="dr-empty dr-box">По заданным условиям сотрудников не найдено</p>}
    </>
  );
}

function ReportDialog({ panel, back, close, children }: {
  panel: Panel; back?: () => void; close: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    ref.current?.scrollTo(0, 0);
    ref.current?.querySelector<HTMLButtonElement>("[data-close]")?.focus({ preventScroll: true });
  }, [panel]);
  return (
    <dialog ref={ref} className="dr-dialog" aria-labelledby={heading}
      onCancel={close}
      onClick={e => { if (e.target === ref.current && e.clientX < e.currentTarget.getBoundingClientRect().left) close(); }}>
      <div className="dr-between dr-dialog-head">
        {back && <button type="button" aria-label="Назад" onClick={back}><ArrowLeft size={18} /></button>}
        <span id={heading} className="dr-caption">{panel.kind === "role" ? "Сотрудник" : "Задача"} · {panel.id}</span>
        <button type="button" data-close aria-label="Закрыть" onClick={close}><X size={18} /></button>
      </div>
      <div className="dr-stack dr-pad">{children}</div>
    </dialog>
  );
}

export function DirectorReport({ data, tab, navigate, metrics, mode, coverUrl, coverPosition }: {
  data: DirectorData; tab: string; navigate: (tab: string) => void; metrics: ReactNode;
  mode?: WorkspaceMode; coverUrl?: string | null; coverPosition?: string;
}) {
  const { roles, tasks, decision, priorities } = data;
  const [history, setHistory] = useState<Panel[]>([]);
  useEffect(() => setHistory([]), [tab, data.asOf]);
  const panel = history[history.length - 1];
  const open = (p: Panel) => setHistory(prev => [...prev, p]);
  const close = () => setHistory([]);
  const go = (page: string) => { close(); navigate(page); };
  const findTask = (id: string) => tasks.find(t => t.id === id);
  const priorityTasks = priorities.map(findTask).filter((t): t is Task => !!t);
  const others = tasks.filter(t => !priorities.includes(t.id));
  const problem = priorityTasks.find(t => t.tone === "bad") || priorityTasks[0];
  const related = decision && findTask(decision.id);
  const selectedRole = panel?.kind === "role" && roles[panel.id];
  const selectedTask = panel?.kind === "task" && findTask(panel.id);
  const showRole = (id: string) => open({ kind: "role", id });
  const showTask = (id: string) => open({ kind: "task", id });
  const taskRow = (t: Task) => (
    <button type="button" className="dr-row" key={t.id} onClick={() => showTask(t.id)}>
      <span className="dr-meta">{t.id}</span>
      <span className="dr-grow">
        <strong>{t.title}</strong>
        <span className="dr-meta">{roles[t.owner]?.name || t.owner} · {t.when}</span>
      </span>
      <Badge item={t} /><ChevronRight size={16} />
    </button>
  );
  const track = data.short.map(([when, title, id, status], i) => (
    <button key={id + i} type="button" className="dr-row dr-track" onClick={() => showTask(id)} disabled={!findTask(id)}>
      <span className="dr-step" data-current={priorities.includes(id)}>{i + 1}</span>
      <span className="dr-grow"><span className="dr-meta">{when} · {status}</span><strong>{title}</strong></span>
      {findTask(id) && <ChevronRight size={16} />}
    </button>
  ));
  const objective = <div className="dr-note"><Flag size={19} /><Detail label="Цель продукта">{data.goal}</Detail></div>;
  const openPriority = () => go(decision ? "decisions" : "tasks");
  const hero = <DecisionCard pick={decision} onOpen={openPriority} />;

  return (
    <div className={mode?.modern ? "dir-report dr-modern" : "dir-report"}>
      {tab === "director" && (
        <>
          {mode?.modern && (
            <div className="dr-between dr-summary">
              <h2>Обзор</h2>
              <button type="button" onClick={() => go("roadmap")}>
                Дорожная карта <ArrowRight size={16} aria-hidden />
              </button>
            </div>
          )}
          <div className={problem ? "dr-grid dr-top" : undefined}>
            {mode?.modern
              ? <DirectorHero workspaceKey={mode.workspaceKey} decision={decision} onOpen={openPriority}
                  coverUrl={coverUrl} coverPosition={coverPosition} />
              : hero}
            {problem && (
              <article className="dr-box dr-pad dr-problem">
                <div className="dr-between">
                  <span className="dr-alert"><CircleAlert size={18} />Требует внимания</span>
                  <span className="dr-meta">{problem.id}</span>
                </div>
                <h2>{problem.title}</h2>
                <p>{problem.summary}</p>
                <div className="dr-between">
                  <span className="dr-meta">{problem.owner} · {roles[problem.owner]?.name}</span>
                  <button type="button" className="dr-link" onClick={() => showTask(problem.id)}>
                    Что делать <ArrowRight size={15} />
                  </button>
                </div>
              </article>
            )}
          </div>
          {metrics}
          <div className="dr-grid dr-overview">
            <Section title={<><Users size={18} /> Команда <span className="dr-count">{Object.keys(roles).length}</span></>}
              action={<button type="button" className="dr-link" onClick={() => go("team")}>Все сотрудники <ArrowRight size={15} /></button>}>
              {data.focus.map(id => roles[id] && (
                <button key={id} type="button" className="dr-row" onClick={() => showRole(id)}>
                  <span className="dr-number">{id}</span>
                  <span className="dr-grow"><strong>{roles[id].name}</strong>
                    <span className="dr-meta dr-preview">{roles[id].last}</span></span>
                  <Badge item={roles[id]} /><ChevronRight size={16} />
                </button>
              ))}
            </Section>
            <div className="dr-stack">
              <Section title="Ближайшие 30 дней"
                action={<button type="button" className="dr-link" onClick={() => go("roadmap")}>Весь план <ArrowRight size={15} /></button>}>
                {track}
              </Section>
              {objective}
            </div>
          </div>
        </>
      )}
      {tab === "decisions" && (
        <>
          {decision ? (
            <div className="dr-grid dr-overview">
              <div className="dr-stack">
                <section className="dr-box dr-pad dr-stack">
                  <span className="dr-caption">На решение · {decision.id}</span>
                  <h2>{decision.title}</h2>
                  <p>{decision.brief}</p>
                  <div className="dr-note"><Detail label="Рекомендация руководителя">{decision.why}</Detail></div>
                  <Detail label="Что проверили">{related?.evidence}</Detail>
                  <Detail label="Как оценим результат">{related?.success}</Detail>
                  <Detail label="Цена отсрочки">{decision.delay}</Detail>
                  {related && <button type="button" className="dr-link" onClick={() => showTask(related.id)}>
                    Задача и ответственный <ArrowRight size={15} />
                  </button>}
                </section>
              </div>
              <DecisionForm key={decision.id + data.asOf} decision={decision} coordinator={roles["00"]} />
            </div>
          ) : hero}
          <Section title="Принятые решения"><Timeline rows={data.log} /></Section>
        </>
      )}
      {tab === "team" && <Team roles={roles} open={open} />}
      {tab === "roadmap" && (
        <>
          {objective}
          <div className="dr-grid dr-overview">
            <Section title="План на 30 дней">{track}</Section>
            <Section title="План на 18 месяцев"><Timeline rows={data.long} /></Section>
          </div>
        </>
      )}
      {tab === "tasks" && (
        <>
          {!!priorityTasks.length && <Section title="В фокусе">{priorityTasks.map(taskRow)}</Section>}
          {!!others.length && <Section title="На контроле">{others.map(taskRow)}</Section>}
          {!tasks.length && <p className="dr-box dr-empty">Открытых задач пока нет</p>}
        </>
      )}
      {panel && (
        <ReportDialog panel={panel} close={close}
          back={history.length > 1 ? () => setHistory(prev => prev.slice(0, -1)) : undefined}>
          {selectedRole && (
            <>
              <h2>{selectedRole.full || selectedRole.name}</h2>
              <div className="dr-between"><Badge item={selectedRole} /><span className="dr-meta">{selectedRole.department} · {selectedRole.mode}</span></div>
              <Detail label="За что отвечает">{selectedRole.responsibility}</Detail>
              <Detail label="Рабочая цель">{selectedRole.goal || selectedRole.task}</Detail>
              <Detail label="Последний результат">{selectedRole.last}</Detail>
              <div className="dr-note">
                <div><span className="dr-caption">Показатель роли</span><Detail label={selectedRole.value}>{selectedRole.measure}</Detail></div>
              </div>
              <Detail label="Следующий шаг">{selectedRole.next}</Detail>
              {!!selectedRole.cards.length && <Section title="Связанные задачи">
                {selectedRole.cards.map(findTask).map(t => t && taskRow(t))}
              </Section>}
              <span className="dr-meta">Последняя проверка · {selectedRole.checked}. Открытие чата не запускает цель.</span>
              <ChatLink id={panel.id} role={selectedRole} />
            </>
          )}
          {selectedTask && (
            <>
              <h2>{selectedTask.title}</h2>
              <div className="dr-between"><Badge item={selectedTask} /><span className="dr-meta">{selectedTask.when}</span></div>
              <p>{selectedTask.summary}</p>
              <Detail label="Что проверили">{selectedTask.evidence}</Detail>
              <div className="dr-note"><Detail label="Что нужно подтвердить">{selectedTask.success}</Detail></div>
              <span className="dr-caption">Ответственный</span>
              <button type="button" className="dr-row dr-owner" onClick={() => showRole(selectedTask.owner)} disabled={!roles[selectedTask.owner]}>
                <span className="dr-number">{selectedTask.owner}</span>
                <strong className="dr-grow">{roles[selectedTask.owner]?.name || "Роль не найдена"}</strong>
                <ChevronRight size={16} />
              </button>
              {decision?.id === selectedTask.id && tab !== "decisions" && <button type="button" className="dr-action dr-primary" onClick={() => go("decisions")}>
                Рассмотреть решение <ArrowRight size={16} />
              </button>}
            </>
          )}
        </ReportDialog>
      )}
    </div>
  );
}
