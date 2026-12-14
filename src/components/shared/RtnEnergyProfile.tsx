import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RtnAttempt, RtnBank, RtnStudentAssignment } from "@/types/rostechnadzor";
import { Button } from "@/components/ui/button";
import { useEnergyBookmarks } from "@/lib/usePracticeSync";
import type { EnergyEdition } from "@/lib/rtnEnergyIndex";
import { energyApplicationDate, energyReviewClarifications, type EnergyClarification, energySheets, linkEnergyReview, matchesEnergyPair, repeatedNumbers, resultEnergyEdition, staffEnergyEdition, type SheetRow } from "@/lib/rtnEnergyScope";

const field = "block mt-1 w-full min-w-0 rounded-md border border-input bg-background px-2 py-2 text-sm";
const panel = "min-w-0 space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm";
const hint = "text-xs text-muted-foreground";
const volts = { C: "До 1 000 В", D: "До и выше 1 000 В" };
const groups = { E: "II", F: "III", G: "IV", H: "V" };
interface Filter { voltage: string; group: string; topic: string }
const empty: Filter = {voltage:"",group:"",topic:""};

function ProfileFields({ edition, value, set, review }: {
  edition: EnergyEdition; value: Filter; set: (next: Filter) => void; review: boolean;
}) {
  const electric = !edition.coverage.sheet;
  const pair = value.voltage && value.group ? value.voltage + value.group : "";
  const stats = edition.coverage[electric ? pair : "sheet"];
  const heat = edition.code === "ENERGY-III-FIRST-AID" || edition.code === "ENERGY-IV-FIRST-AID";
  return <>
    {electric ? <>
      <p>Номер раздела не определяет группу. Выберите оба значения по программе подготовки.</p>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 font-medium">Напряжение
          <select className={field} value={value.voltage} onChange={e=>set({...value,voltage:e.target.value})}>
            <option value="">Выберите диапазон</option>
            {Object.entries(volts).map(([id,text])=><option key={id} value={id}>{text}</option>)}
          </select>
        </label>
        <label className="min-w-0 font-medium">Группа по электробезопасности
          <select className={field} value={value.group} onChange={e=>set({...value,group:e.target.value})}>
            <option value="">Выберите группу</option>
            {Object.entries(groups).map(([id,text])=><option key={id} value={id}>{text}</option>)}
          </select>
        </label>
      </div>
      {!!value.voltage !== !!value.group && <p role="status">Пока выбрано одно значение. Фильтр по группе и напряжению ещё не применён.</p>}
    </> : <p>{heat ? "В учебную подборку вошла первая помощь. Должность и программу проверки знаний по тепловым установкам сверьте с учебным центром." : "Раздел относится к оперативно-диспетчерскому управлению. Сверьте функции работника с программой."} На этом листе нет деления по напряжению и группе.</p>}
    {review && edition.topics.length > 1 && <label className="block min-w-0 font-medium">Тема разбора
      <select className={field} value={value.topic} onChange={e=>set({...value,topic:e.target.value})}>
        <option value="">Все темы</option>
        {edition.topics.map((text,i)=><option key={text} value={String(i)}>{text}</option>)}
      </select>
      {value.topic && <span className="mt-1 block font-normal">{edition.topics[Number(value.topic)]}</span>}
    </label>}
    {stats && <div className="space-y-1" aria-live="polite">
      <p>{electric ? "По двум отметкам в перечне" : "Всего на листе"} — {stats[0]}. В учебной подборке по всем темам — {stats[1]}.</p>
      {stats[2] > 0 && <p className={hint}>Из-за разных отметок у вопроса и вариантов в учебную подборку не вошли спорные позиции ({stats[2]}).</p>}
      {stats[3] > 0 && <p className={hint}>В число строк перечня входят специальные темы ({stats[3]}). Их применимость зависит от оборудования.</p>}
    </div>}
    <p className={hint}>Это указатель по сохранённой редакции. Он не устанавливает допуск, группу или состав экзамена.</p>
    {(value.voltage || value.group || value.topic) && <button type="button" className="min-h-10 text-sm text-primary underline underline-offset-4" onClick={()=>set(empty)}>Сбросить фильтры</button>}
  </>;
}

function StaffSheet({edition}:{edition: EnergyEdition}) {
  const [filter,set] = useState(empty);
  return <div className="min-w-0 space-y-3">
    <p>Вопросов в модуле — {edition.count}. Всего на листе — {edition.sourceCount}. Перед назначением уточните обязанности и вид проверки. При совмещении сверяйте каждую роль отдельно.</p>
    {edition.code.startsWith("ENERGY-V-") && <p>В перечне два раздела V. Уточните, относится ли организация к непромышленным потребителям. Выбор листа меняет набор вопросов.</p>}
    <ProfileFields edition={edition} value={filter} set={set} review={false} />
  </div>;
}

