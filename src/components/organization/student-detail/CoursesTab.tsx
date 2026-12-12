import { classifiedCourseTitle } from "@/lib/courseClassification";
import { isLearningProgressEpoch, isLearningProgressReset } from "@/lib/learningProgress";
import { BookOpen, FileSpreadsheet, CheckCircle, CalendarIcon, Save, Users, Clock, Timer, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { getStatusBadge } from "./StatusBadge";
import { supabase } from "@/integrations/supabase/client";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { format, differenceInDays, isPast } from "date-fns";
import { CancelCourseAssignmentButton } from "@/components/organization/CancelCourseAssignmentButton";
import { fetchEffectiveGroupMemberships } from "@/api/studentGroupMemberships";
import { AddStudentsToGroupsDialog } from "@/components/organization/groups/AddStudentsToGroupsDialog";

interface CoursesTabProps {
  enrollments: {
    learning_progress_epoch?: string | null;
    learning_progress_reset_at?: string | null;
    id: string;
    course_id: string;
    course_title: string;
    progress: number;
    status: string;
    started_at: string;
    completed_at?: string | null;
    time_spent: number;
    access_days?: number | null;
    expires_at?: string | null;
  }[];
  sourceIdByCourseId?: ReadonlyMap<string, string | null | undefined>;
  h: any;
  organizationId: string;
  studentUserId: string;
  onAddCourse?: () => void;
  isAddingCourse?: boolean;
}

interface StudentGroup {
  id: string;
  name: string;
  color: string | null;
}

export function formatEnrollmentAccessLabel(accessDays: number | null | undefined): string {
  if (accessDays === undefined) return "Доступ не подтверждён";
  if (accessDays === null) return "Доступ: без ограничений";
  return `Доступ: ${accessDays} дн.`;
}

export function CoursesTab({ enrollments: allEnrollments, sourceIdByCourseId, h, organizationId, studentUserId, onAddCourse, isAddingCourse = false }: CoursesTabProps) {
  const enrollments = allEnrollments.filter(enrollment => enrollment.status !== "cancelled");
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [editingDateId, setEditingDateId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState("");
  const [savingDateId, setSavingDateId] = useState<string | null>(null);
  const [editingAccessId, setEditingAccessId] = useState<string | null>(null);
  const [accessDaysValue, setAccessDaysValue] = useState("");
  const [savingAccessId, setSavingAccessId] = useState<string | null>(null);

  const [groups, setGroups] = useState<StudentGroup[]>([]);
  const [currentGroupId, setCurrentGroupId] = useState<string | null>(null);
  const [savingGroup, setSavingGroup] = useState(false);
  const [membershipGroupIds, setMembershipGroupIds] = useState<string[]>([]);
  const [membershipRevision, setMembershipRevision] = useState(0);
  const [showAddGroups, setShowAddGroups] = useState(false);

  useEffect(() => {
    if (!organizationId || !studentUserId) return;
    let cancelled = false;
    setGroups([]); setCurrentGroupId(null); setMembershipGroupIds([]); setShowAddGroups(false);
    const load = async () => {
      try {
      const [groupsRes, profileRes] = await Promise.all([
        supabase.from("student_groups").select("id, name, color").eq("organization_id", organizationId).order("name"),
        supabase.from("profiles").select("student_group_id").eq("organization_id", organizationId).eq("user_id", studentUserId).single(),
      ]);
      if (cancelled) return;
      if (groupsRes.error || profileRes.error) throw groupsRes.error || profileRes.error;
      setGroups(groupsRes.data || []);
      setCurrentGroupId((profileRes.data as any)?.student_group_id || null);
      const memberships = await fetchEffectiveGroupMemberships(supabase, organizationId, [studentUserId]);
      if (!cancelled) setMembershipGroupIds(memberships.map(row => row.group_id));
      } catch (error) {
        if (!cancelled) { console.error("Failed to load student groups", error); toast.error("Не удалось загрузить группы ученика"); }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [organizationId, studentUserId, membershipRevision]);

  const handleGroupChange = async (groupId: string) => {
    const value = groupId === "__none__" ? null : groupId;
    setSavingGroup(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ student_group_id: value } as any)
        .eq("organization_id", organizationId)
        .eq("user_id", studentUserId);
      if (error) throw error;
      setCurrentGroupId(value);
      setMembershipRevision(revision => revision + 1);
      toast.success(value ? "Основная группа изменена" : "Основная группа снята; дополнительные группы сохранены");
      h.onStudentUpdated?.();
    } catch (e: any) {
      toast.error("Ошибка: " + e.message);
    } finally {
      setSavingGroup(false);
    }
  };

  const handleManualComplete = async (enrollmentId: string) => {
    const observed = enrollments.find(row => row.id === enrollmentId);
    if (!observed || !isLearningProgressEpoch(observed.learning_progress_epoch)) {
      toast.error('Обновите данные ученика, чтобы подтвердить текущее прохождение.'); h.onStudentUpdated?.(); return;
    }
    setCompletingId(enrollmentId);
    try {
      const { data, error } = await supabase
        .rpc("manual_complete_course_at_epoch" as any, {
          p_enrollment_id: enrollmentId,
          p_organization_id: organizationId,
          p_expected_epoch: observed.learning_progress_epoch,
        });
      if (error) throw error;
      const confirmed = data as { enrollmentId?: string; learning_progress_epoch?: string } | null;
      if (confirmed?.enrollmentId !== enrollmentId || confirmed.learning_progress_epoch !== observed.learning_progress_epoch) throw new Error('Зачёт не подтверждён сервером');
      toast.success("Курс и тесты зачтены организацией");
      h.onStudentUpdated?.();
    } catch (e: any) {
      if (isLearningProgressReset(e)) { toast.error("Учебный прогресс изменён. Обновите данные перед зачётом."); h.onStudentUpdated?.(); }
      else toast.error("Ошибка: " + e.message);
    } finally {
      setCompletingId(null);
    }
  };

  const handleStartEditDate = (enrollment: CoursesTabProps["enrollments"][0]) => {
    setEditingDateId(enrollment.id);
    const date = enrollment.completed_at ? new Date(enrollment.completed_at) : new Date();
    setEditDate(format(date, "yyyy-MM-dd'T'HH:mm"));
  };

  const handleSaveDate = async (enrollmentId: string) => {
    setSavingDateId(enrollmentId);
    try {
      const newDate = new Date(editDate).toISOString();
      const { error } = await supabase
        .from("enrollments")
        .update({ completed_at: newDate })
        .eq("id", enrollmentId);
      if (error) throw error;
      toast.success("Дата завершения обновлена для ФРДО");
      setEditingDateId(null);
      h.onStudentUpdated?.();
    } catch (e: any) {
      toast.error("Ошибка: " + e.message);
    } finally {
      setSavingDateId(null);
    }
  };

  const handleStartEditAccess = (enrollment: CoursesTabProps["enrollments"][0]) => {
    setEditingAccessId(enrollment.id);
    setAccessDaysValue(enrollment.access_days?.toString() || "");
  };

  const handleSaveAccessDays = async (enrollmentId: string) => {
    setSavingAccessId(enrollmentId);
    try {
      const days = accessDaysValue.trim() === "" ? null : parseInt(accessDaysValue, 10);
      if (days !== null && (isNaN(days) || days < 1)) {
        toast.error("Укажите корректное количество дней (или оставьте пустым для безлимитного доступа)");
        setSavingAccessId(null);
        return;
      }
      const { error } = await supabase
        .from("enrollments")
        .update({ access_days: days } as any)
        .eq("id", enrollmentId);
      if (error) throw error;
      toast.success(days ? `Доступ ограничен: ${days} дней` : "Ограничение снято, доступ безлимитный");
      setEditingAccessId(null);
      h.onStudentUpdated?.();
    } catch (e: any) {
      toast.error("Ошибка: " + e.message);
    } finally {
      setSavingAccessId(null);
    }
  };

  const getAccessInfo = (e: CoursesTabProps["enrollments"][0]) => {
    if (!e.access_days || !e.expires_at) return null;
    const expiresAt = new Date(e.expires_at);
    const isExpired = isPast(expiresAt);
    const daysLeft = differenceInDays(expiresAt, new Date());
    return { isExpired, daysLeft, expiresAt };
  };

  const currentGroup = groups.find(g => g.id === currentGroupId);

  return (
    <div className="space-y-4">
      {/* Group selector */}
      {groups.length > 0 && (
        <div className="bg-card rounded-2xl border border-border p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" />
              <span className="font-semibold text-sm">Основная группа</span>
              {currentGroup && (
                <Badge variant="outline" className="ml-1" style={currentGroup.color ? { borderColor: currentGroup.color, color: currentGroup.color } : {}}>
                  {currentGroup.name}
                </Badge>
              )}
            </div>
            <Select
              value={currentGroupId || "__none__"}
              onValueChange={handleGroupChange}
              disabled={savingGroup}
            >
              <SelectTrigger className="w-[220px] h-9 rounded-lg text-sm">
                <SelectValue placeholder="Выберите группу" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Без основной группы</SelectItem>
                {groups.map(g => (
                  <SelectItem key={g.id} value={g.id}>
                    <span className="flex items-center gap-2">
                      {g.color && <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: g.color }} />}
                      {g.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {membershipGroupIds.filter(id => id !== currentGroupId).map(id => {
              const group = groups.find(item => item.id === id);
              return group && <Badge key={id} variant="outline">{group.name}</Badge>;
            })}
            <Button variant="outline" size="sm" onClick={() => setShowAddGroups(true)}>Добавить в группы</Button>
          </div>
        </div>
      )}
      <AddStudentsToGroupsDialog open={showAddGroups} onOpenChange={setShowAddGroups} organizationId={organizationId} userIds={[studentUserId]} groups={groups} onSaved={() => { setMembershipRevision(revision => revision + 1); h.onStudentUpdated?.(); }} />

      {/* Courses */}
      <div className="bg-card rounded-2xl border border-border p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold flex items-center gap-2"><BookOpen className="w-5 h-5 text-primary" />Курсы ({enrollments.length})</h3>
          {onAddCourse && (
            <Button size="sm" className="rounded-lg gap-2" onClick={onAddCourse} disabled={isAddingCourse}>
              <Plus className="w-4 h-4" />Добавить курс
            </Button>
          )}
        </div>
        {enrollments.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground"><BookOpen className="w-12 h-12 mx-auto mb-3 opacity-50" /><p>Ученик не зачислен на курсы</p></div>
        ) : (
          <div className="space-y-3">
            {enrollments.map((e) => {
              const accessInfo = getAccessInfo(e);
              return (
                <div key={e.id} className="p-4 rounded-xl bg-muted/50">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="font-medium">{classifiedCourseTitle(e.course_title, e.course_id, sourceIdByCourseId?.get(e.course_id))}</h4>
                    <div className="flex items-center gap-2">
                      {accessInfo && (
                        <Badge variant={accessInfo.isExpired ? "destructive" : "outline"} className="text-xs">
                          <Timer className="w-3 h-3 mr-1" />
                          {accessInfo.isExpired ? "Доступ истёк" : `${accessInfo.daysLeft} дн. осталось`}
                        </Badge>
                      )}
                      {getStatusBadge(e.status)}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-sm text-muted-foreground flex-wrap">
                    <span>Прогресс: {e.progress}%</span>
                    <span>Время: {h.formatDuration(e.time_spent)}</span>
                    {e.completed_at && editingDateId !== e.id && (
                      <button
                        className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer underline decoration-dotted underline-offset-2"
                        onClick={() => handleStartEditDate(e)}
                        title="Нажмите, чтобы изменить дату для ФРДО"
                      >
                        <CalendarIcon className="w-3.5 h-3.5" />
                        Завершён: {h.formatDate(e.completed_at)}
                      </button>
                    )}
                    {editingAccessId !== e.id && (
                      <button
                        className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer underline decoration-dotted underline-offset-2"
                        onClick={() => handleStartEditAccess(e)}
                        title="Ограничить доступ по дням"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        {formatEnrollmentAccessLabel(e.access_days)}
                      </button>
                    )}
                  </div>

                  {editingDateId === e.id && (
                    <div className="mt-2 flex items-center gap-2 p-2 rounded-lg bg-accent/5 border border-accent/20">
                      <Input
                        type="datetime-local"
                        value={editDate}
                        onChange={(ev) => setEditDate(ev.target.value)}
                        className="h-8 text-sm rounded-lg w-auto"
                      />
                      <Button size="sm" variant="default" className="h-8 rounded-lg gap-1.5 text-xs" onClick={() => handleSaveDate(e.id)} disabled={savingDateId === e.id}>
                        <Save className="w-3.5 h-3.5" />
                        {savingDateId === e.id ? "..." : "Сохранить для ФРДО"}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 rounded-lg text-xs" onClick={() => setEditingDateId(null)}>Отмена</Button>
                    </div>
                  )}

                  {editingAccessId === e.id && (
                    <div className="mt-2 flex items-center gap-2 p-2 rounded-lg bg-primary/5 border border-primary/20">
                      <Input
                        type="number"
                        min={1}
                        placeholder="Кол-во дней (пусто = безлимит)"
                        value={accessDaysValue}
                        onChange={(ev) => setAccessDaysValue(ev.target.value)}
                        className="h-8 text-sm rounded-lg w-[240px]"
                      />
                      <Button size="sm" variant="default" className="h-8 rounded-lg gap-1.5 text-xs" onClick={() => handleSaveAccessDays(e.id)} disabled={savingAccessId === e.id}>
                        <Save className="w-3.5 h-3.5" />
                        {savingAccessId === e.id ? "..." : "Сохранить"}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 rounded-lg text-xs" onClick={() => setEditingAccessId(null)}>Отмена</Button>
                    </div>
                  )}

                  <div className="w-full bg-muted rounded-full h-2 mt-2">
                    <div className="bg-primary rounded-full h-2 transition-all" style={{ width: `${Math.min(e.progress, 100)}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Очный зачёт завершает курс и его тесты. Онлайн-попытки и ответы сохраняются.</p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <CancelCourseAssignmentButton
                      enrollmentId={e.id} organizationId={organizationId} courseTitle={e.course_title}
                      progress={e.progress} timeSpent={e.time_spent} status={e.status} completedAt={e.completed_at}
                      onCancelled={() => h.onStudentUpdated?.()}
                    />
                    {(
                      <Button size="sm" variant="outline" className="rounded-lg gap-2" onClick={() => handleManualComplete(e.id)} disabled={completingId === e.id}>
                        <CheckCircle className="w-4 h-4" />
                        {completingId === e.id ? "Сохранение..." : "Зачесть курс очно"}
                      </Button>
                    )}
                    {e.status === "completed" && (
                      <Button size="sm" variant="outline" className="rounded-lg gap-2" onClick={() => { h.setSelectedEnrollmentForFRDO(e); h.setIsFRDODialogOpen(true); }}>
                        <FileSpreadsheet className="w-4 h-4" />Экспорт ФРДО
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
