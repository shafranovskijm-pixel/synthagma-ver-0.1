import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowRightLeft, Building2, Search, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { duplicateCourse } from "@/api/courses";
import { toast } from "sonner";

const practiceNotice = "Тренажёры для самоподготовки в другую организацию не переносятся.";

interface OrgItem {
  id: string;
  name: string;
  email?: string | null;
}

interface TransferCourseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  courseId: string | null;
  courseTitle: string | null;
  currentOrganizationId: string | null;
  onTransferred?: () => void;
}

export function TransferCourseDialog({
  open, onOpenChange, courseId, courseTitle, currentOrganizationId, onTransferred,
}: TransferCourseDialogProps) {
  const [orgs, setOrgs] = useState<OrgItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [publishImmediately, setPublishImmediately] = useState(false);
  const [phase, setPhase] = useState<"ready" | "sending" | "closed">("ready");
  const transferring = phase === "sending";

  useEffect(() => {
    if (!open) return;
    setSelectedOrgId(null);
    setSearch("");
    setPublishImmediately(false);
    setPhase("ready");
    let cancelled = false;
    (async () => {
      setLoading(true);
      setOrgs([]);
      const { data, error } = await supabase
        .from("organizations")
        .select("id, name, email")
        .order("name", { ascending: true });
      if (cancelled) return;
      if (error) {
        toast.error("Не удалось загрузить список организаций");
        setOrgs([]);
      } else {
        setOrgs((data || []) as OrgItem[]);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [open]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orgs
      .filter(o => o.id !== currentOrganizationId)
      .filter(o => !q || o.name.toLowerCase().includes(q) || (o.email || "").toLowerCase().includes(q));
  }, [orgs, search, currentOrganizationId]);

  const selectedOrg = orgs.find(o => o.id === selectedOrgId) || null;
  const canTransfer = phase === "ready" && !loading && !!courseId && !!selectedOrg &&
    !!currentOrganizationId && selectedOrgId !== currentOrganizationId;

  const handleTransfer = async () => {
    if (!canTransfer || !courseId || !selectedOrgId) return;
    setPhase("sending");
    let draftCreated = false;
    try {
      const newCourse = await duplicateCourse(courseId, selectedOrgId);
      if (!newCourse) {
        toast.error("Не удалось перенести курс. Проверьте права администратора.");
        return;
      }
      draftCreated = true;
      if (publishImmediately) {
        let published = false;
        try {
          const result = await supabase.from("courses").update({ is_published: true })
            .eq("id", newCourse.id).eq("organization_id", selectedOrgId).eq("is_published", false)
            .select("id,is_published").maybeSingle();
          published = !result.error && result.data?.id === newCourse.id && result.data.is_published === true;
        } catch {
          // The update may have reached the server. Do not duplicate or publish again.
        }
        if (!published) {
          toast.error("Курс скопирован, но публикация не подтверждена. Проверьте копию в организации получателя.", {
            description: practiceNotice,
          });
          return;
        }
      }
      toast.success(`Курс «${courseTitle}» скопирован в организацию «${selectedOrg?.name}»`, {
        description: practiceNotice,
      });
    } catch (e: any) {
      console.error("Transfer course error:", e);
      if (e?.draftCreated === true) draftCreated = true;
      if (draftCreated) {
        toast.error(e?.message || "Перенос завершён частично.", {
          description: `Проверьте черновик в организации получателя перед повторным переносом. ${practiceNotice}`,
        });
      } else {
        toast.error(e?.message || "Ошибка при переносе курса");
      }
    } finally {
      // Keep the action locked while the controlled dialog is closing. A repeat
      // could create a second draft after a partial copy or a lost publish reply.
      if (draftCreated) {
        setPhase("closed");
        onTransferred?.();
        onOpenChange(false);
      } else {
        setPhase("ready");
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!transferring) onOpenChange(next); }}>
      <DialogContent className="max-h-[90dvh] grid-cols-1 overflow-y-auto p-4 sm:max-w-lg sm:p-6 [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6 text-left leading-tight">
            <ArrowRightLeft className="w-5 h-5 shrink-0 text-primary" />
            Перенести курс в другую организацию
          </DialogTitle>
          <DialogDescription>
            В выбранную организацию скопируются уроки, вопросы тестов и вложения. Оригинал останется в текущей организации.
            <strong className="mt-2 block">{practiceNotice}</strong>
          </DialogDescription>
        </DialogHeader>

        {courseTitle && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
            <div className="text-xs text-muted-foreground mb-1">Курс</div>
            <div className="font-medium [overflow-wrap:anywhere]">{courseTitle}</div>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="org-search">Целевая организация</Label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="org-search"
              placeholder="Поиск по названию или email"
              className="pl-9"
              value={search}
              disabled={phase !== "ready"}
              onChange={e => { setSearch(e.target.value); setSelectedOrgId(null); }}
            />
          </div>

          <div role="group" aria-label="Организации для переноса" className="h-[min(32dvh,16rem)] w-full overflow-y-auto rounded-lg border border-border">
            {loading ? (
              <div className="flex items-center justify-center h-full text-sm text-muted-foreground gap-2 py-10">
                <Loader2 className="w-4 h-4 animate-spin" /> Загрузка...
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex items-center justify-center h-full text-sm text-muted-foreground py-10">
                Нет организаций
              </div>
            ) : (
              <div className="p-1">
                {filtered.map(org => (
                  <button
                    key={org.id}
                    type="button"
                    disabled={phase !== "ready"}
                    onClick={() => setSelectedOrgId(org.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-left transition-colors ${
                      selectedOrgId === org.id
                        ? "bg-primary/10 text-foreground ring-1 ring-primary/30"
                        : "hover:bg-muted"
                    }`}
                  >
                    <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0 [overflow-wrap:anywhere]">
                      <div className="text-sm font-medium">{org.name}</div>
                      {org.email && <div className="text-xs text-muted-foreground">{org.email}</div>}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <Checkbox
            checked={publishImmediately}
            disabled={phase !== "ready"}
            onCheckedChange={v => setPublishImmediately(!!v)}
          />
          Опубликовать копию сразу (по умолчанию — черновик)
        </label>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={transferring}>
            Отмена
          </Button>
          <Button
            onClick={handleTransfer}
            disabled={!canTransfer}
            className="gap-2"
          >
            {transferring ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRightLeft className="w-4 h-4" />}
            Перенести копию
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
