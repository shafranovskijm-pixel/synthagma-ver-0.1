import { useId, useLayoutEffect, useRef, useState } from "react";
import { BookOpen, Copy } from "lucide-react";
import { atlasEnabled, conflictMessage, setLearningAtlas } from "@/api/courseLandingContent";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useUrlNavigation } from "@/hooks/useUrlNavigation";

type Props = {
  course: { id: string; organization_id?: string; landing_content?: unknown; is_published: boolean };
  organizationId: string | null;
  busy: boolean;
  onBusy: (saving: boolean) => void;
  onSaved?: () => void;
};

export function CourseAtlasSettings(props: Props) {
  const { course, organizationId } = props;
  const route = useUrlNavigation().params.get("courseId");
  if (!organizationId || course.organization_id !== organizationId || (route && route !== course.id) ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(course.id)) return null;
  return <AtlasCard key={organizationId + course.id} {...props} organizationId={organizationId} />;
}

function AtlasCard({ course, organizationId, busy, onBusy, onSaved }: Props & { organizationId: string }) {
  const hint = useId();
  const initial = atlasEnabled(course.landing_content);
  const [enabled, setEnabled] = useState(initial);
  const [feedback, setFeedback] = useState("");
  const [problem, setProblem] = useState(false);
  const [manual, setManual] = useState(false);
  const mounted = useRef(false);
  const saving = useRef(false);
  const url = window.location.origin + "/course/" + course.id + "/learn";

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (saving.current) onBusy(false);
    };
  }, [onBusy]);
  useLayoutEffect(() => { setEnabled(initial); }, [initial]);

  const toggle = async (value: boolean) => {
    if (busy || saving.current || enabled === undefined) return;
    saving.current = true;
    onBusy(true);
    setProblem(false);
    setFeedback("Сохраняем оформление…");
    try {
      await setLearningAtlas({ id: course.id, organizationId }, value, () => mounted.current);
      if (!mounted.current) return;
      setEnabled(value);
      setFeedback(value ? "Учебный атлас включён." : "Обычное оформление восстановлено.");
      onSaved?.();
    } catch {
      if (mounted.current) {
        setProblem(true);
        setFeedback("");
      }
    } finally {
      saving.current = false;
      if (mounted.current) onBusy(false);
    }
  };

  const copy = async () => {
    if (!course.is_published || busy) return;
    setFeedback("");
    try {
      await navigator.clipboard.writeText(url);
      if (mounted.current) { setManual(false); setFeedback("Ссылка скопирована."); }
    } catch {
      if (mounted.current) setManual(true);
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><BookOpen aria-hidden className="h-4 w-4 text-primary" />Оформление</h3>
      <div className="flex items-center justify-between gap-3">
        <label className="text-sm font-medium" htmlFor={hint + "-toggle"}>Учебный атлас</label>
        <Switch id={hint + "-toggle"} aria-describedby={hint} checked={enabled === true}
          onCheckedChange={toggle} disabled={busy || enabled === undefined} />
      </div>
      <p id={hint} className="text-sm text-muted-foreground">
        Ученик увидит карту курса и сможет продолжить с того же места. Уроки и результаты сохранятся.
      </p>
      {enabled === undefined && <p role="alert" className="text-sm text-destructive">Версия оформления не поддерживается. Обновите страницу.</p>}
      <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {course.is_published ? "Курс по ссылке откроется после входа только у зачисленных учеников с действующим доступом." : "Сначала опубликуйте курс и зачислите ученика."}
        </p>
        <Button type="button" variant="outline" disabled={!course.is_published || busy} onClick={copy}
          className="h-auto min-h-10 shrink-0 gap-2 whitespace-normal py-2 text-sm">
          <Copy aria-hidden className="h-4 w-4 shrink-0" />Скопировать ссылку ученику
        </Button>
      </div>
      {manual && course.is_published && <label className="block text-sm">Браузер не разрешил копирование. Скопируйте ссылку вручную.
        <input className="mt-2 w-full rounded-md border bg-background p-2" readOnly value={url} onFocus={e => e.currentTarget.select()} />
      </label>}
      {problem && <p role="alert" className="text-sm text-destructive">{conflictMessage}</p>}
      <p role="status" className="text-xs text-muted-foreground empty:hidden">{feedback}</p>
    </section>
  );
}
