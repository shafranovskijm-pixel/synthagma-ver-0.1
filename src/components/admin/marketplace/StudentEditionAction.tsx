import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { ownPlatformPublicationTarget, type PublicationTarget } from "@/lib/platformCoursePublication";

type Context = { courseId: string; revision: number; fingerprint: string;
  lessons: {id: string;title: string}[]; materials: Record<string,string> };
type RPC = (name:"admin_student_edition_context"|"admin_release_student_materials",
  args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>;

export function StudentEditionAction({item}:{item:unknown}) {
  const target=ownPlatformPublicationTarget(item);
  const listing=item as {is_active?:boolean;is_validated?:boolean;course?:{title?:string}};
  if(!target || !listing.is_active || !listing.is_validated) return null;
  return <EditionEditor key={target.marketplaceId+target.courseId} target={target} title={listing.course?.title ?? ""}/>;
}

function EditionEditor({target,title}:{target:PublicationTarget;title:string}) {
  const [open,setOpen]=useState(false);
  const [context,setContext]=useState<Context|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [selected,setSelected]=useState("");
  const [summary,setSummary]=useState("");
  const [materials,setMaterials]=useState<Record<string,string>>({});
  const [confirmed,setConfirmed]=useState(false);
  const [releaseKey,setReleaseKey]=useState("");
  const changes=context?.lessons.filter(l=>(materials[l.id]??"").trim()!==(context.materials[l.id]??"").trim())??[];
  const orphaned=context&&Object.keys(context.materials).some(k=>!context.lessons.some(l=>l.id===k));
  const ready=!!context && changes.length>0 && !!summary.trim() && !orphaned &&
    Object.values(materials).some(t=>!!t.trim()) && !busy;
  function edit(){
    setConfirmed(false);
    setReleaseKey(crypto.randomUUID());
  }
  async function start(){
    setBusy(true);setOpen(true);setContext(null);setSummary("");setConfirmed(false);setError("");
    try {
      const {data,error}=await (supabase.rpc as unknown as RPC)("admin_student_edition_context",{p_listing:target.marketplaceId});
      const value=data as Context;
      if(error || value?.courseId!==target.courseId || !value?.lessons.length)throw Error();
      setContext(value);setMaterials(value.materials);setSelected(value.lessons[0].id);edit();
    } catch {
      setError("Не удалось загрузить опубликованную редакцию. Проверьте права, статус курса и доступность уроков.");
    } finally {setBusy(false)}
  }
  async function publish(){
    if(!ready || !confirmed || !context || !releaseKey)return;
    setBusy(true);setError("");
    try {
      const {data,error}=await (supabase.rpc as unknown as RPC)("admin_release_student_materials",{
        p_listing:target.marketplaceId,p_course:target.courseId,p_fingerprint:context.fingerprint,
        p_release_key:releaseKey,p_previous:context.revision,p_summary:summary.trim(),
        p_materials:Object.fromEntries(Object.entries(materials).filter(([,text])=>text.trim()).map(([k,t])=>[k,t.trim()])),
      });
      if(error||typeof data!=="string")throw Error();
      toast.success("Обновление выпущено. Слушатели получат его при следующем входе в кабинет или курс.");
      setOpen(false);
    } catch {setError("Выпуск не подтверждён. Проверьте статус и последнюю редакцию перед повтором.")}
    finally {setBusy(false)}
  }
  return <>
    <Button type="button" size="sm" variant="link" className="h-auto p-0 text-xs" onClick={()=>void start()}>Обновление для слушателей</Button>
    <Dialog open={open} onOpenChange={v=>{if(!busy)setOpen(v)}}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Обновление для слушателей</DialogTitle>
          <DialogDescription>{title}. Дополнения появятся в выбранных уроках. Тесты, оценки и копии других учебных центров не меняются.</DialogDescription>
        </DialogHeader>
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        {!context && busy && <p role="status">Загружаем редакцию…</p>}
        {orphaned&&<p role="alert">Состав уроков изменился. Сначала проверьте привязку предыдущих материалов.</p>}
        {context&&<fieldset disabled={busy} className="min-w-0 space-y-4">
          <label className="block text-sm font-medium">Что изменилось
            <input className="mt-1 w-full rounded-md border bg-background p-2" maxLength={400} value={summary}
              onChange={e=>{edit();setSummary(e.target.value)}} placeholder="Коротко для слушателя, без ответов на тесты"/>
          </label>
          <label className="block text-sm font-medium">Урок
            <select className="mt-1 w-full rounded-md border bg-background p-2" value={selected} onChange={e=>setSelected(e.target.value)}>
              {context.lessons.map((l,i)=><option key={l.id} value={l.id}>{i+1}. {l.title}{changes.some(c=>c.id===l.id)?" •":""}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">Материал к уроку
            <textarea className="mt-1 w-full rounded-md border bg-background p-2" rows={6} maxLength={32000}
              value={materials[selected]??""} onChange={e=>{edit();setMaterials({...materials,[selected]:e.target.value})}}/>
          </label>
          <p className="text-sm text-muted-foreground">Изменено уроков — {changes.length}. Новая редакция — {context.revision+1}. Очистка текста уберёт дополнение из этого урока в новой редакции.</p>
          {changes.length>0&&<ul className="list-disc pl-5 text-sm">{changes.map(l=><li key={l.id}>{l.title}{!materials[l.id]?.trim()?" (удаление)":""}</li>)}</ul>}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={!ready}/>
            Подтверждаю проверку всех изменённых материалов и выпуск для слушателей этого курса.
          </label>
          <Button disabled={!ready||!confirmed} onClick={()=>void publish()}>{busy?"Выпускаем…":"Выпустить обновление"}</Button>
        </fieldset>}
      </DialogContent>
    </Dialog>
  </>;
}
