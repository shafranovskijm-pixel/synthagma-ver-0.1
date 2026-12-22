import { useState, useEffect } from "react";
import { ClipboardList, Search, Clock, CheckCircle2, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { getCourseDetailsPath } from "@/lib/utils";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { isCurrentOrganizationAccess } from "@/hooks/useDocumentActionPermissions";
import { ChatAvatar } from "./ChatAvatar";

interface RequestItem {
  id: string;
  type: "enrollment" | "company";
  title: string;
  description?: string;
  status: string;
  createdAt: string;
  userName?: string;
  courseName?: string;
  courseId?: string;
}

interface ChatRequestsPanelProps {
  role: "admin" | "organization" | "student";
  organizationId?: string;
  userId?: string;
}

async function readEnrollments({ role, organizationId, userId }: ChatRequestsPanelProps) {
  const base = supabase.from("enrollment_requests");
  // Use an inner relation only when filtering by owner. Other roles may still
  // see a request under RLS even if the course title is no longer available.
  const query = role === "organization"
    ? base.select("id, course_id, status, created_at, user_id, courses!inner(title)").eq("courses.organization_id", organizationId!)
    : base.select("id, course_id, status, created_at, user_id, courses(title)");
  if (role === "student") query.eq("user_id", userId!);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(100);
  if (error || !data) throw error ?? new Error("Нет ответа при загрузке заявок");

  const names = new Map<string, string>();
  let profileWarning = false;
  if (data.length) {
    try {
      const { data: profiles, error } = await supabase
        .from("profiles")
        .select("user_id, full_name")
        .in("user_id", [...new Set(data.map(row => row.user_id))]);
      if (error || !profiles) throw error ?? new Error("Нет ответа при загрузке имён");
      for (const profile of profiles) {
        if (profile.full_name) names.set(profile.user_id, profile.full_name);
      }
    } catch {
      // Profile lookup is optional. A failed lookup must not hide the request.
      profileWarning = true;
    }
  }
  const items = data.map<RequestItem>(row => ({
    id: row.id,
    type: "enrollment",
    title: "Заявка на запись",
    description: row.courses?.title || "",
    status: row.status,
    createdAt: row.created_at,
    userName: names.get(row.user_id) || "Без имени",
    courseName: row.courses?.title,
    courseId: row.course_id,
  }));
  return { items, profileWarning };
}

async function readCompanyRequests(organizationId?: string) {
  const query = supabase
    .from("company_requests")
    .select("id, title, description, status, created_at, company_id")
    .order("created_at", { ascending: false })
    .limit(100);
  if (organizationId) query.eq("organization_id", organizationId);
  const { data, error } = await query;
  if (error || !data) throw error ?? new Error("Нет ответа при загрузке заявок компаний");
  return data.map<RequestItem>(row => ({
    id: row.id,
    type: "company",
    title: row.title,
    description: row.description || "",
    status: row.status,
    createdAt: row.created_at,
  }));
}

export function ChatRequestsPanel(props: ChatRequestsPanelProps) {
  // Never show the previous account's requests while changing context.
  return <ScopedRequestsPanel key={JSON.stringify([props.role, props.organizationId, props.userId])} {...props} />;
}

function ScopedRequestsPanel({ role, organizationId, userId }: ChatRequestsPanelProps) {
  const permissions = useStaffPermissions();
  const canOpenCourse = role === "organization" && organizationId && isCurrentOrganizationAccess(permissions, organizationId)
    && permissions.canSeeOrgTab("courses") && permissions.can("courses.read");
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");

  useEffect(() => {
    if ((role === "organization" && !organizationId) || (role === "student" && !userId)) {
      setWarnings(["Не удалось определить кабинет для загрузки заявок."]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void Promise.allSettled([
      readEnrollments({ role, organizationId, userId }),
      readCompanyRequests(organizationId),
    ]).then(([enrollments, companies]) => {
      if (!active) return;
      const items: RequestItem[] = [];
      const problems: string[] = [];
      if (enrollments.status === "fulfilled") {
        items.push(...enrollments.value.items);
        if (enrollments.value.profileWarning) problems.push("Не удалось загрузить имена учеников.");
      } else {
        problems.push("Не удалось загрузить заявки на запись.");
      }
      if (companies.status === "fulfilled") items.push(...companies.value);
      else problems.push("Не удалось загрузить заявки компаний.");
      setWarnings(problems);
      setRequests(items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
      setLoading(false);
    });
    return () => { active = false; };
  }, [role, organizationId, userId, reload]);

  const filtered = requests.filter(r => {
    if (filter !== "all" && r.status !== filter) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        r.title.toLowerCase().includes(q) ||
        r.userName?.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const statusIcon = (status: string) => {
    switch (status) {
      case "pending": return <Clock className="w-3.5 h-3.5 text-amber-500" />;
      case "approved": return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />;
      case "rejected": return <XCircle className="w-3.5 h-3.5 text-destructive" />;
      default: return <Clock className="w-3.5 h-3.5 text-muted-foreground" />;
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case "pending": return "Ожидает";
      case "approved": return "Одобрена";
      case "rejected": return "Отклонена";
      default: return status;
    }
  };

  if (loading) {
    return <div className="flex justify-center py-12"><SigmaSpinner /></div>;
  }

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-border space-y-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск заявок..."
            className="pl-9"
          />
        </div>
        <div className="flex gap-1">
          {(["all", "pending", "approved", "rejected"] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`text-xs px-2.5 py-1 rounded-lg transition-colors ${
                filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary/50"
              }`}
            >
              {f === "all" ? "Все" : statusLabel(f)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {warnings.length > 0 && (
          <div role="alert" className="px-4 py-3 text-sm text-destructive">
            {warnings.join(" ")}{" "}
            <button type="button" className="underline" onClick={() => setReload(n => n + 1)}>Повторить</button>
          </div>
        )}
        {filtered.length === 0 && warnings.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <ClipboardList className="w-10 h-10 mx-auto mb-3 opacity-50" />
            <p className="text-sm">Нет заявок</p>
          </div>
        ) : (
          filtered.map(req => (
            <div
              key={`${req.type}:${req.id}`}
              className="px-4 py-3 border-b border-border/50 hover:bg-secondary/30 transition-colors"
            >
              <div className="flex items-start gap-3">
                <ChatAvatar name={req.userName || req.title} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium truncate">{req.userName || req.title}</span>
                    <Badge variant={req.type === "enrollment" ? "default" : "secondary"} className="text-[10px] px-1.5 py-0 shrink-0">
                      {req.type === "enrollment" ? "Запись" : "Компания"}
                    </Badge>
                  </div>
                  {req.description && (
                    <p className="text-xs text-muted-foreground truncate mt-0.5">{req.description}</p>
                  )}
                  {canOpenCourse && req.type === "enrollment" && req.courseId && (
                    <a href={getCourseDetailsPath(encodeURIComponent(req.courseId)) + "&courseSection=requests"}
                      className="inline-flex text-xs text-primary underline underline-offset-2 py-1">
                      Открыть заявки курса
                    </a>
                  )}
                  <div className="flex items-center gap-2 mt-1">
                    {statusIcon(req.status)}
                    <span className="text-[11px] text-muted-foreground">{statusLabel(req.status)}</span>
                    <span className="text-[10px] text-muted-foreground ml-auto">
                      {format(new Date(req.createdAt), "dd.MM.yy HH:mm", { locale: ru })}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
