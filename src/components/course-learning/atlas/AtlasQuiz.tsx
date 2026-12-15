import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, BookOpen, Check, RotateCcw, X } from "lucide-react";
import { loadQuiz, readProgress, saveProgress, type Entry, type QuizLesson, type TrainingCard } from "./quizModel";
import "./quiz.css";

type Props = {
  scope: string; courseId: string; lessons: QuizLesson[]; active: number;
  canOpen: (index: number) => boolean; onOpen: (index: number) => void;
};
type Loaded = Awaited<ReturnType<typeof loadQuiz>>;

export function AtlasQuiz(props: Props) {
  const { scope, courseId, lessons, canOpen } = props;
  const ids = [...new Set(lessons.filter((l, i) => l.type === "text" && l.id && canOpen(i)).map(l => l.id))];
  const access = JSON.stringify(ids);
  // A changed access set must remove the old questions even before the next effect runs.
  return <QuizLoader key={JSON.stringify([scope, courseId, access])} {...props} access={access} />;
}

function QuizLoader({ access, ...props }: Props & { access: string }) {
  const { scope, courseId, lessons, canOpen, onOpen } = props;
  const [response, setResponse] = useState<Loaded | "error" | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    loadQuiz(scope, courseId, JSON.parse(access), signal).then(
      data => { if (!signal.aborted) setResponse(data); },
      () => { if (!signal.aborted) setResponse("error"); },
    );
    return () => controller.abort();
  }, [access, courseId, scope, retry]);

  const test = lessons.findIndex((l, i) => l.type === "test" && canOpen(i));
  return <section className="atlas-quiz" aria-label="Тренировка по занятиям">
    {!response ? <p role="status">Собираем вопросы из доступных занятий…</p> :
      response === "error" ? <>
        <p role="alert">Не удалось загрузить тренировку. Прежние ответы сохранены.</p>
        <button type="button" className="aq-primary" onClick={() => { setResponse(null); setRetry(n => n + 1); }}>Повторить загрузку</button>
      </> : !response.questions.length ? <>
        <p>В доступных занятиях пока нет вопросов для тренировки.</p>
        {test >= 0 && <div className="aq-card">
          <strong>{lessons[test].title}</strong>
          <p>Это отдельный тест. Сначала можно посмотреть условия и доступные попытки.</p>
          <button type="button" className="aq-primary" onClick={() => canOpen(test) && onOpen(test)}>К условиям теста</button>
        </div>}
      </> : <Trainer {...props} {...response} />}
  </section>;
}

const filters = { all: "Все", new: "Без ответа", miss: "Ошибки", marks: "Закладки" };
type Mode = keyof typeof filters;
const normalize = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();

