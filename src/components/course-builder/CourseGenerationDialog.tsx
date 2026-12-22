import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addDraftMedia, generateDraft, type Detail, type DraftMode, type GenerationInput } from "@/lib/courseGeneration";
import type { Lesson } from "./LessonTypeConfig";
import { appendDraft, bankSize, usableBank, canAppend, canGenerateFor, filled, hasResult, materialFor, readSettings, sourcesFor, validCount,
  type Preview, type Scope, type Settings } from "./generationPreview";

interface Props {
  scope: Scope;
  lessons: Lesson[];
  courseTitle: string;
  courseDescription: string;
  organizationId: string;
  isCurrent: () => boolean;
  load: (id: string) => Promise<void>;
  busy: boolean;
  onApply: (changes: Lesson[]) => void;
  onClose: () => void;
}

const details = [
  ["short", "Кратко", "200–350 слов"],
  ["standard", "Стандартно", "500–800 слов"],
  ["detailed", "Подробно", "1 000–1 500 слов"],
] as const;

function Count({ title, value, set }: { title: string; value: number; set: (v: number) => void }) {
  return <div className="space-y-2">
    <span className="text-sm font-medium">{title}</span>
    <div className="flex items-center gap-1.5">
      {[10, 30].map(n => <Button key={n} type="button" size="sm" variant={value === n ? "default" : "outline"}
        aria-label={title + " · " + n} aria-pressed={value === n} onClick={() => set(n)}>{n}</Button>)}
      <Input aria-label={title} type="number" inputMode="numeric" min={1} max={100} step={1}
        value={Number.isNaN(value) ? "" : value} onChange={e => set(e.target.valueAsNumber)}
        aria-invalid={!validCount(value)} className="h-9 w-24" />
    </div>
    {!validCount(value) && <p role="alert" className="text-xs text-destructive">Укажите целое число от 1 до 100.</p>}
  </div>;
}

function Review({ preview }: { preview: Preview }) {
  const { draft, input } = preview;
  return <details className="rounded-lg border p-3" open>
    <summary className="cursor-pointer text-sm font-semibold">{input.lesson.title}
      {input.lesson.type === "test" && " · " + bankSize(input.lesson) + " + " + draft.questions.length + " из " + input.target}
    </summary>
    {draft.warnings.map((w, i) => <p className="text-sm text-amber-800 dark:text-amber-300 mt-2" key={i}>{w}</p>)}
    {draft.blocks.map(b => <p key={b.id} className={b.type.startsWith("heading") ? "mt-3 font-semibold" : "text-sm mt-2"}>
      {b.content.replace(/<[^>]*>/g, " ")}</p>)}
    <ol className="list-decimal pl-5">
      {draft.questions.map((q, i) => <li key={i} className="mt-3 text-sm">
        <p className="font-medium">{q.question}</p>
        {q.options.map((o, n) => <p key={n} className={n === q.correctAnswer ? "font-medium text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"}>
          {n === q.correctAnswer && <><Check className="inline size-4" /><span className="sr-only">Правильный ответ</span></>} {o}</p>)}
        {q.explanation && <p className="mt-1">{q.explanation}</p>}
      </li>)}
    </ol>
  </details>;
}

