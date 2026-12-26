import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BookOpen, ChevronRight, FileText, MessageCircle, Users } from "lucide-react";
import { fetchOrganizationStudentGroupCounts } from "@/api/students";
import { WorkspaceHero } from "@/components/workspace/WorkspaceHero";
import { useOrgDashboard } from "@/contexts/OrgDashboardContext";
import { supabase } from "@/integrations/supabase/client";
import { qk } from "@/lib/queryKeys";
import { hasOrganizationCourse } from "@/lib/organization/firstRun";
import { cn } from "@/lib/utils";

interface TodayProps {
  workspaceKey: string;
  coverUrl?: string | null;
  coverPosition?: string;
  organizationLabel: string;
  canReadStudents: boolean;
  canReadCourses: boolean;
  canReadDocuments: boolean;
  canReadChats: boolean;
  addStudent?: () => void;
  createCourse?: () => void;
}

// Keep this narrow read distinct from the full editable directory while
// sharing the existing invalidation prefixes for changes to groups and members.
async function recentGroups(orgId: string, signal: AbortSignal) {
  const { data, count, error } = await supabase.from("student_groups")
    .select("id, name", { count: "exact" })
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false }).order("id").limit(3)
    .abortSignal(signal);
  if (error) throw error;
  if (!data || count === null || data.length !== Math.min(count, 3)) {
    throw new Error("Не удалось подтвердить список групп");
  }
  return { rows: data, count };
}

const ru = new Intl.PluralRules("ru");
function quantity(n: number, one: string, few: string, many: string) {
  const form = ru.select(n);
  return n + " " + (form === "one" ? one : form === "few" ? few : many);
}
function learners(n: number) {
  return quantity(n, "слушатель", "слушателя", "слушателей");
}