/** Mount only inside the existing staff result permission boundary. */
export function StaffEnergyProfile({banks}:{banks: RtnBank[]}) {
  const [selected,setSelected] = useState("");
  const choices = banks.map(staffEnergyEdition).filter((e):e is EnergyEdition=>!!e);
  if (!choices.length || new Set(choices.map(e=>e.release)).size !== choices.length) return null;
  const match = choices.find(e=>e.release===selected);
  return <details className={panel}>
    <summary className="cursor-pointer font-medium">Энергетика · Сверить раздел и группу</summary>
    <p>Перечень с {energyApplicationDate}. Здесь показана сохранённая версия. Перед использованием проверьте дату последней сверки в сведениях об источнике.</p>
    <label className="block min-w-0 font-medium">Раздел по программе
      <select className={field} value={match?.release || ""} onChange={e=>setSelected(e.target.value)}>
        <option value="">Выберите раздел</option>
        {choices.map(e=><option key={e.release} value={e.release}>{energySheets.get(e.code)}</option>)}
      </select>
    </label>
    {match && <StaffSheet key={match.release} edition={match} />}
  </details>;
}

type Feedback = NonNullable<RtnAttempt["feedback"]>;
type Props = {
  learnerId?: string;
  owner: RtnStudentAssignment; attempt: RtnAttempt; feedback: Feedback;
  render: (item: Feedback[number], statement?: string, position?: string) => ReactNode;
};
export function EnergyReviewList(props:Props) {
  const edition = resultEnergyEdition(props.owner,props.attempt);
  if (!edition || props.feedback.length !== edition.count) return <>{props.feedback.map(item=>props.render(item))}</>;
  return <LinkedReview {...props} edition={edition} key={[props.learnerId,props.owner.organization_id,props.owner.id,props.attempt.attempt_id,edition.release].join(":")}/>;
}

