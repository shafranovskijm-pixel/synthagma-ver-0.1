import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, BookOpen, Check, ExternalLink, List, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { oilExamples, oilRelease, oilSource, type ReadingCase } from "@/lib/oilPracticeExamples";
import { weldingBooks, weldingExamples } from "@/lib/weldingPracticeExamples";
import { liftingExamples } from "@/lib/liftingPracticeExamples";
import { passengerBook } from "@/lib/passengerPracticeExamples";
import { areaBooks } from "@/lib/areaPracticeExamples";
import { sourceGuide } from "@/lib/practiceSourceGuide";
import { answerDeadline } from "@/lib/practiceListReview";
import { sourcePages } from "@/lib/practiceSourcePages";
import { cn } from "@/lib/utils";
import {
  isExercise, matchesSolution, readWorkbook, verifiedAnswerReview, withWorkbookClarifications, sourceApproval, WORKBOOK_TYPE,
  locatePracticeReference, practiceEditionNumber, type PracticeReference, type Workbook, type WorkbookRelease,
} from "@/lib/practiceWorkbook";

import {usePracticeSync, type PracticeSyncScope} from "@/lib/usePracticeSync";
import { readCourseMaterial } from "@/lib/readCourseMaterial";
type Sync = Omit<PracticeSyncScope, "sha256">;
interface Props { releases: WorkbookRelease[]; sync?: Sync; scope?: string; close: () => void }
const formatDate = (date: string) => new Date(date).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });

const formatDeadline = (date: string) => formatDate(date) + ", " + new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", hourCycle: "h23", hour: "2-digit", minute: "2-digit",
}).format(new Date(date)) + " МСК";

// Wake at the actual boundary, including in an already-open picker. The
// periodic check also accounts for clock changes and resumed background tabs.
function useRevisionClock(deadline: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      if (Number.isFinite(deadline) && current < deadline) timer = window.setTimeout(tick, Math.min(deadline - current, 30000));
    };
    tick();
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline]);
  return now;
}

export default function PracticeWorkbook({releases, scope, sync, close}: Props) {
  const [chosen, setChosen] = useState<string>();
  const [historyId, setHistoryId] = useState<string>();
  const [target, setTarget] = useState<PracticeReference>();
  const area = releases.length === 1 ? releases[0] : releases.find(r => r.document === chosen);
  if (!area) return <AreaPicker releases={releases} choose={id => { setTarget(undefined); setHistoryId(undefined); setChosen(id); }} close={close}/>;
  const release = area.previous?.find(r => r.document === historyId) ?? area;
  const session = JSON.stringify([scope, sync?.userId, sync?.organizationId, sync?.courseId, sync?.enrollmentId, sync?.epoch,
    release.course, release.document, release.sha256, release.readingDocument, release.clarificationDocument, release.archived]);
  return <BookDialog key={session} release={release} close={close} scope={scope} sync={sync}
    area={area} target={target} switchTo={(id, question) => { setTarget(question); setHistoryId(id); }}
    choose={releases.length > 1 ? () => setChosen(undefined) : undefined} />;
}

function AreaPicker({releases, choose, close}: Pick<Props, "releases" | "close"> & {choose: (id: string) => void}) {
  const nextExpiry = Math.min(...releases.map(r => Date.parse(answerDeadline(r) ?? "")).filter(t => t > Date.now()));
  const now = useRevisionClock(nextExpiry);
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[92dvh] w-[96vw] max-w-xl overflow-y-auto rounded-xl">
      <DialogHeader className="text-left">
        <DialogTitle>Выберите область подготовки</DialogTitle>
        <DialogDescription>Отметки сохраняются по каждой области отдельно. Экзаменационные попытки не расходуются.</DialogDescription>
      </DialogHeader>
      <div className="space-y-2">{releases.map(r => <button type="button" key={r.document}
          className="flex w-full items-start gap-3 rounded-xl border p-3 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary"
          onClick={() => choose(r.document)}>
        <span className="shrink-0 rounded-md bg-primary/10 px-2 py-1 font-semibold text-primary dark:text-foreground">{r.code}</span>
        <span className="min-w-0 flex-1"><span className="block font-medium">{r.name}</span>
          <span className="text-xs text-muted-foreground">{r.archived ? "Архив · Только чтение" : r.expires && !(now < Date.parse(answerDeadline(r) ?? ""))
            ? "На пересмотре · Для чтения " + r.total
            : "С проверкой ответа · " + r.graded + " из " + r.total}</span>
          {r.kind === "official" && <span className="block text-xs text-muted-foreground">По перечню Ростехнадзора</span>}
          {r.kind === "authored" && <span className="block text-xs text-muted-foreground">Практикум СИНТАГМЫ</span>}
        </span><ArrowRight className="mt-1 h-4 w-4 shrink-0"/>
      </button>)}</div>
    </DialogContent>
  </Dialog>;
}

interface Edition {
  release: WorkbookRelease;
  area: WorkbookRelease;
  switchTo: (id?: string) => void;
}

function editionLabel(release: WorkbookRelease) {
  const number = practiceEditionNumber(release);
  return "Редакция" + (number ? " " + number : "") + (release.releasedOn ? " от " + formatDate(release.releasedOn) : "");
}

function EditionBar({release, area, switchTo, expired}: Edition & {expired?: boolean}) {
  if (!release.releasedOn && !release.archived && !area.previous?.length) return null;
  return <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b bg-muted/30 px-4 py-2 text-xs sm:px-6">
    <span>{release.archived && "Архив · "}{editionLabel(release)}
      {release.archived ? " · Только чтение" : expired ? " · На пересмотре · Только чтение" :
        expired === false && " · С проверкой " + release.graded + " из " + release.total}</span>
    {release !== area ? <button type="button" className="flex items-center gap-1 py-1 font-medium text-primary dark:text-foreground" onClick={() => switchTo()}>
      <ArrowLeft size={15}/>{area.archived ? "К последней доступной редакции" : "К текущей редакции"}
    </button> : !!area.previous?.length && <details className="text-primary dark:text-foreground">
      <summary className="cursor-pointer py-1 font-medium">Предыдущие редакции</summary>
      <div className="max-h-24 overflow-y-auto">{area.previous.map(old =>
        <button key={old.document} type="button" className="block w-full py-2 text-left underline underline-offset-4" onClick={() => switchTo(old.document)}>
          {editionLabel(old)} · {old.graded} из {old.total} · Мои отметки
        </button>)}</div>
    </details>}
  </div>;
}

