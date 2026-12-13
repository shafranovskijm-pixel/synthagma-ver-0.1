import { useEffect, useState, type ReactNode } from "react";
import type { RtnAttempt, RtnBank, RtnStudentAssignment } from "@/types/rostechnadzor";
import type { EnergyEdition } from "@/lib/rtnEnergyIndex";
import { energyApplicationDate, energySheets, linkEnergyReview, matchesEnergyPair, resultEnergyEdition, staffEnergyEdition, type SheetRow } from "@/lib/rtnEnergyScope";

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
  owner: RtnStudentAssignment; attempt: RtnAttempt; feedback: Feedback;
  render: (item: Feedback[number], statement?: string) => ReactNode;
};
export function EnergyReviewList(props:Props) {
  const edition = resultEnergyEdition(props.owner,props.attempt);
  if (!edition || props.feedback.length !== edition.count) return <>{props.feedback.map(item=>props.render(item))}</>;
  return <LinkedReview {...props} edition={edition} key={props.attempt.attempt_id+":"+edition.release}/>;
}

function LinkedReview({edition,attempt,feedback,render}:Props & {edition: EnergyEdition}) {
  const [filter,set] = useState(empty);
  const [verified,save] = useState<{questions:RtnAttempt["questions"]; feedback:Feedback; rows:Map<string,SheetRow>}>();
  const questions = attempt.questions;
  useEffect(()=>{
    let active=true;
    linkEnergyReview(edition,questions,feedback).then(rows=>{
      if (active) save(rows ? {questions,feedback,rows} : undefined);
    }).catch(()=>{ if(active) save(undefined); });
    return ()=>{active=false;};
  },[edition,questions,feedback]);
  if (!verified || verified.questions!==questions || verified.feedback!==feedback) return <>{feedback.map(item=>render(item))}</>;
  const pair = filter.voltage && filter.group ? filter.voltage+filter.group : "";
  const text = new Map(questions.map(q=>[q.id,[q.training_context,q.reviewed_display_text ?? q.text].filter(Boolean).join(" ")]));
  const visible = feedback.filter(item=>{
    const row=verified.rows.get(item.id);
    return row && matchesEnergyPair(row,pair) && (!filter.topic || row.topic===Number(filter.topic));
  });
  return <>
    <div className={panel}>
      <h5 className="font-semibold">{edition.coverage.sheet && edition.topics.length === 1 ? "Состав учебной подборки" : "Подобрать вопросы для повторения"}</h5>
      {(!edition.coverage.sheet || edition.topics.length>1) && <p className={hint}>Фильтры меняют только разбор. Ответы, оценка и следующая попытка остаются без изменений.</p>}
      <ProfileFields edition={edition} value={filter} set={set} review />
      <p className="font-medium" role="status">Показано {visible.length} из {feedback.length}</p>
      {!visible.length && <p>В этой подборке совпадений нет. Измените тему или сбросьте фильтры.</p>}
    </div>
    {visible.map(item=>render(item,text.get(item.id)))}
  </>;
}
