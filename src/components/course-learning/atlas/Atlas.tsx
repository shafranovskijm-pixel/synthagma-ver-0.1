import { Component, lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { ArrowRight, BookOpen, Check, ChevronDown, ListChecks, Lock, NotebookPen, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { proxiedAssetUrl } from "@/utils/proxyFetch";
import { chapterGroups, observationGrid, type AtlasCourse, type AtlasLesson } from "./atlasCourse";
import "./atlas.css";

const Notebook = lazy(() => import("./AtlasNotebook").then(m=>({default:m.AtlasNotebook})));
const Quiz = lazy(() => import("./AtlasQuiz").then(m=>({default:m.AtlasQuiz})));
type View = "program"|"quiz"|"notes";
type Common = { course:AtlasCourse; lessons:AtlasLesson[]; active:number; onOpen:(i:number)=>void };
type Navigation = Common & {
  scope:string; canOpen:(i:number)=>boolean; completed:(id:string)=>boolean;
  onWorkbook?:()=>void; onPause:()=>void; protect:boolean;
};

class PanelGuard extends Component<{children:ReactNode}, {failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed ? <p role="alert">Вкладку не удалось открыть. Закройте её и продолжите занятие.</p> : this.props.children;}
}

function plural(n:number, forms:string[]) {
  return n+" "+forms[n%100>=11 && n%100<=14 ? 2 : n%10===1 ? 0 : n%10>=2 && n%10<=4 ? 1 : 2];
}
function coverUrl(raw?:string|null) {
  if (!raw) return "";
  try {
    const url = new URL(raw, window.location.origin);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    return proxiedAssetUrl(url.href) || url.href;
  } catch { return ""; }
}

export function AtlasCover({course,lessons,onContinue,allowCover,preview=false}:{
  course:AtlasCourse; lessons:AtlasLesson[];onContinue?:()=>void;allowCover:boolean;preview?:boolean;
}) {
  const [failed,setFailed]=useState("");
  const picture=allowCover ? coverUrl(course.cover_image_url) : "";
  const groups=chapterGroups(lessons);
  const work=lessons.filter(l=>l.type==="homework").length;
  const control=lessons.filter(l=>l.type==="test").length;
  const topics=lessons.length-work-control;
  return <section className="la-cover" aria-label="Обложка курса">
    {picture && failed!==picture && <img alt="" src={picture} referrerPolicy="no-referrer" onError={()=>setFailed(picture)}/>}
    <div className="la-cover-body">
      <div className="la-kicker">{preview?"Предпросмотр атласа":"Учебный атлас"}{course.duration && <span> · {course.duration}</span>}</div>
      <h2>{course.title}</h2>
      <div className="la-counts">
        {groups.length>1 && <span>{plural(groups.length,["раздел","раздела","разделов"])}</span>}
        {topics>0 && <span>{plural(topics,["занятие","занятия","занятий"])}</span>}
        {work>0 && <span>{plural(work,["практикум","практикума","практикумов"])}</span>}
        {control>0 && <span>{plural(control,["тест","теста","тестов"])}</span>}
      </div>
      {onContinue && <button type="button" onClick={onContinue}>К занятию <ArrowRight aria-hidden size={17}/></button>}
    </div>
  </section>;
}

export function AtlasWelcome({course,lessons,allowCover}:Pick<Common,"course"|"lessons">&{allowCover:boolean}) {
  const target = useRef<HTMLDivElement>(null);
  return <><AtlasCover {...{course,lessons,allowCover}} onContinue={()=>{
    target.current?.focus({preventScroll:true});
    target.current?.scrollIntoView({block:"start"});
  }}/><div ref={target} tabIndex={-1} className="la-target" aria-label="Начало занятия"/></>;
}

function Contents({course,lessons,active,onOpen,canOpen,completed}:Navigation) {
  const done=lessons.filter(l=>completed(l.id)).length;
  return <div className="la-list">
    <h3>{course.title}</h3>
    <div className="la-line">Пройдено {done} из {lessons.length} <progress max={lessons.length||1} value={done}/></div>
    {chapterGroups(lessons).map(group=><details key={group.indices[0]} open={group.indices.includes(active)}>
      <summary>{group.name} <ChevronDown aria-hidden size={18}/></summary>
      {group.indices.map(i=><button type="button" key={lessons[i].id} aria-current={active===i?"step":undefined}
        disabled={!canOpen(i)} onClick={()=>onOpen(i)}>
        <span>{i+1}</span><span>{lessons[i].title}</span>
        {!canOpen(i)?<Lock size={16} aria-label="Закрыто"/>:completed(lessons[i].id)?<Check size={16} aria-label="Пройдено"/>:null}
      </button>)}
    </details>)}
  </div>;
}

export function AtlasNavigation(props:Navigation) {
  const [view,setView]=useState<View|null>(null);
  const [label,setLabel]=useState("");
  const {lessons,active,scope,course,canOpen,protect}=props;
  const title = view==="quiz"?"Тренажёр":view==="notes"?"Моя тетрадь":"Программа курса";
  const launch=(mode:View)=>{
    props.onPause();
    if(mode==="quiz" && props.onWorkbook){props.onWorkbook();return;}
    setLabel(""); setView(mode);
  };
  const go=(i:number)=>{
    if(!lessons[i] || !canOpen(i)){setLabel("Занятие сейчас недоступно.");return;}
    setView(null);
    props.onOpen(i);
  };
  const training = props.onWorkbook || lessons.some((l,i)=>l.type==="text" && canOpen(i));
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement|null>(null);
  const open=(el:HTMLButtonElement, v:View)=>{trigger.current=el;launch(v);};
  return <div className="la-shell">
    <nav aria-label="Учебный атлас">
      <button type="button" aria-haspopup="dialog" onClick={e=>open(e.currentTarget,"program")}><BookOpen size={17} aria-hidden/>Курс</button>
      {training && <button type="button" aria-haspopup="dialog" onClick={e=>open(e.currentTarget,"quiz")}><ListChecks size={17} aria-hidden/>Тренажёр</button>}
      <button type="button" aria-haspopup="dialog" onClick={e=>open(e.currentTarget,"notes")}><NotebookPen size={17} aria-hidden/>Моя тетрадь</button>
    </nav>
    <Dialog.Root open={!!view} onOpenChange={v=>{
      if (v) return;
      if (panel.current?.querySelector('[data-unsaved="true"]') && !window.confirm("Закрыть тетрадь без сохранения правок?")) return;
      setView(null);
    }}>
      <Dialog.Portal>
        <Dialog.Overlay className="la-shade"/>
        <Dialog.Content ref={panel} className={"la-panel"+(protect?" la-protect":"")}
          onCopy={protect?e=>e.preventDefault():undefined}
          onContextMenu={protect?e=>e.preventDefault():undefined}
          onCloseAutoFocus={e=>{e.preventDefault();trigger.current?.focus();}}>
          <div className="la-toolbar">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close type="button" aria-label="Вернуться к занятию"><X aria-hidden size={20}/></Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{course.title}</Dialog.Description>
          <div className="la-scroll">
            {label && <p role="alert">{label}</p>}
            <PanelGuard><Suspense fallback={<p role="status">Открываем раздел…</p>}>
              {view==="program" && <Contents {...props} onOpen={go}/>}
              {view==="quiz" && <Quiz {...{scope,lessons,active,canOpen}} courseId={course.id} onOpen={go}/>}
              {view==="notes" && <Notebook {...{scope,lessons,active,canOpen}} onOpen={go}/>}
            </Suspense></PanelGuard>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </div>;
}

export function AtlasDiagram({source}:{source?:string|null}) {
  const points=observationGrid(source);
  const [selected,choose]=useState("");
  if(!points)return null;
  const chosen=points.find(p=>p.label===selected);
  return <section className="la-diagram" aria-label="Работа со схемой">
    <span className="la-kicker">Проверка наблюдения</span>
    <h3>В какой точке по снимку нельзя сделать вывод?</h3>
    <p>Круг означает различимый след, знак вопроса — размытый участок.</p>
    <div>{points.map(p=><button key={p.label} type="button" aria-pressed={chosen===p} onClick={()=>choose(p.label)}>
      <span>{p.blurred?"?":"●"}</span>{p.label}
    </button>)}</div>
    <p role="status">{!chosen?"Выберите позицию. Это тренировка без оценки.":chosen.blurred?
      "Верно. В позиции "+chosen.label+" снимок размыт. В ответе отделите наблюдения от того, что ещё нужно проверить.":
      "В позиции "+chosen.label+" след различим. Найдите участок, где изображение размыто."}</p>
  </section>;
}