function BookDialog({release, area, switchTo, target, scope, sync, close, choose}: Omit<Props, "releases"> & {
  area: WorkbookRelease; switchTo: (id?: string, question?: PracticeReference) => void;
  target?: PracticeReference;
  release: WorkbookRelease; choose?: () => void;
}) {
  const [book, setBook] = useState<Workbook>();
  const [clarifications, setClarifications] = useState<Workbook | "pending">();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setBook(undefined);
    setClarifications(undefined);
    setError(false);
    void (async () => {
      const {supabase} = await import("@/integrations/supabase/client");
      if (!active) return;
      const load = async (id:string) => {
        const result = await readCourseMaterial(() => supabase.from("course_documents").select("description")
          .eq("course_id", release.course).eq("id", id).eq("type", WORKBOOK_TYPE)
          .eq("visible_to_students", true).is("file_url", null)
          .is("library_document_id", null).is("library_category", null).maybeSingle(), () => active);
        if (result.error || !result.data?.description) throw Error("unavailable");
        return result.data.description;
      };
      // Only the workbook and any required reading define the visible slots.
      // Let the optional feedback request retry without delaying those slots.
      const required = Promise.all([load(release.document), release.readingDocument ? load(release.readingDocument) : undefined]);
      const extra = release.clarificationDocument && !release.archived
        ? load(release.clarificationDocument).catch(() => undefined) : undefined;
      const [body, reading] = await required;
      if (!active) return;
      const verified = await readWorkbook(body, release, reading);
      if (!active) return;
      setBook(verified);
      if (!extra) return;
      setClarifications("pending");
      const text = await extra;
      if (!active) return;
      const annotated = await withWorkbookClarifications(verified, release, text).catch(() => undefined);
      if (active) setClarifications(annotated?.clarifiedCount ? annotated : undefined);
    })().catch(() => {
      if (active) setError(true);
      active = false;
    });
    return () => { active = false; };
  }, [release.course, release.document, release.readingDocument, release.clarificationDocument, release.archived, release.sha256, reload, scope]);

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="flex max-h-[94dvh] w-[96vw] max-w-3xl flex-col gap-0 overflow-hidden rounded-xl p-0">
      <DialogHeader className="border-b px-4 py-3 pr-11 text-left sm:px-6">
        <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
          <span className="rounded-md bg-primary/10 px-2 py-1 text-sm text-primary dark:text-foreground">{release.code}</span>
          Обучающий тренажёр
        </DialogTitle>
        <DialogDescription className="text-xs">{release.name} · Тренировка без расхода экзаменационных попыток.</DialogDescription>
      </DialogHeader>
      {choose && <button type="button" className="flex items-center gap-1 self-start px-4 pt-2 text-sm font-medium text-primary dark:text-foreground sm:px-6" onClick={choose}><ArrowLeft size={15}/>К выбору области</button>}
      {!book && <EditionBar area={area} release={release} switchTo={switchTo}/>}
      {error ? <div role="alert" className="space-y-3 p-5">
        <p>Не удалось проверить учебный материал. Прогресс курса сохранён.</p>
        <Button onClick={() => setReload(n => n+1)}>Повторить загрузку</Button>
      </div> : book ? <Drill book={book} clarifications={clarifications} edition={{area, release, switchTo}} archive={release.archived} target={target}
          onRevisit={release !== area && !area.archived ? question => switchTo(undefined, question) : undefined}
          sync={sync && {...sync,sha256:release.sha256}} storageKey={scope && ["practice.v1", release.document, release.sha256, scope].join(":")} /> :
        <p role="status" className="p-5">Загружаем вопросы…</p>}
    </DialogContent>
  </Dialog>;
}

const modes = ["Все", "С проверкой", "Добавлена проверка", "Без ответа", "Ошибки", "Закладки", "Примеры", "Для чтения"] as const;
type Mode = typeof modes[number];

// Separate, unscored reading examples. They are not answer keys or attempts.
const exampleRelease = "4ec4d81ee6935083ec9a78717036b7334b9ab867a021a42ee12967e2321016bd";
const exampleDeadline = Date.parse("2026-12-31T21:00:00Z");
const readingExamples: ReadingCase[] = [
  {
    id: "b93-plate", number: 108, page: 11,
    context: "На подъёмное сооружение распространяются ФНП № 461. На его табличке указаны все сведения из пункта 121 и только они.",
    question: "Какого реквизита нет на этой табличке?",
    answers: [
      {text: "Заводского номера"},
      {text: "Учётного номера", correct: true},
      {text: "Паспортной грузоподъёмности"},
      {text: "Дат следующих полного и частичного технических освидетельствований"},
    ],
    explanation: "По условию отсутствует учётный номер. В пункте 121 остались заводской номер, грузоподъёмность по паспорту и даты следующего полного и следующего частичного освидетельствования. Сам пункт не запрещает указывать дополнительные сведения.",
    links: [{title: "ФНП № 461, п. 121", url: "https://www.consultant.ru/document/cons_doc_LAW_373321/f7815d9c6eac8483e35e0b74950da570d45ad998/"}],
  },
  {
    id: "b93-hoist", number: 172, page: 17,
    context: "Рассмотрим полное техническое освидетельствование строительного подъёмника, на который распространяются ФНП № 461. Грузовые строительные подъёмники исключены по подп. «ф» п. 3. В руководстве нет указаний по проведению освидетельствования, поэтому по п. 164 применяем ФНП.",
    question: "Как соотносятся пункт 177 и последний абзац пункта 184?",
    answers: [
      {text: "Предел в 150 мм одинаков для всех испытаний"},
      {text: "Для всех испытаний, включая статические, достаточно определить высоту только по паспортному пути торможения"},
      {text: "В п. 177 указан предел для статических испытаний, а в п. 184 высота связана с путём торможения", correct: true},
    ],
    explanation: "Пункт 177 относится к статическим испытаниям. Груз находится на неподвижном грузонесущем устройстве не выше 150 мм над нижней посадочной площадкой (землёй). В конце п. 184 для испытаний указано положение вблизи нижней площадки и предел в 1,5 паспортного пути торможения. Этот путь определён с учётом ускорений из руководства. Единую высоту для всех испытаний из этих пунктов вывести нельзя.",
    links: [
      {title: "ФНП № 461, подп. «ф» п. 3", url: "https://www.consultant.ru/document/cons_doc_LAW_373321/57bec1a3747960be0b786bae8ff666f3c7c6f6e8/"},
      {title: "ФНП № 461, пп. 164, 177 и 184", url: "https://www.consultant.ru/document/cons_doc_LAW_373321/ef926a625353500c8302246bb1067608fb2faf12/"},
    ],
  },
];

