import { useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, Check, FilePenLine, NotebookPen, Save, Trash2 } from "lucide-react";
import { ATLAS_NOTE_LIMIT, atlasNoteKey, readAtlasNote, writeAtlasNote } from "./atlasNotes";
import "./notebook.css";

interface NotebookProps {
  scope: string;
  lessons: Array<{ id: string; title: string; type: string }>;
  active: number;
  canOpen: (index: number) => boolean;
  onOpen: (index: number) => void;
}

type Draft = { id: string; text: string; base: string | null };

const problems = {
  unavailable: "Браузер запретил доступ к записям. Проверьте настройки хранилища и повторите попытку.",
  full: "Недостаточно места в браузере. Скопируйте текст перед выходом.",
  locked: "Доступ к уроку изменился. Откройте список доступных занятий.",
  invalid: "Не удалось проверить формат записи. Содержимое в браузере оставлено без изменений.",
  conflict: "Запись изменилась в другой вкладке. Проверьте сохранённую версию.",
};

export function AtlasNotebook(props: NotebookProps) {
  if (!props.scope?.trim()) return <p role="status">Тетрадь доступна после подтверждения зачисления.</p>;
  // A change of student, course, enrolment or epoch discards all in-memory UI state.
  return <NotebookSession key={props.scope} {...props} />;
}