export function OrganizationToday({
  workspaceKey, coverUrl, coverPosition, organizationLabel, canReadStudents,
  canReadCourses, canReadDocuments, canReadChats, addStudent, createCourse,
}: TodayProps) {
  const d = useOrgDashboard();
  const [firstRun, setFirstRun] = useState(false);
  const orgId = d.organizationId;
  const actor = d.user?.id;
  const canList = !!(canReadStudents && orgId && actor);
  const directory = useQuery({
    queryKey: [...qk.org.studentGroups(orgId ?? "none"), "today", actor],
    enabled: canList,
    queryFn: ({ signal }) => recentGroups(orgId!, signal),
    staleTime: 30_000,
    retry: false,
  });
  const groups = canList && directory.isSuccess ? directory.data : null;
  const counts = useQuery({
    queryKey: [...qk.org.studentGroupCounts(orgId ?? "none"), "today", actor],
    enabled: !!groups?.rows.length,
    queryFn: () => fetchOrganizationStudentGroupCounts(orgId!),
    staleTime: 30_000,
    retry: false,
  });
  const openGroups = () => d.tabNavigation.setActiveTab("students");
  const openGroup = d.tabNavigation.openGroupFolder;
  const firstGroup = groups?.rows[0];
  const summaryAvailable = d.hasSummaryData && !d.summaryErrorKind;
  const subtitle = [
    groups && quantity(groups.count, "группа", "группы", "групп"),
    canList && summaryAvailable && learners(d.stats.totalStudents),
    !canList && canReadCourses && summaryAvailable && quantity(d.stats.totalCourses, "курс", "курса", "курсов"),
  ].filter(Boolean).join(" · ");

  const steps = [
    ...(canReadCourses ? [{
      title: "Подготовить курс", detail: "Программа, уроки и проверка знаний",
      icon: BookOpen, action: () => d.tabNavigation.setActiveTab("courses"),
    }] : []),
    ...(canList ? [{
      title: addStudent ? "Добавить слушателей" : "Проверить список слушателей",
      detail: "Личные карточки и зачисления", icon: Users, action: addStudent ?? openGroups,
    }, {
      title: "Открыть группы", detail: "Состав группы и сроки обучения", icon: Users, action: openGroups,
    }] : []),
    ...(canReadDocuments ? [{
      title: "Проверить документы", detail: "Документы учебного центра",
      icon: FileText, action: () => d.tabNavigation.setActiveTab("documents"),
    }] : []),
  ];
  const starting = firstRun && steps.length > 0;
  const showGroups = canList && !starting;
  const hasCourse = canReadCourses && !d.isLoadingCourses && hasOrganizationCourse(d.courses);
  const fallback = steps[0] ?? (canReadChats
    ? { title: "Открыть чаты", detail: "Переписка учебного центра", icon: MessageCircle, action: () => d.tabNavigation.setActiveTab("chats") }
    : null);
  const focus = showGroups && firstGroup
    ? { title: firstGroup.name, detail: "Проверьте состав группы и сроки обучения.", label: "Открыть группу", action: () => openGroup(firstGroup.id) }
    : starting && hasCourse && addStudent
    ? { title: "Добавьте слушателей", detail: "Создайте карточку ученика, затем выберите для него курс.", label: "Добавить слушателя", action: addStudent }
    : (starting || groups?.count === 0) && createCourse && !hasCourse && !d.isLoadingCourses
    ? { title: "Подготовьте курс", detail: "Добавьте уроки и тесты. После публикации можно зачислить слушателей.", label: "К созданию курса", action: createCourse }
    : showGroups
    ? { title: "Учебные группы", detail: "Откройте список групп, чтобы перейти к участникам и программе обучения.", label: "Перейти к группам", action: openGroups }
    : fallback
    ? { title: fallback.detail, detail: undefined, label: fallback.title, action: fallback.action }
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[34px] font-medium leading-tight tracking-[-.035em] sm:text-[48px]">
            {starting ? "Первая группа" : "Сегодня"}
          </h1>
          <p className="mt-1 break-words text-sm text-muted-foreground">{subtitle || organizationLabel}</p>
        </div>
        {steps.length > 0 && (
          <div className="flex rounded-full bg-muted p-1 text-xs sm:text-sm" role="group" aria-label="Режим главной страницы">
            {["В работе", "Первый запуск"].map((label, index) => (
              <button key={label} type="button" aria-pressed={starting === (index === 1)}
                onClick={() => setFirstRun(index === 1)}
                className={cn("min-h-9 rounded-full px-3 font-medium sm:px-4",
                  starting === (index === 1) ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <WorkspaceHero workspaceKey={workspaceKey} coverUrl={coverUrl} coverPosition={coverPosition}
        eyebrow={focus ? organizationLabel : "Учебный центр"}
        title={focus?.title ?? organizationLabel} description={focus?.detail}>
        {focus && <button type="button" onClick={focus.action}>{focus.label} <ArrowRight aria-hidden className="size-4" /></button>}
      </WorkspaceHero>

      {(showGroups || starting) && (
        <section aria-labelledby="today-list-heading" className="pt-1">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold" id="today-list-heading">{starting ? "Путь группы" : "Группы"}</h2>
            {showGroups && (
              <button className="flex min-h-10 items-center gap-1 text-sm font-semibold text-teal-700 dark:text-teal-300"
                type="button" onClick={openGroups}>Все группы <ArrowRight aria-hidden className="size-4" /></button>
            )}
          </div>
          {showGroups && directory.isPending && <p role="status" className="py-4 text-sm text-muted-foreground">Загружаем группы…</p>}
          {showGroups && groups?.count === 0 && <p className="py-4 text-sm text-muted-foreground">Групп пока нет.</p>}
          {showGroups && (directory.isError || (groups && counts.isError)) && (
            <p role="status" className="py-3 text-sm text-muted-foreground">
              {directory.isError ? "Список групп недоступен." : "Не удалось получить численность групп."}{" "}
              <button type="button" className="font-medium underline underline-offset-2"
                onClick={() => void (directory.isError ? directory : counts).refetch()}>Повторить запрос</button>
            </p>
          )}
          {starting ? steps.map(({ title, detail, icon, action }) => (
            <TodayRow key={title} title={title} detail={detail} icon={icon} action={action} />
          )) : groups?.rows.map(group => {
            const active = counts.isSuccess ? counts.data.find(row => row.group_id === group.id)?.active_count : null;
            return <TodayRow key={group.id} title={group.name} icon={Users} action={() => openGroup(group.id)}
              detail={active != null && Number.isSafeInteger(active) && active >= 0 ? learners(active) : undefined} />;
          })}
        </section>
      )}
    </div>
  );
}

function TodayRow({ title, detail, icon: Icon, action }: {
  title: string; detail?: string; icon: typeof Users; action: () => void;
}) {
  return (
    <button type="button" onClick={action}
      className="flex w-full items-center gap-3 border-b border-border py-4 pr-12 lg:pr-0 text-left hover:bg-muted/50 sm:gap-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-teal-500/10 text-teal-700 dark:text-teal-300">
        <Icon aria-hidden className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1 break-words text-sm font-semibold">{title}
        {detail && <span className="mt-1 block text-xs font-normal text-muted-foreground">{detail}</span>}
      </span>
      <span className="flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-300 sm:text-sm">
        <span className="max-[380px]:sr-only">Открыть</span> <ChevronRight aria-hidden className="size-4" />
      </span>
    </button>
  );
}
