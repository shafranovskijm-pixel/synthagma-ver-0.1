/**
 * Виджет «Требует внимания сегодня» — карточки с числами по 4 ключевым событиям:
 *  - Заявки на зачисление (pending)
 *  - Домашние работы на проверку
 *  - Неоплаченные счета (>7 дней)
 *  - Подписи, истекающие в ближайшие 3 дня
 *
 * Скрывается, если все счётчики = 0.
 *
 * Клик по карточке «Заявки на зачисление» раскрывает превью 3 заявок.
 * Решение по заявке выполняется только в штатной вкладке курса «Заявки»,
 * где подтверждение связано с созданием и проверкой зачисления.
 */
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Inbox, FileCheck2, Receipt, PenTool, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { qk } from "@/lib/queryKeys";
import { useOrgDashboard } from "@/contexts/OrgDashboardContext";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { isCurrentOrganizationAccess } from "@/hooks/useDocumentActionPermissions";
import { useUrlNavigation } from "@/hooks/useUrlNavigation";
import { resolveTabParams } from "@/lib/groups/groupContext";
import { format } from "date-fns";
import { ru } from "date-fns/locale";

interface AttentionCounts {
  homeworkPending: number;
  billingUnpaid: number;
  signaturesExpiring: number;
}

async function fetchCounts(orgId: string): Promise<AttentionCounts> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const threeDaysFromNow = new Date(Date.now() + 3 * 86400_000).toISOString();
  const now = new Date().toISOString();

  // Cast to any to avoid excessive type instantiation depth across multiple parallel queries.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;

  const [homework, billing, signatures] = await Promise.all([
    sb.from("homework_submissions").select("id", { count: "exact", head: true })
      .eq("organization_id", orgId).eq("status", "pending")
      .then((r: { count: number | null }) => r, () => ({ count: 0 })),
    sb.from("org_billing_documents").select("id", { count: "exact", head: true })
      .eq("organization_id", orgId).eq("doc_kind", "invoice")
      .is("paid_at", null).lte("created_at", sevenDaysAgo),
    sb.from("document_signatures").select("id", { count: "exact", head: true })
      .eq("organization_id", orgId).in("status", ["sent", "viewed"])
      .lte("expires_at", threeDaysFromNow).gte("expires_at", now),
  ]);

  return {
    homeworkPending: homework.count ?? 0,
    billingUnpaid: billing.count ?? 0,
    signaturesExpiring: signatures.count ?? 0,
  };
}

const PREVIEW_LIMIT = 3;