function ReadingExample({example, deadline, onOpen, onExpire, expanded, welding}: {
  deadline: number;
  example: ReadingCase; onOpen: () => void; onExpire: () => void; expanded: boolean; welding: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  const [choice, choose] = useState<number>();
  const id = useId();
  const feedback = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open && choice !== undefined) feedback.current?.focus();
  }, [open, choice]);
  const selected = choice === undefined ? undefined : example.answers[choice];
  return <section className="mt-3 min-w-0 border-t pt-3 text-sm">
    <Button type="button" variant="outline" aria-expanded={open} aria-controls={id}
      className="h-auto max-w-full whitespace-normal" onClick={() => {
        if (Date.now() >= deadline) return onExpire();
        if (!open) onOpen();
        choose(undefined);
        setOpen(!open);
      }}>{open ? "Скрыть пример" : "Разобрать на примере"}</Button>
    <div id={id} hidden={!open}>{open && <>
      <p className="mt-3 font-medium">Пример СИНТАГМЫ · без оценки</p>
      {welding && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Разбираем общие рекомендации по сварке на ОПО из руководства № 212. По этой задаче нельзя определять специальные требования к конкретному объекту.
      </p>}
      <p id={id+"-context"} className="my-2">{example.context}</p>
      <fieldset aria-describedby={id+"-context"} className="min-w-0 space-y-2">
        <legend className="font-semibold">{example.question}</legend>
        {example.answers.map((answer, i) => <button key={answer.text} type="button"
          ref={i === 0 ? first : undefined} aria-pressed={choice === i}
          className={cn("block min-h-11 w-full break-words rounded-lg border bg-background px-3 py-2 text-left enabled:hover:bg-accent",
            choice === i && "border-primary bg-primary/5")}
          disabled={choice !== undefined} onClick={() => {
            if (Date.now() >= deadline) return onExpire();
            choose(i);
          }}>{answer.text}</button>)}
      </fieldset>
      {selected && <div role="status" tabIndex={-1} ref={feedback} className="mt-3 space-y-2">
        <p className="font-semibold">{selected.correct ? "Верно" : "Посмотрим, что говорят правила"}</p>
        {!selected.correct && <p>Верный вариант — {example.answers.find(answer => answer.correct)?.text}.</p>}
        <p>{example.explanation}</p>
        {example.links.map(link => <div key={link.url}><a href={link.url} target="_blank"
          rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary underline underline-offset-4 dark:text-foreground">
          {link.title}<ExternalLink size={14}/></a></div>)}
        <Button type="button" variant="outline" onClick={() => {
          if (Date.now() >= deadline) return onExpire();
          choose(undefined);
          requestAnimationFrame(() => first.current?.focus());
        }}>Попробовать ещё раз</Button>
      </div>}
    </>}
    </div>
  </section>;
}

// Editorial context is tied to a verified book. Never change the question,
// answer list or stored positions of any edition, including local copies.
function practiceNotes(book: Workbook, edition?: Edition) {
  if (!edition) return;
  const {area,release} = edition;
  if (area.archived || release.archived || area.course !== release.course || area.document !== release.document ||
      area.sha256 !== release.sha256 || area.code !== book.code || release.code !== book.code ||
      area.kind !== release.kind || area.expires !== book.expires || release.expires !== book.expires) return;
  if (book.kind === "authored" && release.kind === "authored" &&
      book.code === "МЧС № 596, прил. 3" && book.revision === "Авторские задачи · 15.12.2026 · 3" &&
      release.sha256 === "4dc36868161bb394972bea4b6509af4d8862b2939a07e77d0870223b5387caf3") return "specialist";
  if (book.kind === "authored" || release.kind !== "official") return;
  if (book.code === "Б.9.3" && book.sourceHash === "7b99548c3efbcf7eac17172ca31820b11ae05bd4b57b75945284950fe0114c13" &&
      release.sha256 === "4ec4d81ee6935083ec9a78717036b7334b9ab867a021a42ee12967e2321016bd") return "inspections";
  if (book.code === "Б.9.5" && book.sourceHash === "444abad937eb3c551cff7f8107503aac5d532d255327cdaf40aa7df21ed030dd" &&
      release.sha256 === "0940256fe91ff367f84d38e3da886cbb8e387ad91565444b30fbc7cad0f1e9e8") return "installation";
}

function searchable(value: string) {
  return value.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}

