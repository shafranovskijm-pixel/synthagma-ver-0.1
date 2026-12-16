import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { checkSavedCourse, type Check } from "@/hooks/course-builder/savedCourseCheck";

interface Props {
  courseId: string;
  organizationId: string;
  lessons: { id: string; type: string; title: string }[];
  onClose: () => void;
  onOpenLesson: (id: string) => void;
  onAI: () => void;
}

export function SavedCourseCheckDialog({ courseId, organizationId, lessons, onClose, onOpenLesson, onAI }: Props) {
  const [report, setReport] = useState<Check | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setReport(null);
    setError("");
    checkSavedCourse(courseId, organizationId, lessons, controller.signal).then(result => {
      if (!controller.signal.aborted) setReport(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Не удалось сверить все занятия. Обновите страницу и повторите проверку.");
    });
    return () => controller.abort();
  }, [courseId, organizationId, lessons]);

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Проверка заполнения</DialogTitle>
          <DialogDescription>
            Сверяем сохранённые материалы и наличие вопросов. Курс не меняется. Содержание и актуальность норм проверяет автор.
          </DialogDescription>
        </DialogHeader>
        {error ? <p role="alert">{error}</p> : !report ? <p role="status">Проверяем занятия…</p> : (
          <>
            <div className="rounded-xl bg-muted/50 p-3 text-sm" role="status">
              Проверено занятий: {report.reviewed}. {!report.reviewed ? "Нужен предпросмотр." : report.issues.length ? "Стоит посмотреть: " + report.issues.length + "." : "Явных пропусков не найдено."}
              {report.skipped > 0 && <p>Другие форматы проверьте в предпросмотре ({report.skipped}).</p>}
            </div>
            <div className="overflow-y-auto space-y-2 min-h-0">
              {report.issues.map(item => (
                <div key={item.id} className="rounded-xl border p-3 flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-40 break-words text-sm">
                    <p className="font-medium">{item.title}</p>
                    <p className="text-muted-foreground">{item.advice}</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => onOpenLesson(item.id)}>Открыть занятие</Button>
                </div>
              ))}
            </div>
            {report.allowAI
              ? <Button variant="outline" onClick={onAI}>Дополнительно проверить черновик с ИИ</Button>
              : <p className="text-xs text-muted-foreground">ИИ не запускался. Подробный анализ доступен для заполненных текстовых черновиков без сложных блоков.</p>}
          </>
        )}
        <Button onClick={onClose}>Закрыть</Button>
      </DialogContent>
    </Dialog>
  );
}