function NotebookSession({ scope, lessons, active, canOpen, onOpen }: NotebookProps) {
  const header = useId();
  const input = useId();
  const [rev, refresh] = useReducer((x: number) => x + 1, 0);
  const [chosen, choose] = useState<{ from: string; id: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);
  const [removeVersion, setRemoveVersion] = useState<string | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);

  const ids = new Set<string>(), duplicates = new Set<string>();
  for (const { id } of lessons) {
    if (ids.has(id)) duplicates.add(id);
    ids.add(id);
  }
  const available = lessons.map((lesson, index) => ({ ...lesson, index }))
    .filter(({ id, index }) => !!id?.trim() && !duplicates.has(id) && canOpen(index));
  const current = available.find(l => l.index === active) ?? available[0];
  const selected = available.find(l => l.id === (draft?.id ?? (chosen?.from === current?.id ? chosen?.id : null))) ?? current;
  const activeDraft = draft?.id === selected?.id ? draft : null;
  const openIds = JSON.stringify(available.map(l => l.id));
  const keys = useMemo<string[]>(() => JSON.parse(openIds), [openIds]);
  const notes = useMemo(() => new Map(
    keys.map(id => [id, readAtlasNote(scope, id)] as const),
  ), [keys, rev, scope]);

  const access = useRef<((id: string) => boolean) | null>(null);
  useLayoutEffect(() => {
    access.current = id => selected?.id === id && canOpen(selected.index) && lessons[selected.index]?.id === id;
    return () => { access.current = null; };
  });
  useEffect(() => {
    const watches = new Set(keys.map(id => atlasNoteKey(scope, id)));
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || watches.has(e.key)) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
    };
  }, [keys, scope]);
  useEffect(() => {
    setDraft(old => old && keys.includes(old.id) ? old : null);
    setRemoveVersion(null);
    setProblem("");
  }, [keys, current?.id]);
  const dirty = !!activeDraft;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!selected) return <p role="status">Пока нет доступных занятий для записей.</p>;
  const saved = notes.get(selected.id)!;
  const ready = saved.status === "ready";
  const removing = ready && !!removeVersion && removeVersion === saved.raw;
  const conflict = activeDraft && ready && activeDraft.base !== saved.raw;
  const noteList = available.filter(l => {
    const note = notes.get(l.id);
    return note?.status === "ready" && note.raw !== null;
  });
  const tasks = available.filter(l => l.type === "homework");

  function go(index: number, edit = false) {
    const lesson = available.find(l => l.index === index);
    if (!lesson || !canOpen(index)) { refresh(); return; }
    if (pending || activeDraft) {
      setProblem("Сначала сохраните запись или отмените правки.");
      editor.current?.focus();
      return;
    }
    if (!edit) { onOpen(index); return; }
    setProblem(""); setRemoveVersion(null);
    choose({ from: current.id, id: lesson.id });
    editor.current?.focus();
  }

  async function commit(text: string | null) {
    if (!ready || conflict || pending) return;
    const id = selected.id;
    setPending(true);
    setProblem("");
    const result = await writeAtlasNote(scope, id, saved.raw, text,
      () => access.current?.(id) === true);
    if (!access.current) return;
    setPending(false);
    setRemoveVersion(null);
    if (result === "saved") setDraft(null);
    else setProblem(problems[result]);
    refresh();
  }

  function discard() {
    setDraft(null); setProblem(""); setRemoveVersion(null);
  }
  const text = activeDraft?.text ?? (ready ? saved.text : "");
  const message = !ready ? problems[saved.status] : conflict ? problems.conflict : problem;
  const date = ready && saved.savedAt ? new Date(saved.savedAt) : null;

  return <section className="atlas-nb" aria-labelledby={header} data-unsaved={activeDraft ? "true" : "false"}>
    <div className="atlas-nb-banner">
      <h2 id={header}><NotebookPen aria-hidden="true" />Моя тетрадь</h2>
      <p>Записи остаются только в этом браузере. Преподаватель их не видит. На общем компьютере не указывайте личные данные.</p>
    </div>
    <div className="atlas-nb-grid">
      <div className="atlas-nb-card">
        <label>Запись к уроку
          <select value={selected.index} disabled={!!activeDraft || pending}
            onChange={e => go(Number(e.target.value), true)}>
            {available.map(l => <option key={l.id} value={l.index}>{l.index + 1}. {l.title}</option>)}
          </select>
        </label>
        <label htmlFor={input}>Личная запись</label>
        <textarea ref={editor} id={input} rows={7} maxLength={ATLAS_NOTE_LIMIT} value={text}
          readOnly={pending || !ready} placeholder="Что запомнить, что спросить на занятии…"
          onChange={e => {
            if (!ready || pending) return;
            const next = e.target.value;
            setProblem(""); setRemoveVersion(null);
            setDraft(next === saved.text ? null : { id: selected.id, text: next, base: activeDraft ? activeDraft.base : saved.raw });
          }} />
        <div className="atlas-nb-line">
          <span role="status">{pending ? "Сохраняем…" : activeDraft ? "Есть несохранённые изменения" : date ?
            <><Check size={16} aria-hidden="true" /> Сохранено в браузере <time dateTime={date.toISOString()}>{date.toLocaleString("ru-RU")}</time></> : "Без автосохранения"}</span>
          <small>{text.length} / {ATLAS_NOTE_LIMIT}</small>
        </div>
        {message && <p className="atlas-nb-alert" role="alert">{message}</p>}
        {!ready && <button type="button" onClick={() => { setProblem(""); refresh(); }}>Повторить чтение</button>}
        {activeDraft && !text.trim() && ready && saved.raw && <p>Чтобы удалить запись, отмените правки и выберите «Удалить запись».</p>}
        {conflict && <details>
          <summary>Посмотреть сохранённую версию</summary>
          <p className="atlas-nb-version">{saved.text || "Запись удалена в другой вкладке."}</p>
          <button type="button" onClick={() => {
            setDraft({ id: selected.id, text, base: saved.raw });
            setProblem(""); editor.current?.focus();
          }}>Продолжить с моим текстом</button>
          <p>Следующее сохранение заменит показанную версию.</p>
        </details>}
        <div className="atlas-nb-actions">
          <button type="button" className="atlas-nb-primary" disabled={!activeDraft || !text.trim() || !!conflict || !ready || pending}
            onClick={() => commit(text)}><Save aria-hidden="true" size={16} />Сохранить запись</button>
          {activeDraft && <button type="button" disabled={pending} onClick={discard}>{conflict ? "Принять другую версию" : "Отменить правки"}</button>}
          {!activeDraft && ready && saved.raw && !removing && <button type="button" disabled={pending}
            onClick={() => setRemoveVersion(saved.raw)}><Trash2 size={16} aria-hidden="true" />Удалить запись</button>}
        </div>
        {removing && ready && !activeDraft && <div className="atlas-nb-actions">
          <p>Удалить сохранённую запись к этому уроку из браузера?</p>
          <button type="button" disabled={pending} onClick={() => commit(null)}>Да, удалить</button>
          <button type="button" disabled={pending} onClick={discard}>Отмена</button>
        </div>}
      </div>
      <div className="atlas-nb-card">
        <h3><BookOpen size={18} aria-hidden="true" />Мои записи</h3>
        {noteList.length === 0 && <p>Здесь появятся сохранённые записи к доступным урокам.</p>}
        <ul>{noteList.map(l => <li key={l.id}>
          <button type="button" className="atlas-nb-target" onClick={() => go(l.index)}>{l.index + 1}. {l.title}<ArrowUpRight aria-hidden="true" size={16} /></button>
          <button type="button" aria-label={"Читать запись к уроку «" + l.title + "»"} onClick={() => go(l.index, true)}>Читать запись</button>
        </li>)}</ul>
        <h3><FilePenLine size={18} aria-hidden="true" />Работы для преподавателя</h3>
        <p>{tasks.length ? "Откройте задание, чтобы передать ответ преподавателю. Тетрадь ничего не отправляет." : "Пока нет доступных письменных работ."}</p>
        <ul>{tasks.map(l => <li key={l.id}>
          <button type="button" className="atlas-nb-target" onClick={() => go(l.index)}>{l.index + 1}. {l.title}<ArrowUpRight aria-hidden="true" size={16} /></button>
        </li>)}</ul>
      </div>
    </div>
  </section>;
}
