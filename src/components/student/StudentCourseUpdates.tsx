import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { courseFeedChanged, setAutomatic, studentMaterial, studentUpdates, type UpdateFeed } from "@/api/studentCourseUpdates";

export function StudentCourseUpdates({ actor, selected }: {actor:string;selected?:string}) {
  return <UpdatePanel key={actor} actor={actor} selected={selected}/>;
}

function UpdatePanel({actor,selected}:{actor:string;selected?:string}) {
  const [feed,setFeed]=useState<UpdateFeed|null>(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const [confirm,setConfirm]=useState(false);
  const generation=useRef(0);
  const inFlight=useRef(false);
  async function load(ids:string[]=[], automatic?:boolean) {
    if(inFlight.current)return;
    inFlight.current=true;
    const rev=++generation.current;
    setBusy(true); setError(""); setStatus(""); setConfirm(false);
    try {
      if(automatic!==undefined && feed) {
        const choice=await setAutomatic(actor,automatic,"settings",feed.changedAt);
        if(rev!==generation.current)return;
        setFeed({...feed,...choice});
        setStatus(automatic?"Автообновление включено для будущих выпусков.":"Автообновление выключено.");
      } else {
        const next=await studentUpdates(actor,ids);
        if(rev!==generation.current)return;
        setFeed(next);
        if(ids.length){
          setStatus(ids.length===1?"Материалы курса обновлены.":"Материалы выбранных курсов обновлены.");
          window.dispatchEvent(new CustomEvent(courseFeedChanged,{detail:actor}));
        }
      }
    } catch {
      if(rev===generation.current){
        setFeed(null);
        setError("Не удалось подтвердить актуальные версии и настройки. Загрузите их ещё раз.");
      }
    } finally {
      if(rev===generation.current){inFlight.current=false;setBusy(false)}
    }
  }
  useEffect(()=>{
    void load();
    return ()=>{generation.current++;inFlight.current=false};
  },[actor]);
  const pending=feed?.courses.filter(c=>c.current<c.revision && !c.via)??[];
  const ordered=[...feed?.courses??[]].sort((a,b)=>Number(b.courseId===selected)-Number(a.courseId===selected)
    ||Number(!!a.via)-Number(!!b.via)||b.date.localeCompare(a.date));
  return <Card className="rounded-2xl border-border/60 shadow-sm" aria-busy={busy}>
    <CardHeader className="flex flex-row items-center justify-between gap-3">
      <CardTitle>Обновления курсов</CardTitle>
      <Button type="button" variant="ghost" size="icon" aria-label="Проверить обновления" disabled={busy} onClick={()=>void load()}>
        <RefreshCw className={busy?"h-4 w-4 animate-spin":"h-4 w-4"}/>
      </Button>
    </CardHeader>
    <CardContent className="space-y-4">
      {busy && !feed && <p role="status">Проверяем доступные версии…</p>}
      {error && <div role="alert">{error} <Button variant="outline" onClick={()=>void load()}>Повторить</Button></div>}
      {feed && <>
        <div className="flex items-start justify-between gap-4">
          <div>
            <label htmlFor="student-course-auto" className="font-semibold">Обновлять все мои курсы автоматически</label>
            <p id="course-auto-note" className="mt-1 text-sm text-muted-foreground">Будущие одобренные материалы будут подключаться при входе в кабинет или курс. Уже доступные обновления можно принять вручную. Начатые тесты, оценки и прогресс сохранятся.</p>
          </div>
          <Switch id="student-course-auto" aria-describedby="course-auto-note" checked={feed.automatic}
            disabled={busy||confirm} onCheckedChange={yes=>yes?setConfirm(true):void load([],false)}/>
        </div>
        {confirm && <div className="space-y-3 rounded-xl bg-muted p-4">
          <p>Получать новые материалы всех моих курсов без отдельного подтверждения? Отключить можно в любое время.</p>
          <div className="flex flex-wrap gap-2"><Button onClick={()=>void load([],true)}>Согласен, включить</Button>
          <Button variant="outline" onClick={()=>setConfirm(false)}>Отмена</Button></div>
        </div>}
        {status&&<p role="status" className="text-sm font-medium">{status}</p>}
        {pending.length>1 && <Button disabled={busy} variant="outline" onClick={()=>void load(pending.map(c=>c.id))}>Обновить все ({pending.length})</Button>}
        {!ordered.length && <p className="text-sm text-muted-foreground">Новых выпусков для ваших курсов пока нет.</p>}
        {ordered.map(c=><article key={c.id} className={"space-y-2 rounded-xl border p-4 "+(c.courseId===selected?"border-primary bg-primary/5":"")}>
          <h3 className="font-semibold break-words">{c.title}</h3>
          <p className="text-sm text-muted-foreground">Редакция {c.revision} · {new Date(c.date).toLocaleDateString("ru-RU")}</p>
          <p className="break-words text-sm">{c.summary}</p>
          {c.via ? <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-4 w-4"/>{c.via==="automatic"?"Обновлено автоматически":"Обновлено"}</span>
            <Link className="inline-flex items-center gap-1 text-primary underline" to={"/course/"+c.courseId+"/learn"}><BookOpen className="h-4 w-4"/>Открыть курс</Link>
          </div>:<Button disabled={busy} aria-label={"Обновить курс «"+c.title+"»"} onClick={()=>void load([c.id])}>Обновить</Button>}
        </article>)}
      </>}
    </CardContent>
  </Card>;
}

type MaterialProps={actor:string;course:string;enrollment:string;lesson:string};
export function StudentEditionMaterial(props:MaterialProps) {
  return <EditionBody key={JSON.stringify([props.actor,props.course,props.enrollment,props.lesson])} {...props}/>;
}
function EditionBody({actor,course,enrollment,lesson}:MaterialProps) {
  const [edition,setEdition]=useState<{body:string;revision:number}|null>(null);
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let live=true;
    setFailed(false);
    studentMaterial(actor,course,enrollment,lesson).then(item=>{if(live)setEdition(item)})
      .catch(()=>{if(live)setFailed(true)});
    return ()=>{live=false};
  },[actor,course,enrollment,lesson,retry]);
  if(failed)return <p className="text-sm text-muted-foreground">Не удалось проверить дополнения к уроку. <button type="button" className="underline" onClick={()=>setRetry(n=>n+1)}>Повторить</button></p>;
  if(!edition)return null;
  return <section className="mb-5 space-y-2 rounded-2xl border border-primary/20 bg-primary/5 p-4">
    <h2 className="font-semibold">Обновление к уроку · редакция {edition.revision}</h2>
    <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">{edition.body}</div>
  </section>;
}