export function CourseGenerationDialog(props: Props) {
  const { scope, lessons, organizationId, courseTitle, courseDescription, isCurrent, onClose } = props;
  const latest = useRef(props);
  latest.current = props;
  const job = useRef<AbortController | null>(null);
  const baseline = useRef<Lesson[]>([]);
  const [phase, setPhase] = useState<"config" | "running" | "preview" | "applying">("config");
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState("");
  const [previews, setPreviews] = useState<Preview[]>([]);
  const all = scope.kind === "new" ? [...lessons, scope.lesson] : lessons;
  const finalId = [...all].reverse().find(l => l.type === "test")?.id;
  const items = all.filter(l => canGenerateFor(l) && (scope.kind === "course" ||
    l.id === (scope.kind === "lesson" ? scope.id : scope.lesson.id)));
  const [settings, setSettings] = useState<Settings>(() => readSettings(items.find(l => l.metadata?.ai_generation)
    ?? lessons.find(l => l.metadata?.ai_generation)));
  const [mode, setMode] = useState<DraftMode>(scope.kind === "lesson" ? scope.mode : "text");
  const [instructions, setInstructions] = useState(scope.kind === "new" ? scope.instructions : "");
  const [selected, setSelected] = useState(() => items.filter(l => scope.kind !== "course" || l.type === "test"
    || (l.__contentLoaded !== false && !filled(l))).map(l => l.id));
  const target = (l: Lesson) => l.id === finalId ? settings.final : settings.intermediate;
  const missing = (l: Lesson) => l.type === "test" ? Math.max(0, target(l) - bankSize(l)) : 1;
  const todo = items.filter(l => selected.includes(l.id) && missing(l) > 0 && (l.type !== "test" || usableBank(l)) && (scope.kind !== "course" || l.type === "test" || l.__contentLoaded === false || !filled(l)));
  const hasText = items.some(l => l.type !== "test");
  const hasTest = items.some(l => l.type === "test");
  const mid = items.some(l => l.type === "test" && l.id !== finalId);
  const last = items.some(l => l.id === finalId);
  const valid = validCount(settings.intermediate) && validCount(settings.final);
  const calls = todo.reduce((n, l) => n + Math.ceil(missing(l) / 10), 0);
  const media = todo.filter(l => l.type !== "test").length * (mode === "full" ? 2 : mode === "image" ? 1 : 0);
  const ready = previews.filter(hasResult);
  const busy = phase === "running" || phase === "applying";
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; job.current?.abort(); };
  }, []);
  const current = () => mounted.current && isCurrent() && latest.current.organizationId === organizationId && latest.current.courseTitle === courseTitle
    && latest.current.courseDescription === courseDescription;
  const unchanged = () => current() && latest.current.lessons.length === baseline.current.length
    && baseline.current.every((l, i) => latest.current.lessons[i] === l);
  const conflict = "Курс изменился. Откройте генератор заново, чтобы сохранить новые правки.";

  const run = async () => {
    if (job.current || !current() || !valid || !todo.length || props.busy) return;
    const ctrl = new AbortController();
    job.current = ctrl;
    const signal = ctrl.signal;
    setPhase("running");
    setPreviews([]);
    setNotice("");
    setProgress("Проверяем содержимое занятий…");
    const results: Preview[] = [];
    try {
      const needs = new Set(todo);
      for (const lesson of todo) if (lesson.type === "test") {
        for (const source of sourcesFor(lesson, all, lesson.id === finalId)) needs.add(source);
      }
      for (const l of needs) {
        if (!current() || signal.aborted) return;
        if (l.__contentLoaded === false) await props.load(l.id);
      }
      // React commits lazy hydration independently of the network promise.
      if (Array.from(needs).some(l => l.__contentLoaded === false)) await new Promise(resolve => setTimeout(resolve, 0));
      if (!current() || signal.aborted) return;
      baseline.current = latest.current.lessons;
      const rows = scope.kind === "new" ? [...baseline.current, scope.lesson] : baseline.current;
      if (rows.length !== all.length || all.some((l, i) => rows[i].id !== l.id
        || (l !== rows[i] && (l.__contentLoaded !== false || l.type !== rows[i].type
          || l.title !== rows[i].title || l.questions !== rows[i].questions)))) {
        setNotice(conflict);
        return;
      }
      if (rows.some((l, i) => needs.has(all[i]) && l.__contentLoaded === false)) {
        setNotice("Не удалось загрузить все нужные занятия. Повторите загрузку перед генерацией.");
        return;
      }
      for (const item of todo) {
        if (signal.aborted) break;
        if (!unchanged()) { setNotice(conflict); break; }
        const lesson = rows.find(l => l.id === item.id)!;
        if (scope.kind === "course" && lesson.type !== "test" && filled(lesson)) continue;
        if (!canAppend(lesson)) {
          setNotice("Сначала откройте занятие «" + lesson.title + "» и проверьте прежние блоки или вопросы. Материал не изменён.");
          break;
        }
        const isFinal = lesson.id === finalId;
        const test = lesson.type === "test";
        const input: GenerationInput = {
          organizationId, courseTitle, courseDescription, lesson, mode, isFinal, instructions, signal, detail: settings.detail,
          target: target(lesson),
          material: test ? materialFor(sourcesFor(lesson, rows, isFinal), results) : undefined,
          onProgress: (n, total) => setProgress((results.length + 1) + " из " + todo.length + " · " + lesson.title
            + (test ? " · в банке " + n + " из " + total : "")),
        };
        const draft = await generateDraft(input);
        if (test && !input.material) draft.warnings.unshift("Нет текста предыдущих занятий. Сверьте вопросы с учебными материалами вручную.");
        results.push({ input, draft });
        if (draft.stopBatch) {
          if (results.length < todo.length) setNotice("Генерация остановлена. Готовые материалы можно проверить ниже.");
          break;
        }
      }
    } catch {
      if (!signal.aborted) setNotice("Не удалось завершить генерацию. Проверьте названия и материалы занятий.");
    } finally {
      job.current = null;
      if (mounted.current) {
        setPreviews(results);
        if (signal.aborted) setNotice("Остановлено. Завершённые занятия доступны для проверки.");
        setPhase("preview");
      }
    }
  };

  const apply = async () => {
    if (job.current || !ready.length || props.busy) return;
    if (!unchanged()) { setNotice(conflict); return; }
    const ctrl = new AbortController();
    job.current = ctrl;
    setPhase("applying");
    setProgress("Добавляем материалы…");
    try {
      const changes: Lesson[] = [];
      const warnings = new Set<string>();
      let skipMedia = false;
      for (const preview of ready) {
        const { input, draft } = preview;
        if (!unchanged()) { setNotice(conflict); return; }
        let next = draft;
        if (mode !== "text" && draft.blocks.length && !skipMedia) {
          setProgress("Медиа · " + input.lesson.title);
          next = await addDraftMedia({ ...input, signal: ctrl.signal }, draft);
          next.warnings.slice(draft.warnings.length).forEach(w => warnings.add(w));
          skipMedia = !!next.stopBatch;
        }
        changes.push(appendDraft({ input, draft: next }, settings));
      }
      if (!unchanged() || latest.current.busy) { setNotice(conflict); return; }
      latest.current.onApply(changes);
      if (skipMedia) warnings.add("Подготовка медиа остановлена. Текст добавлен.");
      if (warnings.size) toast.warning([...warnings].join(" "));
      toast.success("Добавлено в редактор. Проверьте результат и сохраните курс.");
      onClose();
    } catch {
      if (mounted.current) setNotice("Не удалось добавить материалы. Проверьте редактор перед повтором.");
    } finally {
      job.current = null;
      if (mounted.current) setPhase("preview");
    }
  };

  const title = scope.kind === "course" ? "Сформировать материалы" : items[0]?.title;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="flex max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-4 p-4 sm:p-6">
      <DialogHeader className="pr-6 text-left">
        <DialogTitle className="flex items-center gap-2"><Sparkles className="size-5 shrink-0 text-primary" />
          <span className="truncate">{title}</span>
        </DialogTitle>
        <DialogDescription>
          {phase === "preview" ? "Проверьте факты и правильные ответы перед добавлением в редактор."
            : scope.kind === "course" ? "ИИ заполнит пустые занятия и дополнит тесты. Готовые уроки можно дополнить по одному."
            : hasTest ? "ИИ добавит только недостающие вопросы. Все прежние вопросы сохранятся."
            : "Проверьте черновик перед добавлением. Новый текст появится в конце занятия."}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain break-words pr-1">
        {phase === "config" && <>
          {hasText && <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Подробность уроков</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {details.map(([key, name, words]) => <button key={key} type="button" aria-pressed={settings.detail === key}
                onClick={() => setSettings({ ...settings, detail: key as Detail })}
                className={"rounded-lg border px-3 py-2 text-left text-sm flex items-center justify-between gap-2 sm:block " +
                  (key === settings.detail ? "border-primary bg-primary/5 text-primary" : "hover:bg-muted")}>
                <span className="font-medium">{name}</span>
                <span className="block text-xs text-muted-foreground">≈ {words}</span>
              </button>)}
            </div>
            <label className="flex flex-wrap items-center gap-2 text-sm">Формат
              <select className="rounded-lg border bg-background p-2" value={mode} onChange={e => setMode(e.target.value as DraftMode)}>
                <option value="text">Только текст</option>
                <option value="image">Текст + картинка</option>
                <option value="full">Текст, картинка и озвучка вступления</option>
              </select>
            </label>
          </fieldset>}
          {hasTest && <fieldset className="rounded-lg border p-3 space-y-3">
            <legend className="px-1 text-sm font-medium">Вопросов в банке · от 1 до 100</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {mid && <Count title="Промежуточный тест" value={settings.intermediate}
                set={intermediate => setSettings({ ...settings, intermediate })} />}
              {last && <Count title="Итоговый тест" value={settings.final}
                set={final => setSettings({ ...settings, final })} />}
            </div>
            <p className="text-xs text-muted-foreground">Последний тест курса считается итоговым. Настройка «Вопросов за попытку» останется прежней.</p>
          </fieldset>}

          {(scope.kind === "course" || hasTest) && <section className="space-y-2">
            {scope.kind === "course" && <h3 className="text-sm font-semibold">Занятия · выбрано для генерации {todo.length}</h3>}
            <div className="max-h-48 overflow-auto divide-y rounded-lg border">
              {items.map(l => {
                const test = l.type === "test";
                const skip = test ? !missing(l) : l.__contentLoaded !== false && filled(l);
                const error = test && !usableBank(l);
                return <label key={l.id} className="flex gap-2 items-start p-2 text-sm">
                  {scope.kind === "course" && <input type="checkbox" className="mt-1 accent-primary" disabled={skip || error}
                    checked={!skip && !error && selected.includes(l.id)}
                    onChange={e => setSelected(e.target.checked ? [...selected, l.id] : selected.filter(id => id !== l.id))} />}
                  <span>{l.title}
                    <span className="block text-xs text-muted-foreground">
                      {test ? (l.id === finalId ? "Итоговый" : "Промежуточный") + " · есть " + bankSize(l)
                        + (valid ? " · добавить " + missing(l) : "") : skip ? "Есть материал" :
                        l.__contentLoaded === false ? "Проверим перед генерацией. Заполненный урок пропустим." : "Пустое занятие"}
                    </span>
                    {error && <span className="text-xs text-destructive">Проверьте текст, варианты и ключи прежних вопросов перед дополнением.</span>}
                  </span>
                </label>;
              })}
            </div>
            {hasTest && <p className="text-xs text-muted-foreground">Вопросы формируются по текстам занятий. Для управляемой аттестации действует отдельный банк, он не изменится.</p>}
          </section>}
          <label className="block space-y-1 text-sm font-medium">
            <span>Пожелания к материалу</span>
            <Textarea value={instructions} onChange={e => setInstructions(e.target.value)}
              placeholder="Например, добавьте пример из практики и разберите частую ошибку" rows={2} />
          </label>
          {valid && <p className="text-xs text-muted-foreground" role="status">
            {todo.length ? "Запросов по плану — " + calls + ". " + (hasTest ? "За один запрос — до 10 вопросов, при недоборе — до двух дополнительных запросов на тест. " : "")
              + (media ? "После подтверждения на медиа потребуется ещё до " + media + "." : "") :
              "Нет выбранных занятий для дополнения. Увеличьте цель или выберите занятие."}
          </p>}
        </>}
        {notice && <p className="text-sm font-medium" role="alert">{notice}</p>}
        {busy && <div className="flex items-center gap-2 py-6 text-sm" role="status">
          <Loader2 className="size-4 shrink-0 animate-spin" />{progress}
        </div>}
        {phase === "preview" && <>
          {previews.map(p => <Review key={p.input.lesson.id} preview={p} />)}
          {!previews.length && !notice && <p>Выбранные занятия уже заполнены. Материалы не менялись.</p>}
          {!!media && !!ready.length && <p className="text-sm">Медиа будут созданы при добавлении. Если медиа недоступны, текст сохранится в редакторе.</p>}
        </>}
      </div>
      <DialogFooter className="gap-2">
        {!busy && <Button variant="outline" onClick={onClose}>Отмена</Button>}
        {phase === "config" && <Button onClick={run} disabled={props.busy || !valid || !todo.length}>
          {hasTest && !hasText && items.some(l => bankSize(l)) ? "Добрать до цели" : "Подготовить черновик"}
        </Button>}
        {phase === "running" && <Button variant="outline" onClick={() => job.current?.abort()}>Остановить</Button>}
        {phase === "preview" && (ready.length
          ? <Button onClick={apply} disabled={props.busy || !unchanged()}>Добавить в редактор · {ready.length}</Button>
          : <Button variant="secondary" onClick={() => { setPhase("config"); setNotice(""); }}>К настройкам</Button>)}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
