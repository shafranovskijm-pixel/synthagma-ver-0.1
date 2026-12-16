import { useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, ChevronDown, ExternalLink, Search } from "lucide-react";

type Topic = { title: string; body: string; ref: string; url?: string };
type Guide = { version: 1; date: string; heading: string; sections: Topic[]; practice?: string };

function dated(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
function label(value: unknown, max: number) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function source(href?: string) {
  if (typeof href !== "string" || href.length > 1000) return;
  try {
    const url = new URL(href);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
      /(^|\.)(consultant\.ru|pravo\.gov\.ru|mchs\.gov\.ru|gosnadzor\.ru|gost\.ru|garant\.ru)$/.test(url.hostname))
      return url.href;
  } catch { /* The reference still works as plain text. */ }
}

export function readStudyGuide(content?: string | null): Guide | null {
  if (!content || content.length > 500000 || !content.includes('"studyGuide"')) return null;
  try {
    const g = JSON.parse(content)?.studyGuide;
    if (g?.version !== 1 || !dated(g.date) || !label(g.heading, 250) ||
        (g.practice != null && !label(g.practice, 1800)) ||
        !Array.isArray(g.sections) || g.sections.length < 1 || g.sections.length > 500) return null;
    if (!g.sections.every((s: Topic) => s && label(s.title, 300) && label(s.body, 3500) && label(s.ref, 520))) return null;
    return g;
  } catch { return null; }
}

// Rebuilding the legacy slider/test payload must not discard a separate guide.
export function preserveStudyGuide(previous: string | null | undefined, next: string): string {
  const guide = readStudyGuide(previous);
  if (!guide || previous === next || readStudyGuide(next)) return next;
  let obj: unknown;
  try {
    obj = next.trim() ? JSON.parse(next) : {};
  } catch {
    // A legacy free-text payload has no JSON extension point.
    return next;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj) || "studyGuide" in obj) return next;
  return JSON.stringify({ ...obj, studyGuide: guide });
}

const norm = (s:string) => s.trim().toLocaleLowerCase("ru").replace(/ё/g, "е");

function Topics({guide, links}: {guide:Guide;links:boolean}) {
  const [filter,setFilter] = useState("");
  const [page,setPage] = useState(0);
  const counter = useRef<HTMLParagraphElement>(null);
  const move = (to: number) => { setPage(to); counter.current?.focus(); };
  const matches = useMemo(() => guide.sections.filter(t =>
    norm([t.title, t.body, t.ref].join(" ")).includes(norm(filter))), [guide,filter]);
  const count = Math.ceil(matches.length/5);
  const start = page * 5;
  return <div className="space-y-4 pt-4">
    {guide.sections.length > 5 && <label className="flex min-w-0 items-center gap-2 rounded-xl border bg-background px-3">
      <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input type="search" className="h-11 w-full min-w-0 bg-transparent text-base" aria-label="Поиск по материалу"
        value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}} placeholder="Найти тему или норму" />
    </label>}
    <p ref={counter} tabIndex={-1} aria-live="polite" className="text-xs text-muted-foreground">
      {matches.length ? "Темы " + (start + 1) + "–" + Math.min(start+5,matches.length) + " из " + matches.length
        : "Тема не найдена. Сократите запрос или очистите поиск."}
    </p>
    {matches.slice(start,start+5).map((item,i)=>{
      const href = links && source(item.url);
      return <article key={start+i} className="border-l-2 border-primary/40 pl-3 [overflow-wrap:anywhere]">
        <h3 className="font-semibold">{item.title}</h3>
        <p className="my-1 whitespace-pre-line text-sm leading-relaxed">{item.body}</p>
        {href ? <a href={href} className="text-xs font-medium text-primary underline underline-offset-2" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
          {item.ref} <ExternalLink className="inline size-3" aria-hidden="true" />
        </a> : <span className="text-xs text-muted-foreground">{item.ref}</span>}
      </article>;
    })}
    {count > 1 && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <button className="min-h-11 rounded-xl border px-3 disabled:opacity-40" type="button" disabled={page===0} onClick={()=>move(page-1)}>Назад</button>
      <span>{page+1} / {count}</span>
      <button className="min-h-11 rounded-xl bg-primary px-3 text-primary-foreground disabled:opacity-40" type="button" disabled={page>=count-1} onClick={()=>move(page+1)}>Далее</button>
    </div>}
    {guide.practice && !filter && <aside className="rounded-xl bg-primary/5 p-3 text-sm leading-relaxed">
      <h3 className="mb-1 font-semibold">Проверьте себя</h3>{guide.practice}
    </aside>}
  </div>;
}

// Supplied as part of the current lesson. Never fetch questions, attempts or answer keys.
export function CourseStudyGuide({content,mode="test",links=true,children}:{
  content?: string|null; mode?:"test"|"lesson"|"editor"; links?:boolean; children?:ReactNode;
}) {
  const guide=useMemo(()=>readStudyGuide(content),[content]);
  if (!guide) return <>{children}</>;
  const date = guide.date.split("-").reverse().join(".");
  const body=<Topics key={guide.date + guide.heading + guide.sections.length} guide={guide} links={links} />;
  const heading=<span className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
    <span className="font-semibold">{mode === "lesson" ? guide.heading : "Материалы к тесту"}</span>
    <span className="text-xs text-muted-foreground">Обновлено {date} · Тем в разделе — {guide.sections.length}</span>
  </span>;
  return <div className="min-w-0 space-y-3">
    {mode === "lesson" ? <section aria-label={guide.heading} className="rounded-2xl border bg-card p-4 sm:p-6">
      <h2 className="flex items-center gap-3"><BookOpen className="size-5 shrink-0 text-primary" aria-hidden="true" />{heading}</h2>
      {body}
    </section> : <details className="group rounded-xl border bg-card px-4">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3">
        <BookOpen className="size-5 shrink-0 text-primary" aria-hidden="true" />{heading}
        <ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden="true"/>
      </summary>
      <div className="border-t pb-4"><p className="pt-3 text-sm font-semibold">{guide.heading}</p>{body}</div>
    </details>}
    {mode==="editor" && children && <><p className="text-sm text-muted-foreground">Ученик видит пособие. Изменения исходных слайдов не обновляют его автоматически.</p>{children}</>}
  </div>;
}

