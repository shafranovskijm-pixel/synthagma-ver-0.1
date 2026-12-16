import { lazy, Suspense } from "react";
import { MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { LessonContext } from "@/components/support/studentCourseChoices";

const StudentOrgChat = lazy(() => import("@/components/student/StudentOrgChat")
  .then(({ StudentOrgChat }) => ({ default: StudentOrgChat })));

export function LessonQuestion({ studentId, context, onOpen }: {
  studentId: string; context: LessonContext; onOpen: () => void;
}) {
  return (
    <Dialog onOpenChange={open => { if (open) onOpen(); }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="h-auto max-w-full gap-2 whitespace-normal">
          <MessagesSquare className="size-4 shrink-0" />Задать вопрос учебному центру
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[min(85dvh,640px)] max-w-[min(96vw,32rem)] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 p-4 pr-10 text-left">
          <DialogTitle>Вопрос по уроку</DialogTitle>
          <DialogDescription>Курс и урок добавятся автоматически. Переписка сохранится в разделе «Чаты».</DialogDescription>
        </DialogHeader>
        <Suspense fallback={<p className="p-4" role="status">Открываем чат…</p>}>
          <StudentOrgChat studentUserId={studentId} question lesson={context} />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}