function Trainer({ questions, store, active, lessons, canOpen, onOpen }: Props & Loaded) {
  const [snapshot, setSnapshot] = useState(() => readProgress(store, questions));
  const { cursor, records } = snapshot.value;
  const [mode, setMode] = useState<Mode>("all");
  const [search, setSearch] = useState("");
  const [held, setHeld] = useState("");
  const [reveal, setReveal] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const focus = useRef<"question" | "result" | null>(null);
  const lessonIndex = new Map(lessons.map((l, i) => [l.id, i]));
  const record = (q: TrainingCard): Entry => records[q.key] ?? {};
  const missed = (q: TrainingCard) => record(q).last !== undefined && record(q).last !== q.answer;
  const answered = questions.filter(q => record(q).last !== undefined).length;
  const errors = questions.filter(missed);
  const firstCorrect = questions.filter(q => record(q).first === q.answer).length;
  const query = normalize(search);
  const matches = questions.filter((q, i) => !query || normalize(
    [i + 1, lessons[lessonIndex.get(q.lessonId)!]?.title, q.question, ...q.options].join(" "),
  ).includes(query));
  const groups = {
    all: matches, new: matches.filter(q => record(q).last === undefined),
    miss: matches.filter(missed), marks: matches.filter(q => record(q).marked),
  };
  const list = groups[mode];
  // Keep the explanation open after correcting the last error or removing a bookmark.
  const current = matches.find(q => q.key === held) ?? list.find(q => q.key === cursor)
    ?? list.find(q => q.lessonId === lessons[active]?.id) ?? list[0];
  const index = current ? questions.indexOf(current) : -1;
  const data = current ? record(current) : {};
  const reviewed = data.last !== undefined && data.pending === undefined && (mode !== "miss" || reveal === current?.key);
  const picked = reviewed ? data.last : data.pending;
  const correct = reviewed && data.last === current.answer;
  const origin = current ? lessonIndex.get(current.lessonId) : undefined;

  useLayoutEffect(() => {
    if (!focus.current) return;
    const target = focus.current === "result" ? feedback.current : title.current;
    focus.current = null;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "nearest" });
  });

  function persist(q: TrainingCard, change?: Entry) {
    const updated = change ? { ...records, [q.key]: { ...record(q), ...change } } : records;
    setSnapshot(saveProgress(store, snapshot, { cursor: q.key, records: updated }));
  }
  function jump(q: TrainingCard) {
    setHeld("");
    setReveal("");
    focus.current = "question";
    persist(q);
  }
  function filter(m: Mode, reset = false) {
    setHeld("");
    setReveal("");
    setMode(m);
    if (reset) setSearch("");
    if (m === "miss") {
      const first = reset ? errors[0] : groups.miss[0];
      if (first) jump(first);
    }
  }
  function verify() {
    if (reviewed || data.pending == null) return;
    persist(current, { first: data.first ?? data.pending, last: data.pending, pending: undefined, count: (data.count ?? 0) + 1 });
    setHeld(current.key);
    setReveal(current.key);
    focus.current = "result";
  }
  const other = list.filter(q => q !== current);
  const next = other.find(q => questions.indexOf(q) > index) ?? other[0];
  const previous = [...other].reverse().find(q => questions.indexOf(q) < index) ?? other[other.length - 1];

  return <>
    <div className="aq-stats">
      <span>Отвечено <b>{answered}/{questions.length}</b></span>
      <span>Верно <b>{answered - errors.length}</b></span>
      <span>Ошибок <b>{errors.length}</b></span>
    </div>
    <progress value={answered} max={questions.length} aria-label="Вопросов пройдено" />
    <p className="aq-caption">Последние ответы · Без оценки и расхода попыток теста.</p>
    {snapshot.warning ? <p className="aq-warn" role="status">{snapshot.warning}</p> :
      <p className="aq-caption">Прогресс сохраняется в этом браузере.</p>}
    <div className="aq-tools">
      <details>
        <summary>{mode === "all" && !search ? "Поиск и фильтры" : filters[mode] + " · " + list.length}</summary>
        <input type="search" maxLength={120} placeholder="Слово или номер…" aria-label="Поиск по вопросам и вариантам"
          value={search} onChange={e => { setHeld(""); setSearch(e.target.value); }} />
        <div className="aq-actions">
          {(Object.keys(filters) as Mode[]).map(m => <button key={m} type="button" aria-pressed={mode === m}
            onClick={() => filter(m)}>{filters[m]} · {groups[m].length}</button>)}
          <button type="button" className="aq-link" onClick={() => filter("all", true)}>Сбросить фильтры</button>
        </div>
      </details>
      {errors.length > 0 && <button type="button" className="aq-link" onClick={() => filter("miss", true)}>
        <RotateCcw aria-hidden size={16} /> Повторить ошибки · {errors.length}</button>}
    </div>

    {current && origin !== undefined ? <article className="aq-card">
      <div className="aq-bar">
        <span>Вопрос {index + 1} из {questions.length}</span>
        <button aria-pressed={!!data.marked} type="button" onClick={() => {
          setHeld(current.key); persist(current, { marked: !data.marked });
        }}><Bookmark aria-hidden size={17} />{data.marked ? "В закладках" : "В закладки"}</button>
      </div>
      <button className="aq-link aq-lesson" type="button" onClick={() => {
        if (canOpen(origin)) { persist(current); onOpen(origin); }
      }}><BookOpen aria-hidden size={17} />К занятию «{lessons[origin].title}»</button>
      <h3 ref={title} tabIndex={-1}>{current.question}</h3>
      <div className="aq-options" role="group" aria-label="Выберите один ответ">
        {current.options.map((text, n) => {
          const good = reviewed && current.answer === n;
          const bad = reviewed && picked === n && !good;
          return <button key={n} type="button" aria-pressed={picked === n} disabled={reviewed}
            className={good ? "aq-good" : bad ? "aq-bad" : ""}
            onClick={() => persist(current, { pending: n })}>
            <span aria-hidden>{"АБВГДЕЖЗИКЛМНОПРСТ"[n] ?? n + 1}</span>
            <span>{text}</span>{good ? <Check aria-label="Верный ответ" size={18} /> : bad && <X aria-label="Ошибка" size={18} />}
          </button>;
        })}
      </div>
      {reviewed ? <>
        <div role="status" tabIndex={-1} ref={feedback} className={"aq-feedback " + (correct ? "aq-good" : "aq-bad")}>
          <b>{correct ? "Верно" : "Верный ответ — " + current.options[current.answer]}</b>
          {current.explanation && <p>{current.explanation}</p>}
        </div>
        <button type="button" className="aq-link" onClick={() => {
          focus.current = "question"; persist(current, { pending: null });
        }}><RotateCcw aria-hidden size={16} />Ответить ещё раз</button>
      </> : <div className="aq-actions">
        <button type="button" className="aq-primary" disabled={picked == null} onClick={verify}>Проверить ответ</button>
        {data.last !== undefined && <button type="button" className="aq-link" onClick={() => {
          setReveal(current.key); focus.current = "result"; persist(current, { pending: undefined });
        }}>Посмотреть разбор</button>}
      </div>}
      {!list.includes(current) && <p className="aq-caption">{mode === "miss" && !errors.length ?
        "Все ошибки исправлены." : "Вопрос больше не входит в эту подборку."}</p>}
      <div className="aq-bar aq-pager">
        {previous && <button type="button" onClick={() => jump(previous)}><ArrowLeft aria-hidden size={16} />Назад</button>}
        {next ? <button type="button" className="aq-primary" onClick={() => jump(next)}>
          {questions.indexOf(next) > index ? "Далее" : "К началу"}<ArrowRight aria-hidden size={16} /></button> :
          (mode !== "all" || search) && <button type="button" onClick={() => filter("all", true)}>Все вопросы</button>}
      </div>
    </article> : <div className="aq-card">
      <p role="status">{!matches.length ? "Ничего не найдено" : mode === "marks" ? "Здесь пока нет закладок" :
        mode === "miss" ? "В подборке нет ошибок" : "На все вопросы в подборке есть ответы"}</p>
      <button type="button" className="aq-link" onClick={() => filter("all", true)}>Все вопросы</button>
    </div>}
    <div className="aq-index" role="group" aria-label="Перейти к вопросу">
      {list.map(q => {
        const item = record(q);
        const n = questions.indexOf(q) + 1;
        const status = item.pending !== undefined ? "В работе" : missed(q) ? "Ошибка" : item.last !== undefined ? "Верно" : "Без ответа";
        return <button type="button" key={q.key} aria-current={current === q ? "step" : undefined}
          aria-label={"Вопрос " + n + ", " + status + (item.marked ? ", в закладках" : "")}
          data-status={status} onClick={() => jump(q)}>{n}{item.marked && <Bookmark aria-hidden size={12} />}</button>;
      })}
    </div>
    {answered > 0 && <p className="aq-caption">С первого раза верно {firstCorrect} из {answered}.</p>}
  </>;
}