function LinkedReview({edition,attempt,feedback,render,owner,learnerId}:Props & {edition: EnergyEdition}) {
  const [filter,setFilter] = useState(empty);
  const [cards,setCards] = useState<false | "all" | "clarified" | {saved:string[]}>(false);
  const set = (next:Filter) => { setCards(false); setFilter(next); };
  const [verified,save] = useState<{questions:RtnAttempt["questions"]; feedback:Feedback; rows:Map<string,SheetRow>; notes:Map<string,EnergyClarification>}>();
  const questions = attempt.questions;
  useEffect(()=>{
    let active=true;
    linkEnergyReview(edition,questions,feedback).then(async rows=>{
      if (!active || !rows) { if (active) save(undefined); return; }
      const notes = await energyReviewClarifications(owner.organization_id,edition,questions,feedback)
        .catch(()=>new Map<string,EnergyClarification>());
      if (active) save({questions,feedback,rows,notes});
    }).catch(()=>{ if(active) save(undefined); });
    return ()=>{active=false;};
  },[edition,questions,feedback,owner.organization_id]);
  const linked = verified && verified.questions===questions && verified.feedback===feedback;
  const ids = useMemo(()=>linked ? Array.from(verified.rows.keys()).sort() : [],[linked,verified]);
  const bookmarks = useEnergyBookmarks(linked && learnerId && feedback===attempt.feedback &&
    attempt.status==="submitted" && !attempt.managed_context && !owner.managed_course?.integration_ready &&
    owner.access_allowed===true && owner.id===owner.assignment_id && attempt.assignment_id===owner.id &&
    attempt.code===owner.code && attempt.release_id===edition.release ? {
      userId:learnerId, organizationId:owner.organization_id, assignmentId:owner.id, bankId:owner.bank_id,
      releaseId:edition.release, attemptId:attempt.attempt_id, code:owner.code, sha256:edition.idsDigest,
    } : undefined, ids);
  if (!linked) return <>{feedback.map(item=>render(item))}</>;
  const pair = filter.voltage && filter.group ? filter.voltage+filter.group : "";
  const text = new Map(questions.map(q=>[q.id,[q.training_context,q.reviewed_display_text ?? q.text].filter(Boolean).join(" ")]));
  const visible = feedback.filter(item=>{
    const row=verified.rows.get(item.id);
    return row && matchesEnergyPair(row,pair) && (!filter.topic || row.topic===Number(filter.topic));
  });
  const positions = repeatedNumbers(questions,edition,verified.rows);
  const byId = new Map(questions.map(q=>[q.id,q]));
  const ready = visible.length > 0 && feedback === attempt.feedback && !!attempt.attempt_id &&
    visible.every(item=>{
      const q=byId.get(item.id);
      const count=q?.expected_correct_count;
      return !!q && !!(q.reviewed_display_text ?? q.text)?.trim() && q.options.length >= 2 &&
        q.options.every(o=>!!o.id && !!o.text.trim()) && new Set(q.options.map(o=>o.id)).size === q.options.length &&
        (count == null || (Number.isInteger(count) && count > 0 && count <= q.options.length)) &&
        typeof item.explanation === "string" && !!item.explanation.trim() && item.evidence.some(ref=>!!ref.citation.trim());
    });
  const clarified = visible.filter(item=>verified.notes.has(item.id));
  const deferred = visible.filter(item=>bookmarks.saved.has(item.id));
  // Freeze a round on entry. A removal or a background sync must never swap
  // the question under a learner who is choosing an answer.
  const replay = typeof cards==="object" ? visible.filter(item=>cards.saved.includes(item.id))
    : cards === "clarified" ? clarified : visible;
  const showing = ready && !!cards && replay.length > 0;
  return <>
    <div className={panel}>
      <h5 className="font-semibold">{edition.coverage.sheet && edition.topics.length === 1 ? "Состав учебной подборки" : "Подобрать вопросы для повторения"}</h5>
      {(!edition.coverage.sheet || edition.topics.length>1) && <p className={hint}>Фильтры меняют только разбор. Ответы, оценка и следующая попытка остаются без изменений.</p>}
      <ProfileFields edition={edition} value={filter} set={set} review />
      <p className="font-medium" role="status">Показано {showing ? replay.length : visible.length} из {feedback.length}</p>
      {bookmarks.enabled && <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span aria-live="polite">{bookmarks.status==="syncing" ? "Сверяем отложенные карточки…"
            : bookmarks.clockError ? "Проверьте дату и время на устройстве. Список пока не синхронизирован."
            : bookmarks.status==="offline" ? (bookmarks.volatile ? "Отложенные доступны только в этом окне." : "Нет синхронизации. Изменения остаются на этом устройстве.")
            : bookmarks.awaitingRead ? "Сохранение ещё не подтверждено. Повторите сверку."
            : "Список отложенных синхронизирован"}</span>
          <button type="button" disabled={bookmarks.status==="syncing"} onClick={()=>void bookmarks.flush()}
            className="min-h-9 text-primary underline underline-offset-4 disabled:opacity-60">Сверить отложенные</button>
        </div>
        {!showing && ready && deferred.length>0 && <Button type="button" variant="outline"
          className="h-auto min-h-10 max-w-full whitespace-normal" onClick={()=>setCards({saved:deferred.map(item=>item.id)})}>
          Открыть отложенные ({deferred.length})
        </Button>}
        {!showing && deferred.length<bookmarks.saved.size &&
          <p className={hint}>Всего отложено {bookmarks.saved.size}. Сбросьте фильтры, чтобы увидеть все карточки.</p>}
      </div>}
      {!visible.length && <p>В этой подборке совпадений нет. Измените тему или сбросьте фильтры.</p>}
      {ready && <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal"
        onClick={()=>setCards(showing ? false : "all")} aria-pressed={showing}>
        {showing ? "Вернуться к списку" : "Повторить по карточкам"}
      </Button>}
      {ready && !showing && clarified.length>0 && <div>
        <Button type="button" variant="outline" className="h-auto min-h-10 max-w-full whitespace-normal"
          onClick={()=>setCards("clarified")}>Повторить с уточнениями ({clarified.length})</Button>
      </div>}
    </div>
    {showing
      ? <ReviewDeck onMark={bookmarks.enabled ? bookmarks.mark : undefined} saved={bookmarks.saved} positions={positions} items={replay} notes={verified.notes} byId={byId} text={text} render={render} />
      : visible.map(item=>render(item,text.get(item.id),positions.get(item.id)))}
  </>;
}