export function Drill({book, clarifications, storageKey, sync, archive = false, target, onRevisit, edition}: {
  edition?: Edition;
  clarifications?: Workbook | "pending";
  book: Workbook; storageKey?: string; sync?: PracticeSyncScope; archive?: boolean;
  target?: PracticeReference; onRevisit?: (question: PracticeReference) => void;
}) {
  const {state, setState, recordPosition, recordResult, volatile, status, flush, readBack, clockError, awaitingRead} = usePracticeSync(book, storageKey, sync, archive);
  // Keep the original book stable for usePracticeSync, even while answering.
  const wording = clarifications && clarifications !== "pending" ? clarifications : book;
  // Keep an answer in progress on its own question across remote focus updates.
  const [answering, setAnswering] = useState<number>();
  const [destination] = useState(() => locatePracticeReference(book, target));
  const [preview, setPreview] = useState<number | undefined>(destination);
  const [unmatched, setUnmatched] = useState(!!target && !destination);
  const current = preview ?? answering ?? state.current;
  const [selected, setSelected] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const [mode, setMode] = useState<Mode>("Все");
  // Browsing a different list must not change the previous/next buttons
  // under the open question until the learner actually picks a row.
  const [listMode, setListMode] = useState<Mode>();
  const list = listMode !== undefined;
  const [query, setQuery] = useState("");
  const verified = !archive && edition && !edition.area.archived && !edition.release.archived &&
    edition.area.sha256 === edition.release.sha256 && edition.area.document === edition.release.document &&
    edition.area.course === edition.release.course && edition.area.code === edition.release.code &&
    edition.area.kind === edition.release.kind && edition.area.expires === edition.release.expires
    ? verifiedAnswerReview(book, edition.release) : undefined;
  const expires = verified?.validUntil ?? book.expires;
  const reviewDue = verified?.reviewDue ?? book.reviewDue;
  const deadline = Date.parse(expires);
  const now = useRevisionClock(deadline);
  const [expiredAtSubmit, setExpiredAtSubmit] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusOnResume = useRef(false);
  const [confirmResume, setConfirmResume] = useState<number>();
  const group = useId();

  useEffect(() => { setChecked(false); setSelected([]); }, [current]);
  const scrollTarget = list ? "list" : current;
  useEffect(() => { if (pane.current) pane.current.scrollTop = 0; }, [scrollTarget]);
  useEffect(() => {
    if (focusOnResume.current) {
      focusOnResume.current = false;
      heading.current?.focus({preventScroll:true});
    }
  }, [current]);
  useEffect(() => { if (checked) feedback.current?.focus(); }, [checked]);

  const card = book.cards[current-1];
  const annotated = wording.cards[current-1];
  const why = isExercise(annotated) ? annotated.why : "";
  const exercises = book.cards.filter(isExercise);
  const count = exercises.length;
  const scores = Object.values(state.results);
  const correct = scores.filter(Boolean).length;
  const marked = state.saved.includes(card.number);
  const expired = archive || expiredAtSubmit || !(now < deadline);
  const available = expired ? 0 : count;
  const activeMode = listMode ?? mode;
  const currentMode = expired && (activeMode === "Без ответа" || activeMode === "Добавлена проверка" ||
    activeMode === "Примеры" || activeMode === "С проверкой") ? "Для чтения" : activeMode;
  const modeLabel = (m: Mode) => m === "Добавлена проверка" && book.kind === "authored" ? "Новые ситуации" : m;
  const review = now >= Date.parse(reviewDue+"T00:00:00+03:00");
  const approval = sourceApproval(book);
  const graded = isExercise(card) && !expired;
  const lettered = /^Б\.9\.[1568]$/.test(book.code) && !archive && isExercise(card) && card.choices.length <= 26;
  const sourceNo = (c: Workbook["cards"][number]) => c.sourceNumber ?? c.number;
  const notes = !expired && practiceNotes(book, edition);
  const oilEdition = verified && !expired && book.code === "Б.2.1" &&
    book.sourceHash === oilSource && edition?.release.sha256 === oilRelease;
  const oilScope = (n: number, page: number) => oilEdition &&
    ((n === 98 && page === 11) || ((n === 100 || n === 108) && page === 12));
  const displayedContext = (q: Workbook["cards"][number]) => {
    if (!isExercise(q)) return "";
    const n = sourceNo(q);
    if (notes === "inspections" && !q.context && ((n === 46 && q.page === 5) || (n === 74 && q.page === 8) || (n === 80 && q.page === 9))) {
      return "В руководстве по эксплуатации нет указаний по техническому освидетельствованию. Примените пункт 164 ФНП № 461 с учётом области действия и исключений в пунктах 2 и 3.";
    }
    if (oilScope(n, q.page) && q.context) {
      return "Речь идёт об ОПО нефтегазоперерабатывающего производства по подп. «а» п. 2 ФНП № 533. Исключения из п. 3 здесь не применяются. " + q.context;
    }
    if (notes === "specialist" && n === 17 && q.page === 0) {
      return q.context?.replace(/^В зимний план обслуживания здания предусмотрена/, "В зимнем плане обслуживания здания предусмотрена") ?? "";
    }
    return q.context ?? "";
  };
  const condition = displayedContext(card);
  const reference58 = notes === "installation" && isExercise(card) && sourceNo(card) === 33 && card.page === 4
    ? { citation: "ФНП № 461, п. 58 · монтаж и наладка радиоуправления", url: "https://www.consultant.ru/document/cons_doc_LAW_373321/562248ff2add50b4c5608b12375d193fda2cf862/" }
    : undefined;
  // Display order follows the original PDF. Saved progress uses the workbook's local numbers.
  const orderedExercises = !expired && !isExercise(card) ? exercises.sort((a,b) => sourceNo(a)-sourceNo(b)) : [];
  const nextExercise = orderedExercises.find(item => sourceNo(item) > sourceNo(card)) ?? orderedExercises[0];
  // Match both the source PDF and the exact published study version.
  // Local copies retain the same digests but use their own document IDs.
  const currentEdition = !expired && book.kind !== "authored" &&
    edition && !edition.release.archived && !edition.area.archived && edition.release.sha256 === edition.area.sha256;
  // Match the original example set to the file, independently of the reviewed
  // answer window. currentEdition and click handlers still enforce expiry.
  const examplesEnabled = currentEdition && Date.parse(book.expires) === exampleDeadline;
  const areaBook = currentEdition && edition.release.code === book.code && edition.area.code === book.code &&
    edition.release.expires === book.expires && edition.area.expires === book.expires
    ? areaBooks.find(a => a.code === book.code && a.source === book.sourceHash &&
        a.release === edition.release.sha256 && a.expires === book.expires)
    : undefined;
  const oil = examplesEnabled && book.code === "Б.2.1" && book.sourceHash === oilSource &&
    edition.release.sha256 === oilRelease;
  const welding = examplesEnabled ? weldingExamples(book.code, edition.release.sha256, book.sourceHash) : undefined;
  const lifting = examplesEnabled ? liftingExamples(book.code, edition.release.sha256, book.sourceHash) : undefined;
  const passenger = examplesEnabled && book.code === passengerBook.code &&
    book.sourceHash === passengerBook.source && edition.release.sha256 === passengerBook.release;
  const supplemental = areaBook?.cases ?? (passenger ? passengerBook.cases : oil ? oilExamples :
    lifting && welding ? [...lifting, ...welding] : lifting ?? welding);
  const initial = examplesEnabled && book.code === "Б.9.3" &&
    book.sourceHash === "7b99548c3efbcf7eac17172ca31820b11ae05bd4b57b75945284950fe0114c13" &&
    edition.release.sha256 === exampleRelease ? readingExamples : undefined;
  const cases = initial && supplemental ? [...initial, ...supplemental] : initial ?? supplemental;
  const exampleFor = (item: Workbook["cards"][number]) => !isExercise(item) && item.note
    ? cases?.find(e => e.number === sourceNo(item) && e.page === item.page) : undefined;
  const example = exampleFor(card);
  const exampleCount = cases ? book.cards.filter(exampleFor).length : 0;
  // Repair fused words in the rendered Б.9.8 choices and explanations only.
  // Never rewrite stored texts, numbers, the source prompt or answer indices.
  const cargo = weldingBooks["Б.9.8"];
  const displayText = (value: string) => !archive && book.code === "Б.9.8" &&
    edition?.release.sha256 === cargo.release && book.sourceHash === cargo.source
    ? value.replace(/([а-яё]|(?:^|\s)В)(?=\d)/g, "$1 ") : value;
  const matches = book.cards.filter(item => {
    if (currentMode === "С проверкой") return !expired && isExercise(item);
    if (currentMode === "Примеры") return !!exampleFor(item);
    if (currentMode === "Добавлена проверка") return !expired && isExercise(item) && book.addedChecks?.includes(sourceNo(item));
    if (currentMode === "Закладки") return state.saved.includes(item.number);
    if (currentMode === "Ошибки") return state.results[item.number] === false;
    if (currentMode === "Без ответа") return !expired && isExercise(item) && state.results[item.number] === undefined;
    if (currentMode === "Для чтения") return expired || !isExercise(item);
    return true;
  }).sort((a,b) => sourceNo(a)-sourceNo(b));
  const text = searchable(query);
  const filtered = matches.filter(q => {
    if (!text) return true;
    if (/^\d+$/.test(text)) return sourceNo(q) === +text;
    const exercise = exampleFor(q);
    return searchable(q.prompt).includes(text) || searchable(displayedContext(q)).includes(text) ||
      (exercise && searchable(exercise.context + " " + exercise.question).includes(text));
  });
  const next = matches.find(q => sourceNo(q) > sourceNo(card)) ?? matches.find(q => sourceNo(q) < sourceNo(card));
  const previous = matches.filter(q => sourceNo(q) < sourceNo(card)).pop();
  // An incomplete Б.2.1 workbook projects an unavailable saved slot to 1.
  // That fallback is not proof that question 1 is the saved position.
  const projectedFirst = book.code === "Б.2.1" && state.current === 1 && (book.total ?? 0) > book.cards.length;
  const resume = !archive && !list && sync && storageKey && status === "synced" && readBack &&
    !awaitingRead && !projectedFirst && state.current !== current ? book.cards[state.current - 1] : undefined;
  const pendingChoice = graded && !checked && selected.length > 0;
  const confirming = resume && pendingChoice && confirmResume === resume.number;
  useEffect(() => { setConfirmResume(undefined); }, [resume?.number, current, selected, checked]);

  const move = (number: number, fromSaved = false) => {
    // Sync can move the resume point, but not the card chosen in this open drill.
    setPreview(number);
    if (fromSaved) {
      // The saved position was just read back. Don't upload it again.
      focusOnResume.current = true;
      if (!matches.includes(book.cards[number-1])) setMode("Все");
    } else {
      if (list) setMode(currentMode);
      if (!archive) recordPosition(number);
    }
    if (number !== current || checked) {
      setChecked(false); setSelected([]); setAnswering(undefined);
    }
    setUnmatched(false);
    setListMode(undefined); setQuery("");
  };
  const check = () => {
    if (!isExercise(card) || checked || selected.length !== card.solution.length) return;
    if (expired || !(Date.now() < deadline)) { setExpiredAtSubmit(true); return; }
    setChecked(true);
    recordResult(card.number, matchesSolution(card, selected));
  };
  const linkStyle = "inline-flex max-w-full items-center gap-1 break-words text-sm text-primary dark:text-foreground underline underline-offset-4";
  const renderSource = (ref: { citation: string; url: string }) => {
    const guide = sourceGuide(edition?.release.sha256, sourceNo(card), ref);
    const scan = guide?.kind === "pdf" ? guide : sourcePages(ref);
    return <div key={JSON.stringify([current, ref.url, ref.citation])} className="flex flex-wrap items-center gap-x-3">
      <a className={linkStyle} href={ref.url} target="_blank" rel="noopener noreferrer">
        {ref.citation}<ExternalLink size={14} className="shrink-0"/>
      </a>
      {scan && <span className="inline-flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {scan.label}
        {scan.pages.map(page => <a key={page} className={cn(linkStyle, "min-h-7 whitespace-nowrap")}
          href={scan.pdf + "#page=" + page} target="_blank" rel="noopener noreferrer"
          aria-label={scan.title + ", PDF, страница " + page}>с. {page}</a>)}
      </span>}
      {guide?.kind === "law" && <details className="w-full text-sm">
        <summary className="cursor-pointer py-1 font-medium text-primary dark:text-foreground">
          Фрагмент закона<span className="sr-only"> · {ref.citation}</span>
        </summary>
        <div className="space-y-2 border-l-2 border-primary/30 pl-3 leading-relaxed">
          <p className="text-xs text-muted-foreground">{guide.label}</p>
          {guide.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
        </div>
      </details>}
    </div>;
  };
  return <>
    {edition && <EditionBar {...edition} expired={expired}/>}
    <div className="shrink-0 border-b px-4 py-2 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <span>{expired ? "Ранее отвечено" : "Отвечено"} <b>{scores.length} из {count}</b> · Верно {correct}</span>
        <Button type="button" variant="ghost" size="sm" className="h-8 text-primary dark:text-foreground" onClick={() => {
          setListMode(list ? undefined : currentMode);
          setQuery("");
        }}>
          {list ? <ArrowLeft/> : <List/>}{list ? "К вопросу" : "Все вопросы"}{!list && " · " + book.cards.length}
        </Button>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{width: (100*scores.length/count)+"%"}} /></div>
    </div>
    <div ref={pane} className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 [overflow-wrap:anywhere] sm:px-6">
      {archive ? <p className="mb-3 rounded-lg bg-muted p-3 text-sm">Архив · Здесь остались прежние отметки и закладки. Просмотр их не меняет.</p>
        : expired && <p role="alert" className="mb-3 rounded-lg bg-muted p-3 text-sm">Редакция на пересмотре с {formatDeadline(expires)}. Доступно только чтение вопросов.</p>}
      {book.kind !== "authored" && book.source && <div className="mb-3 space-y-1 text-xs leading-relaxed text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <a className="inline-flex max-w-full items-center gap-1 rounded-md bg-primary/5 px-2 py-1 font-medium text-primary dark:text-foreground underline-offset-4 hover:underline"
            target="_blank" rel="noopener noreferrer" href={book.source+"#page=1"}>
            <BookOpen className="shrink-0" size={14}/>
            {approval ? "Перечень от " + formatDate(approval.date) + " № " + approval.order : "Первая страница перечня"}
            <ExternalLink className="shrink-0" size={12}/>
          </a>
          {!approval && <span>Дата утверждения не подтверждена</span>}
          <span>PDF получен {formatDate(book.observedAt)} (МСК)</span>
        </div>
        {review && !expired && <p>Плановая сверка от {formatDate(book.reviewDue)} пока не подтверждена.</p>}
        {verified && !expired && (notes === "inspections" || notes === "installation") &&
          <p>ФНП № 461, редакция от 16.04.2026. Если вопрос не о границах действия правил, учитывайте исключения из пункта 3.</p>}
        {verified && !expired && book.code === "Б.9.6" &&
          <p>Задания по ФНП № 441 в редакции от 16.04.2026.</p>}
        {oilEdition && <p>Для ФНП № 528, 529, 533 и 534 учтены изменения от 03.03.2026.</p>}
        {!archive && !expired && (clarifications === "pending"
          ? <p role="status">Загружаем уточнения к разборам. Уже можно отвечать.</p>
          : wording.clarifiedCount
          ? <p>Уточнения к разборам · 14.12.2026 · {wording.clarifiedCount} вопросов</p>
          : edition?.release.clarificationDocument && <p>Уточнения не загрузились. Доступны исходные пояснения.</p>)}
      </div>}
      {unmatched && <p role="status" className="mb-3 text-sm">В текущей редакции вопрос изменился или отсутствует. Открыта ваша сохранённая позиция.</p>}
      {list ? <div className="space-y-3">
        <input className="h-10 w-full rounded-md border bg-background px-3 text-base" type="search" aria-label="Поиск по номеру или тексту" placeholder="Номер, вопрос или условие" value={query} onChange={e => setQuery(e.target.value)}/>
        <div className="flex flex-wrap gap-1">{modes.filter(m => m === "С проверкой" ? available > 0 && available < book.cards.length :
          m === "Примеры" ? exampleCount > 0 : m === "Добавлена проверка" ?
          !expired && !!book.addedChecks?.length : !expired || m !== "Без ответа").map(m =>
          <Button size="sm" variant={m === currentMode ? "default" : "outline"} key={m} aria-pressed={m === currentMode} onClick={() => {setListMode(m); setQuery("");}}>
            {modeLabel(m)}{m === "С проверкой" ? " · "+available : m === "Примеры" ? " · "+exampleCount : m === "Для чтения" && exampleCount > 0 ? " · "+(book.cards.length-count) : m === "Добавлена проверка" ? " · "+book.addedChecks?.length : m === "Ошибки" ? " · "+(scores.length-correct) : m === "Закладки" ? " · "+state.saved.length : ""}
          </Button>)}</div>
        {currentMode === "С проверкой" && <p className="text-xs text-muted-foreground">
          Можно повторить любой вопрос. После ответа появятся объяснение и ссылки на пункты документов.
        </p>}
        {currentMode === "Примеры" && <p className="text-xs text-muted-foreground">
          Выберите задачу для тренировки без оценки. Номер ведёт к исходному вопросу. После ответа появятся разбор и ссылки на пункты.
        </p>}
        {currentMode === "Для чтения" && exampleCount > 0 && <p className="text-xs text-muted-foreground">
          Практические примеры без оценки · {exampleCount}. Откройте вопрос с пометкой «Есть пример» и нажмите «Разобрать на примере».
        </p>}
        {currentMode === "Добавлена проверка" && <p className="text-xs text-muted-foreground">{book.kind === "authored"
          ? "В этой редакции добавлены учебные ситуации с разбором. Выберите любую, чтобы начать."
          : "Эти вопросы уже были в перечне. В этой учебной редакции появились проверка ответа и разбор."}</p>}
        {!filtered.length && <p role="status" className="py-4 text-sm text-muted-foreground">{query ? "В этой подборке совпадений нет." : "Здесь пока нет вопросов."}</p>}
        <div className="divide-y">{filtered.map(q =>
          <button type="button" key={q.number} className="flex w-full items-start gap-2 rounded-sm p-2 text-left text-sm hover:bg-muted" onClick={() => move(q.number)}>
            <span className="shrink-0 font-semibold text-primary dark:text-foreground">№ {q.sourceNumber ?? q.number}</span>
            <span className="min-w-0 flex-1">{currentMode === "Примеры" ? exampleFor(q)?.question : q.prompt}
              <span className="block text-xs text-muted-foreground">{expired
                ? (state.results[q.number] === false ? "Только чтение · Ранее была ошибка" :
                  state.results[q.number] ? "Только чтение · Ранее верно" : "Только чтение")
                : currentMode === "Примеры" ? "Задача без оценки"
                : !isExercise(q) ? (exampleFor(q) ? "Для чтения · Есть пример" : "Только чтение") : state.results[q.number] === false ? "Ошибка" : state.results[q.number] ? "Верно" : "Без ответа"}</span>
            </span>{state.saved.includes(q.number) && <Bookmark size={15} aria-label="В закладках"/>}
          </button>)}</div>
      </div> : <>
        <div className="mb-2 flex items-center justify-between gap-1">
          <p className="text-sm font-semibold text-primary dark:text-foreground">Вопрос № {sourceNo(card)}{currentMode !== "Все" &&
            (matches.includes(card) ? " · "+modeLabel(currentMode) : " · Фильтр «"+modeLabel(currentMode)+"»")}</p>
          {archive ? <span className="text-xs text-muted-foreground">{marked && "В закладках"}</span> : <Button size="sm" variant="ghost" aria-pressed={marked} onClick={() => {
            setPreview(card.number);
            setState(s => ({
              ...s, saved: marked ? s.saved.filter(n => n !== card.number) : [...s.saved, card.number],
            }));
          }}><Bookmark className={marked ? "fill-primary text-primary dark:text-foreground" : ""}/>{marked ? "В закладках" : "В закладки"}</Button>}
        </div>
        {condition && <p className="mb-3 rounded-lg bg-muted p-3 text-sm"><b>Условие задачи. </b>{condition}</p>}
        <h3 id={group} ref={heading} tabIndex={-1} className="font-semibold leading-snug sm:text-lg">{card.prompt}</h3>
        {(archive || (!checked && state.results[card.number] !== undefined)) && <p className="mt-3 text-sm">{state.results[card.number] === undefined ? "Нет сохранённого ответа" :
          state.results[card.number] ? "Ранее верно" : "Ранее была ошибка"}</p>}
        {archive && onRevisit && book.sourceHash && <Button variant="outline" size="sm" type="button"
          className="mt-3 h-auto whitespace-normal" onClick={() => onRevisit({code:book.code, hash:book.sourceHash!,
            sourceNumber:sourceNo(card), page:card.page, prompt:card.prompt})}>
          Открыть № {sourceNo(card)} в текущей редакции<ArrowRight/>
        </Button>}
        {graded && isExercise(card) ? <>
          <fieldset className="mt-3 min-w-0 space-y-2" aria-labelledby={group} disabled={checked}>
            <legend className="mb-2 text-sm text-muted-foreground">{card.solution.length === 1 ? "Один ответ" : "Выберите вариантов — "+card.solution.length}</legend>
            {card.choices.map((choice,i) => {
              const picked = selected.includes(i);
              const right = checked && card.solution.includes(i);
              const wrong = checked && picked && !right;
              return <label key={i} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm focus-within:ring-2 focus-within:ring-primary",picked && !checked && "border-primary bg-primary/5",right && "border-emerald-600 bg-emerald-500/10",wrong && "border-destructive bg-destructive/10")}>
                <input type={card.solution.length === 1 ? "radio" : "checkbox"} name={group} checked={picked}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-primary" onChange={() => {
                    setAnswering(card.number);
                    setSelected(p => card.solution.length === 1 ? [i] : picked ? p.filter(n => n !== i) : [...p, i]);
                  }}/>
                <span className="min-w-0 flex-1 break-words">{lettered && <strong>{String.fromCharCode(65+i)}. </strong>}{displayText(choice)}</span>
                {right ? <Check size={18} className="shrink-0" aria-label="Правильный вариант"/> : wrong ? <X size={18} className="shrink-0" aria-label="Неверный вариант"/> : null}
              </label>;
            })}
          </fieldset>
          {!checked && selected.length > card.solution.length && <p role="alert" className="mt-2 text-sm text-destructive">Снимите лишние отметки.</p>}
          {checked && <div tabIndex={-1} ref={feedback} role="status" className="mt-4 space-y-2 rounded-xl bg-muted/60 p-4 text-sm outline-none">
            <h4 className="font-semibold">{matchesSolution(card, selected) ? "Верно" : "Есть ошибка. Правильные варианты отмечены галочкой."}</h4>
            <p className="whitespace-pre-wrap" aria-live="polite">{lettered
              ? displayText(why).replace(/(^|[^А-Яа-яЁёA-Za-z])([Вв]ариант[ае]?|приложени[юя]|в)([A-D])(?=$|[^A-Za-zА-Яа-яЁё0-9])/g,"$1$2 $3")
              : why}</p>
            <h5 className="pt-1 font-semibold">Основание</h5>
            {card.sources.map(renderSource)}
            {reference58 && renderSource(reference58)}
            {oilScope(sourceNo(card), card.page) && renderSource({
              citation: "ФНП № 533, пп. 2–3 · область применения",
              url: "https://legalacts.ru/doc/prikaz-rostekhnadzora-ot-15122020-n-533-ob-utverzhdenii-federalnykh/",
            })}
            {notes === "inspections" && sourceNo(card) === 74 && card.page === 8 && renderSource({
              citation: "ФНП № 461, п. 164 и подп. «б» п. 165 · периодичность освидетельствования",
              url: "https://www.consultant.ru/document/cons_doc_LAW_373321/ef926a625353500c8302246bb1067608fb2faf12/",
            })}
          </div>}
        </> : !expired && <>
          {nextExercise && <Button type="button" size="sm" className="mt-3 h-auto max-w-full whitespace-normal py-2"
            onClick={() => {
              if (!(Date.now() < deadline)) { setExpiredAtSubmit(true); return; }
              setMode("С проверкой");
              focusOnResume.current = true;
              move(nextExercise.number);
            }}>К вопросу с проверкой<ArrowRight aria-hidden="true"/></Button>}
          <div className="mt-3 space-y-2 rounded-lg bg-muted p-3 text-sm">
            {example && supplemental?.includes(example) && card.note ? <>
              <p>К вопросу есть отдельная учебная задача. Её можно решать сколько угодно раз без изменения баллов.</p>
              <details key={example.id}>
                <summary className="cursor-pointer py-1 font-medium text-primary dark:text-foreground">Разбор исходного вопроса и ссылки</summary>
                <p className="mb-2">{card.note.why}</p>
                {card.note.sources.map(renderSource)}
                {oilEdition && sourceNo(card) === 155 && card.page === 17 && renderSource({
                  citation: "ФНП № 529, пп. 75 и 75(1) · сводная редакция",
                  url: "https://www.consultant.ru/document/cons_doc_LAW_373157/98beb3cec648eb7e80992770b8f67cfcfd1c8163/",
                })}
              </details>
            </> : <>
              <p>Только для чтения. Проверенного ответа пока нет. В статистику этот вопрос не входит.</p>
              {card.note && <><p>{card.note.why}</p>{card.note.sources.map(renderSource)}</>}
            </>}
          </div>
          {example && <ReadingExample key={example.id} example={example} deadline={deadline}
            expanded={currentMode === "Примеры"} welding={!!welding?.includes(example)}
            onOpen={() => setPreview(card.number)} onExpire={() => setExpiredAtSubmit(true)}/>}
        </>}
      </>}
      <div className="mt-5 space-y-1 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
        {book.kind === "authored" ? <p>Практикум СИНТАГМЫ · Авторские учебные ситуации. Подготовлено {formatDate(book.observedAt)}. {!expired && "Основание открывается после ответа."}</p> : <>
          <a href={book.source+(list || !card.page ? "" : "#page="+card.page)} className={linkStyle} target="_blank" rel="noopener noreferrer"><BookOpen size={15}/>{list || !card.page ? "Перечень Ростехнадзора" : "Исходный вопрос в PDF"}<ExternalLink size={13}/></a>
          <p>Варианты и разборы подготовлены СИНТАГМОЙ.</p>
          <p>В перечне {book.total ?? book.cards.length} · С проверкой {available} · Для чтения {book.cards.length-available}
            {(book.total ?? 0) > book.cards.length && " · Вне подборки "+((book.total ?? 0)-book.cards.length)}</p>
        </>}
        {verified && <p>{book.kind === "authored" ? "Основания ответов проверены" :
          "Срок действия норм проверен"} {formatDate(verified.checkedOn)}.</p>}
        {!expired && <p>Проверка ответов до {formatDeadline(expires)}.</p>}
        {book.kind === "authored" && review && !expired && <p>Плановая сверка от {formatDate(reviewDue)} пока не подтверждена.</p>}
        <p aria-live="polite">{!storageKey ? "Предпросмотр без сохранения." : archive ?
          (status === "syncing" ? "Загружаем прежние отметки…" : status === "synced" ? "Прежние отметки загружены." : "Доступны только отметки этого устройства.") :
          awaitingRead ? "Сервер пока не подтвердил последние отметки. Перед переходом на другое устройство нажмите «Обновить отметки с других устройств» чуть позже." :
          status === "synced" ? (readBack ? "Отметки сохранены в кабинете и сверены с сервером." : "Отметки сохранены в кабинете.") :
          status === "syncing" ? "Синхронизация отметок…" : volatile ? "Браузер не сохранил отметки. Они доступны до закрытия тренажёра." :
          status === "offline" ? (clockError ? "Отметки на этом устройстве." : "Отметки на этом устройстве. При подключении повторим синхронизацию.") : "Ошибки и закладки сохраняются в этом браузере."}</p>
        {clockError && <p role="alert">Не удалось сверить время отметок. Проверьте дату и время на обоих устройствах.</p>}
        {!archive && status === "synced" && storageKey && <button type="button"
          className="py-1 font-medium text-primary dark:text-foreground underline"
          onClick={() => void flush()}>Обновить отметки с других устройств</button>}
        {resume && <div role="group" aria-label="Сохранённая позиция" className="space-y-1 rounded-lg bg-muted p-3 text-foreground">
          <p aria-live="polite">В кабинете сохранён вопрос № {sourceNo(resume)}.
            {!matches.includes(resume) && " При переходе снимется фильтр «"+modeLabel(currentMode)+"»."}
            {confirming && " Непроверенный выбор не сохранится."}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <button type="button" className="py-1 font-medium text-primary dark:text-foreground underline"
              onClick={() => pendingChoice ? setConfirmResume(confirming ? undefined : resume.number) : move(resume.number, true)}>
              {confirming ? "Остаться на вопросе № "+sourceNo(card) : "Продолжить с вопроса № "+sourceNo(resume)}
            </button>
            {confirming && <button type="button" className="py-1 font-medium underline"
              onClick={() => move(resume.number, true)}>Перейти без проверки</button>}
          </div>
        </div>}
        {status === "offline" && storageKey && <button type="button" className="py-1 font-medium text-primary dark:text-foreground underline" onClick={() => void flush()}>Синхронизировать сейчас</button>}
      </div>
    </div>
    {!list && <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3 sm:px-6">
      <Button size="sm" variant="outline" aria-label="Предыдущий вопрос" disabled={!previous}
        onClick={() => previous && move(previous.number)}><ArrowLeft/></Button>
      {checked && graded && <Button size="sm" variant="ghost" onClick={() => {move(card.number); pane.current?.scrollTo?.(0,0);}}>Ещё раз</Button>}
      {!checked && graded && isExercise(card)
        ? <Button size="sm" onClick={check} disabled={selected.length !== card.solution.length}>Проверить ответ</Button>
        : <Button size="sm" onClick={() => next ? move(next.number) : setListMode(currentMode)}>{next ? "Далее" : "К списку"}<ArrowRight/></Button>}
    </div>}
  </>;
}
