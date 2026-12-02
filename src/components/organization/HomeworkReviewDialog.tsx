import { useState } from "react";
import { HomeworkAttachmentLink } from '@/components/course-learning/HomeworkAttachmentLink';
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Send, Paperclip, ExternalLink, Clock, CheckCircle2, AlertCircle, RotateCcw } from "lucide-react";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";

interface Submission {
  id: string;
  course_id?: string;
  lesson_id?: string;
  content: string | null;
  attachments: any[];
  status: string;
  score: number | null;
  reviewer_comment: string | null;
  submitted_at: string;
  student_name?: string;
  student_email?: string;
  lesson_title?: string;
  course_title?: string;
}

interface Props {
  submission: Submission;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: () => void;
}

const statusConfig: Record<string, { label: string; color: string }> = {
  pending: { label: "Ждёт проверки", color: "bg-amber-500/10 text-amber-600 border-amber-500/20" },
  revision: { label: "На доработке", color: "bg-orange-500/10 text-orange-600 border-orange-500/20" },
  approved: { label: "Выполнено", color: "bg-green-500/10 text-green-600 border-green-500/20" },
  rejected: { label: "Незачёт", color: "bg-destructive/10 text-destructive border-destructive/20" } };

const PB4_COURSE_ID = "2c333f8c-4eb5-4a24-8e49-67b5ffd35072";
const PB4_PRACTICE_LESSON_IDS = new Set([
  "b70cf0b1-c6c3-40e9-a68f-e9ffea19c7b3",
  "fdf016ab-9286-4d58-94ec-989dd4e68e82",
  "6f1ac542-8b8c-42bc-9852-a5502104f1a3",
  "dff409ed-5e47-40c3-bef3-c76850edfafe",
]);

export function HomeworkReviewDialog({ submission, open, onOpenChange, onUpdated }: Props) {
  const [comment, setComment] = useState(submission.reviewer_comment || "");
  const [score, setScore] = useState<string>(submission.score?.toString() || "");
  const [newStatus, setNewStatus] = useState(submission.status === "pending" ? "approved" : submission.status);
  const [saving, setSaving] = useState(false);

  const requiresPracticeEvidence = submission.course_id === PB4_COURSE_ID
    && PB4_PRACTICE_LESSON_IDS.has(submission.lesson_id || "")
    && newStatus === "approved";

  const handleSubmit = async () => {
    if (requiresPracticeEvidence) {
      const numericScore = Number(score);
      if (!score.trim() || !Number.isInteger(numericScore) || numericScore < 0 || numericScore > 100) {
        toast.error("Укажите целый балл от 0 до 100 для зачёта практики.");
        return;
      }
      if (!comment.trim()) {
        toast.error("Добавьте комментарий о фактически проверенной практике.");
        return;
      }
    }
    setSaving(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      const reviewerId = authData.user?.id;
      if (authError || !reviewerId) {
        toast.error("Ошибка сохранения");
        return;
      }

      const { data: updatedSubmission, error } = await supabase
        .from("homework_submissions")
        .update({
          status: newStatus,
          reviewer_comment: comment.trim() || null,
          score: requiresPracticeEvidence ? Number(score) : score ? parseInt(score) : null,
          reviewer_id: reviewerId,
          reviewed_at: new Date().toISOString() })
        .eq("id", submission.id)
        .select("id, status, reviewer_id")
        .maybeSingle();

      if (error || !updatedSubmission || updatedSubmission.id !== submission.id
        || updatedSubmission.status !== newStatus || updatedSubmission.reviewer_id !== reviewerId) {
        toast.error("Ошибка сохранения");
        return;
      }

      // Fire-and-forget student notification (in-app + email if enabled)
      supabase.functions.invoke("notify-homework-graded", { body: { submission_id: submission.id } })
        .catch((e) => console.error("notify-homework-graded invoke error:", e));
      toast.success("Проверка сохранена");
      onUpdated();
    } catch {
      toast.error("Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            Проверка задания
            <Badge variant="outline" className={statusConfig[submission.status]?.color}>
              {statusConfig[submission.status]?.label || submission.status}
            </Badge>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Student info */}
          <div className="flex items-center gap-4 p-4 bg-muted/30 rounded-xl">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold">
              {(submission.student_name || "?")[0].toUpperCase()}
            </div>
            <div>
              <p className="font-medium">{submission.student_name}</p>
              <p className="text-xs text-muted-foreground">{submission.student_email}</p>
            </div>
            <div className="ml-auto text-right">
              <p className="text-sm font-medium">{submission.lesson_title}</p>
              <p className="text-xs text-muted-foreground">{submission.course_title}</p>
            </div>
          </div>

          {/* Student's answer */}
          <div>
            <Label className="text-sm font-semibold mb-2 block">Ответ ученика</Label>
            <div className="bg-card border border-border rounded-xl p-4 text-sm whitespace-pre-wrap min-h-[80px]">
              {submission.content || <span className="text-muted-foreground italic">Текст не предоставлен</span>}
            </div>
            {Array.isArray(submission.attachments) && submission.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {submission.attachments.map((att: any, i: number) => (
                  <HomeworkAttachmentLink key={i} attachment={att} />
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-2">
              Отправлено: {new Date(submission.submitted_at).toLocaleString("ru-RU")}
            </p>
          </div>

          {/* Review form */}
          <div className="space-y-4 border-t border-border pt-4">
            <div className="space-y-2">
              <Label>{requiresPracticeEvidence ? "Комментарий преподавателя (обязательно для зачёта практики)" : "Комментарий преподавателя"}</Label>
              <Textarea
                required={requiresPracticeEvidence}
                value={comment}
                onChange={e => setComment(e.target.value)}
                placeholder="Напишите комментарий к работе ученика..."
                className="rounded-xl min-h-[100px]"
              />
            </div>

            {requiresPracticeEvidence && (
              <p className="text-xs text-muted-foreground">
                Преподаватель подтверждает фактическое выполнение практики и описывает проверенный результат в комментарии.
              </p>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Статус</Label>
                <Select value={newStatus} onValueChange={setNewStatus}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="approved">✅ Выполнено</SelectItem>
                    <SelectItem value="revision">🔄 На доработку</SelectItem>
                    <SelectItem value="rejected">❌ Незачёт</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{requiresPracticeEvidence ? "Балл (обязательно, 0–100)" : "Балл (необязательно)"}</Label>
                <Input
                  type="number"
                  required={requiresPracticeEvidence}
                  min={0}
                  max={100}
                  value={score}
                  onChange={e => setScore(e.target.value)}
                  placeholder="0-100"
                  className="rounded-xl"
                />
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Отмена</Button>
          <Button onClick={handleSubmit} disabled={saving} className="btn-gradient gap-2">
            {saving ? <SigmaSpinner size="sm" /> : <Send className="w-4 h-4" />}
            Отправить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