// This exercise uses only the returned review. Never infer a key from the
// previous selection, the total score or the order of the options.
function ReviewDeck({items,byId,text,render,notes,positions,onMark,saved}:{
  onMark?: (id:string, again:boolean)=>void;
  saved: Set<string>;
  positions:Map<string,string>;
  items:Feedback;
  byId:Map<string,RtnAttempt["questions"][number]>;
  text:Map<string,string>;
  render:Props["render"];
  notes:Map<string,EnergyClarification>;
}) {
  const [position,setPosition] = useState(0);
  const [picked,setPicked] = useState<string[]>([]);
  const [revealed,setRevealed] = useState(false);
  const [repeat,setRepeat] = useState<string[]>([]);
  const [round,setRound] = useState<string[]>();
  const heading = useRef<HTMLHeadingElement>(null);
  const deck = round ? items.filter(i=>round.includes(i.id)) : items;
  const item = deck[position];
  const q = item && byId.get(item.id);
  const example = item && notes.get(item.id);
  const count = q?.expected_correct_count;
  const single = count === 1;
  const enough = count ? picked.length === count : picked.length > 0;
  const action = "h-auto min-h-10 whitespace-normal";
  function move(index:number) {
    setPicked([]);
    setRevealed(false);
    setPosition(index);
    heading.current?.focus();
  }
  function next(again:boolean) {
    onMark?.(item.id,again);
    if (again) setRepeat(ids=>[...ids,item.id]);
    move(position+1);
  }
  return <section aria-label="Повторение по карточкам" className="min-w-0 space-y-3 rounded-xl border border-border p-3 [overflow-wrap:anywhere]">
    <h5 ref={heading} tabIndex={-1} className="font-medium" aria-live="polite">
      {q ? `Карточка ${position+1} из ${deck.length}` : "Подборка пройдена"}
    </h5>
    <p className={hint}>Самопроверка по сохранённой редакции. Сверьте ответ с разбором самостоятельно. Оценка и попытки не меняются. При выходе или смене фильтра выбор сбросится.</p>
    {q && onMark && <p className={hint}>{saved.has(item.id)
      ? "Карточка отложена. Нажмите «Понятно» после разбора, чтобы убрать её из списка."
      : "После разбора можно отложить карточку и вернуться к ней в результате этой попытки."}</p>}
    {q ? <>
      <fieldset disabled={revealed} className="min-w-0 space-y-2">
        <legend className="max-w-full whitespace-pre-wrap font-medium">
          {positions.has(item.id) && <span className="mb-1 block text-xs text-muted-foreground">№ {q.number} · {positions.get(item.id)}</span>}
          {example && <span className="mb-3 block rounded-lg bg-muted p-3 text-sm font-normal">
            <strong className="mb-1 block">Условие только для повторения</strong>{example.context}
          </span>}
          {text.get(item.id)}
        </legend>
        <p className={hint}>{single ? "Выберите один вариант." : count ? `Выберите вариантов: ${count}.` : "Можно выбрать несколько вариантов."}</p>
        {q.options_origin === "authorial_training" && <p className={hint}>Варианты ответов подготовлены СИНТАГМОЙ для обучения.</p>}
        {q.options.map(o=><label key={o.id} className="flex min-w-0 items-start gap-3 rounded-lg border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
          <input type={single ? "radio" : "checkbox"} name={single ? "review-"+q.id : undefined}
            className="mt-1 shrink-0 accent-primary" checked={picked.includes(o.id)}
            onChange={e=>setPicked(single ? [o.id] : e.target.checked ? [...picked,o.id] : picked.filter(id=>id!==o.id))} />
          <span className="min-w-0 whitespace-pre-wrap">{o.text}</span>
        </label>)}
      </fieldset>
      {!revealed
        ? <Button type="button" className={action} disabled={!enough} onClick={()=>setRevealed(true)}>Показать разбор</Button>
        : <>
          <div role="region" aria-label="Разбор карточки" aria-live="polite" className="space-y-3">
            {example && <div className={panel}>
              <h6 className="font-medium">{example.rule==="796" ? "Разбор примера · Правила № 796" : "Разбор примера · Правила № 903н"}</h6>
              <p>{example.note}</p>
              {example.links.map(link=><a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer"
                className="block break-words text-primary underline underline-offset-4">{link.title}</a>)}
              <p className={hint}>Уточнение СИНТАГМЫ от 14.12.2026. Ниже сохранённый разбор попытки.</p>
            </div>}
            {render(item,undefined,positions.get(item.id))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className={action} onClick={()=>next(false)}>Понятно</Button>
            <Button type="button" variant="outline" className={action} onClick={()=>next(true)}>Отложить и продолжить</Button>
          </div>
        </>}
    </> : <div className="flex flex-wrap gap-2">
      {repeat.length>0 && <Button type="button" className={action} onClick={()=>{ setRound(repeat); setRepeat([]); move(0); }}>
        Повторить отложенные ({repeat.length})
      </Button>}
      <Button type="button" variant="outline" className={action} onClick={()=>{ setRound(undefined); setRepeat([]); move(0); }}>Пройти подборку ещё раз</Button>
    </div>}
  </section>;
}