async function fetchEnrollmentPreview(orgId: string) {
  // The FK is enrollment_requests.course_id → courses.id. Filter on the
  // server so large schools don't lose courses to a row limit or a long URL.
  const { data, count, error } = await supabase
    .from("enrollment_requests")
    .select("id, course_id, user_id, created_at, courses!inner(id, organization_id, title)", { count: "exact" })
    .eq("courses.organization_id", orgId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .order("id")
    .limit(PREVIEW_LIMIT);

  if (error) throw error;
  if (!data || count === null || !Number.isSafeInteger(count) || data.length !== Math.min(count, PREVIEW_LIMIT)
    || data.some(row => row.courses?.organization_id !== orgId || row.courses.id !== row.course_id)) {
    throw new Error("Не удалось проверить список заявок");
  }
  return { count, requests: data };
}

async function fetchApplicantNames(userIds: string[]) {
  // Only read visible profiles, and only after the user opens the preview.
  const { data, error } = await supabase.from("profiles")
    .select("user_id, full_name, email").in("user_id", userIds);
  if (error || !data) throw error ?? new Error("Нет ответа при загрузке имён");
  return new Map(data.map(profile => [profile.user_id, profile.full_name?.trim() || profile.email] as const));
}

interface AttentionCardProps {
  label: string;
  count: number;
  icon: React.ElementType;
  accent: string;
  onClick: () => void;
  active?: boolean;
}

function AttentionCard({ label, count, icon: Icon, accent, onClick, active }: AttentionCardProps) {
  return (
    <button
      aria-expanded={active}
      onClick={onClick}
      className={cn(
        "group relative flex items-center gap-3 p-3.5 rounded-xl",
        "border bg-card hover:shadow-sm transition-all text-left w-full overflow-hidden",
        active ? "border-primary/60 ring-2 ring-primary/20" : "border-border hover:border-primary/40",
      )}
    >
      <div className={cn("shrink-0 w-10 h-10 rounded-lg flex items-center justify-center", accent)}>
        <Icon className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground truncate">{label}</p>
        <p className="text-xl font-bold leading-tight">{count}</p>
      </div>
      <ChevronRight
        className={cn(
          "w-4 h-4 text-muted-foreground/60 transition-all",
          "group-hover:text-primary group-hover:translate-x-0.5",
          active && "rotate-90 text-primary",
        )}
      />
    </button>
  );
}

export function RequiresAttentionWidget() {
  const navigate = useNavigate();
  const d = useOrgDashboard();
  const { updateParams } = useUrlNavigation();
  const permissions = useStaffPermissions();
  const orgId = d.organizationId;
  const actorId = d.user?.id;
  const canReadRequests = !!actorId && !!orgId && isCurrentOrganizationAccess(permissions, orgId)
    && permissions.canSeeOrgTab("courses") && permissions.can("courses.read")
    && d.featureAccess.ready && d.isEnabled("courses");
  const canOpenInbox = canReadRequests && permissions.canSeeOrgTab("chats") && permissions.can("chats.read");
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const scope = `${orgId}:${actorId}`;
  const expanded = expandedFor === scope;

  const { data } = useQuery({
    queryKey: orgId ? qk.org.attentionWidget(orgId) : ["__noop__"],
    enabled: !!orgId,
    queryFn: () => fetchCounts(orgId!),
    staleTime: 60 * 1000,
    refetchOnMount: true,
  });

  const enrollment = useQuery({
    queryKey: [...qk.org.enrollmentRequests(orgId ?? ""), "preview", actorId],
    enabled: canReadRequests,
    queryFn: () => fetchEnrollmentPreview(orgId!),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
    refetchOnMount: "always",
  });
  const requestError = canReadRequests && (enrollment.isError || enrollment.isPaused);
  const preview = canReadRequests && !requestError ? enrollment.data : undefined;
  const userIds = [...new Set(preview?.requests.map(row => row.user_id))];
  const names = useQuery({
    queryKey: [...qk.org.enrollmentRequests(orgId ?? ""), "names", actorId, userIds],
    enabled: expanded && userIds.length > 0,
    queryFn: () => fetchApplicantNames(userIds),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const otherCounts = data ?? { homeworkPending: 0, billingUnpaid: 0, signaturesExpiring: 0 };
  const total = (preview?.count ?? 0) + otherCounts.homeworkPending + otherCounts.billingUnpaid + otherCounts.signaturesExpiring;
  if (total === 0 && !requestError) return null;

  const openCourseRequests = (courseId: string) => updateParams(prev => {
    const next = resolveTabParams(prev, "course-details");
    next.set("courseId", courseId);
    next.set("courseSection", "requests");
    next.delete("courseSettingsSection");
    return next;
  });

  const openInbox = () => updateParams(prev => {
    const next = resolveTabParams(prev, "chats");
    next.set("chatSection", "requests");
    next.delete("chatId");
    next.delete("chatTab");
    return next;
  });

  return (
    <Card className="p-4 mb-4 rounded-2xl border-primary/20 bg-gradient-to-br from-primary/5 via-card to-card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          Требует внимания
        </h3>
        {data && (!canReadRequests || preview) && (
          <span className="text-xs text-muted-foreground">
            Всего событий: <span className="font-semibold text-foreground">{total}</span>
          </span>
        )}
      </div>
      {requestError && (
        <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          Не удалось загрузить заявки на зачисление.
          <Button size="sm" variant="outline" onClick={() => void enrollment.refetch()} disabled={enrollment.isFetching}>
            Повторить
          </Button>
          {canOpenInbox && <Button size="sm" variant="ghost" onClick={openInbox}>Заявки в чатах</Button>}
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {preview && preview.count > 0 && (
          <AttentionCard
            label="Заявки на зачисление"
            count={preview.count}
            icon={Inbox}
            accent="bg-blue-500/15 text-blue-600 dark:text-blue-400"
            onClick={() => setExpandedFor(expanded ? null : scope)}
            active={expanded}
          />
        )}
        {otherCounts.homeworkPending > 0 && (
          <AttentionCard
            label="Домашние на проверку"
            count={otherCounts.homeworkPending}
            icon={FileCheck2}
            accent="bg-amber-500/15 text-amber-600 dark:text-amber-400"
            onClick={() => d.tabNavigation.setActiveTab("homework-review" as never)}
          />
        )}
        {otherCounts.billingUnpaid > 0 && (
          <AttentionCard
            label="Счета без оплаты >7 дн."
            count={otherCounts.billingUnpaid}
            icon={Receipt}
            accent="bg-rose-500/15 text-rose-600 dark:text-rose-400"
            onClick={() => d.tabNavigation.setActiveTab("documents" as never)}
          />
        )}
        {otherCounts.signaturesExpiring > 0 && (
          <AttentionCard
            label="Подписи, ≤3 дн. до истечения"
            count={otherCounts.signaturesExpiring}
            icon={PenTool}
            accent="bg-violet-500/15 text-violet-600 dark:text-violet-400"
            onClick={() => navigate("/organization/signatures")}
          />
        )}
      </div>
      {expanded && preview && preview.count > 0 && (
        <div className="mt-3 pt-3 border-t border-border/60 space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Решение принимается в разделе «Заявки» курса. Виджет не меняет статус и не зачисляет ученика.
            </p>
            <Button size="sm" variant="ghost" onClick={() => void enrollment.refetch()} disabled={enrollment.isFetching}>
              Обновить заявки
            </Button>
          </div>
          {names.isError && (
            <p className="text-xs text-muted-foreground" role="status">
              Имена загрузить не удалось. Заявки можно открыть по курсу и дате.
              <Button size="sm" variant="link" onClick={() => void names.refetch()}>Повторить</Button>
            </p>
          )}
          {preview.requests.map(req => (
            <div
              key={req.id}
              className="flex flex-wrap sm:flex-nowrap items-center gap-3 p-2.5 rounded-lg bg-card border border-border"
            >
              <div className="flex-1 min-w-0 basis-48">
                <p className="text-sm font-medium truncate text-foreground">
                  {(!names.isError && names.data?.get(req.user_id)) || "Заявка на зачисление"}
                </p>
                <p className="text-xs text-muted-foreground break-words">
                  {req.courses.title} •{" "}
                  {format(new Date(req.created_at), "d MMM yyyy, HH:mm", { locale: ru })}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-8 shrink-0 gap-1"
                onClick={() => openCourseRequests(req.course_id)}
              >
                Заявки курса
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
          {canOpenInbox && (
            <Button variant="ghost" size="sm" className="w-full text-xs h-7 mt-1" onClick={openInbox}>
              Заявки в чатах
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
