import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { loadPublicCoursePdf, publicCoursePdfUrl, PublicCoursePdfUnavailable, type PublicCoursePdfMemory } from "@/lib/publicCoursePdfPreview";
import type { SelectedPdfSession } from "@/lib/selectedPdfCanvas";

type Scope = { source: string; admitted: string | null; version: number };
type Request = { scope: Scope; abort: AbortController; session: SelectedPdfSession | null; memory: PublicCoursePdfMemory | null };
type View = { scope: Scope; request: Request; page: number; pages: number; state: "loading" | "ready" | "failed"; oversized?: boolean };

/** Public-file preview only. Original download/open actions stay with the caller. */
export function PublicCoursePdfPreview({ sourceUrl, title, initiallyOpen = false, downloadAvailable = true }: {
  sourceUrl: string; title: string; initiallyOpen?: boolean; downloadAvailable?: boolean;
}) {
  const admitted = publicCoursePdfUrl(sourceUrl, [import.meta.env.VITE_SUPABASE_URL], window.location.origin);
  const identity = useRef<Scope>({ source: sourceUrl, admitted, version: 0 });
  if (identity.current.source !== sourceUrl || identity.current.admitted !== admitted) identity.current = { source: sourceUrl, admitted, version: identity.current.version + 1 };
  const scope = identity.current;
  const [activation, setActivation] = useState({ scope, open: initiallyOpen, retry: 0 });
  const opened = activation.scope === scope && activation.open;
  const [selected, setSelected] = useState({ scope, page: 1 });
  const page = selected.scope === scope ? selected.page : 1;
  const [view, setView] = useState<View | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const active = useRef<Request | null>(null);
  const isCurrent = (request: Request) => identity.current === request.scope && active.current === request && !request.abort.signal.aborted;

  useLayoutEffect(() => {
    if (!opened || !scope.admitted) return;
    const request: Request = { scope, abort: new AbortController(), session: null, memory: null };
    active.current = request; const target = canvas.current;
    setView({ scope, request, page: 1, pages: 0, state: "loading" });
    void (async () => {
      try {
        const memory = await loadPublicCoursePdf(scope.admitted!, [import.meta.env.VITE_SUPABASE_URL], window.location.origin, request.abort.signal);
        if (!isCurrent(request)) { memory.dispose(); return; }
        request.memory = memory;
        const { openSelectedPdf } = await import("@/lib/selectedPdfCanvas");
        if (!isCurrent(request)) return;
        const session = await openSelectedPdf(memory, request.abort.signal);
        if (!isCurrent(request)) { session.close(); return; }
        request.session = session; memory.dispose(); request.memory = null;
        setView({ scope, request, page: 0, pages: session.pages, state: "loading" });
      } catch (error) {
        request.memory?.dispose(); request.memory = null;
        if (isCurrent(request)) setView({ scope, request, page: 1, pages: 0, state: "failed", oversized: error instanceof PublicCoursePdfUnavailable && error.reason === "size" });
      }
    })();
    return () => {
      request.abort.abort(); request.session?.close(); request.memory?.dispose();
      request.session = null; request.memory = null;
      if (target) { target.width = 0; target.height = 0; }
      if (active.current === request) active.current = null;
    };
  }, [scope, opened, activation.retry]);

  const session = active.current?.scope === scope ? active.current.session : null;
  useLayoutEffect(() => {
    const request = active.current; const target = canvas.current;
    if (!request || !session || !target || !isCurrent(request)) return;
    const abort = new AbortController(); let live = true;
    setView({ scope, request, page, pages: session.pages, state: "loading" });
    void session.render(target, page, abort.signal).then(() => {
      if (live && isCurrent(request)) setView({ scope, request, page, pages: session.pages, state: "ready" });
    }).catch(() => {
      if (live && isCurrent(request)) setView({ scope, request, page, pages: session.pages, state: "failed" });
    });
    return () => { live = false; abort.abort(); target.width = 0; target.height = 0; };
  }, [scope, session, page]);

  const current = view?.scope === scope && view.request === active.current ? view : null;
  const ready = current?.state === "ready" && current.page === page;
  const open = () => { setSelected({ scope, page: 1 }); setActivation(previous => ({ scope, open: true, retry: previous.retry + 1 })); };
  const fallback = downloadAvailable ? "Откройте файл по ссылке «Скачать»." : "Попросите организатора предоставить доступный вариант файла.";
  if (!scope.admitted) return <div role="status" className="h-full flex items-center justify-center p-6 text-center text-sm text-muted-foreground">Предпросмотр доступен для PDF из хранилища курсов. {fallback}</div>;
  if (!opened) return <div className="h-full flex items-center justify-center p-6"><Button type="button" variant="outline" size="sm" onClick={open}>Открыть документ</Button></div>;
  return <div className="w-full h-full flex flex-col" aria-label={title}>
    <div className="flex items-center justify-center gap-3 p-2 border-b border-border">
      <Button type="button" size="sm" variant="outline" disabled={!ready || page === 1} onClick={() => setSelected({ scope, page: page - 1 })}>Назад</Button>
      <span className="text-xs text-muted-foreground">{current && current.pages > 0 ? "Страница " + page + " из " + current.pages : "Предпросмотр PDF"}</span>
      <Button type="button" size="sm" variant="outline" disabled={!ready || !current || page >= current.pages} onClick={() => setSelected({ scope, page: page + 1 })}>Далее</Button>
    </div>
    <div className="flex-1 overflow-auto relative flex justify-center p-2">
      <canvas key={scope.version + ":" + page} ref={canvas} role="img" aria-label={title + " · страница " + page} className={ready ? "max-w-full h-auto self-start" : "hidden"} />
      {current?.state === "failed" ? <div role="status" className="p-6 text-center text-sm text-muted-foreground space-y-3"><p>{current.oversized ? "Предпросмотр поддерживает PDF до 8 МБ." : "Не удалось открыть предпросмотр PDF."} {fallback}</p><Button type="button" size="sm" variant="outline" onClick={open}>Повторить</Button></div>
        : !ready ? <div role="status" className="flex items-center gap-3"><SigmaSpinner size="lg"/><p className="text-sm text-muted-foreground">Загрузка предпросмотра PDF…</p></div> : null}
    </div>
  </div>;
}
