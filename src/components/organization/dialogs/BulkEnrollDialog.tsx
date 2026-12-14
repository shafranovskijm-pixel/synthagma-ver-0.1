import { classifiedCourseTitle } from "@/lib/courseClassification";
import { matchesEnrollmentCourse, PracticeCaption, useEnrollmentPractice } from "./EnrollmentPractice";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle } from "@/components/ui/dialog";
import {
  GraduationCap,
  BookOpen,
  Check } from "lucide-react";
import type { Company } from "@/hooks/useCompaniesManager";
import { CourseGroupedList } from "./CourseGroupedList";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";

interface CourseCategory {
  id: string;
  name: string;
  color: string;
}

interface Course {
  id: string;
  source_course_id?: string | null;
  title: string;
  is_published: boolean;
  category_id?: string | null;
}

interface BulkEnrollDialogProps {
  open: boolean;
  organizationId?: string | null;
  onOpenChange: (open: boolean) => void;
  company: Company | null;
  courses: Course[];
  selectedCourseIds: string[];
  isLoading: boolean;
  isEnrolling: boolean;
  onToggleCourse: (courseId: string) => void;
  onEnroll: () => void;
  categories?: CourseCategory[];
  getCategoryById?: (id?: string | null) => CourseCategory | undefined;
}

export function BulkEnrollDialog({
  open,
  organizationId,
  onOpenChange,
  company,
  courses,
  selectedCourseIds,
  isLoading,
  isEnrolling,
  onToggleCourse,
  onEnroll,
  getCategoryById = () => undefined }: BulkEnrollDialogProps) {
  const [search, setSearch] = useState("");
  useEffect(() => { setSearch(""); }, [open, organizationId, company?.id]);
  const practice = useEnrollmentPractice(open && !isLoading, organizationId, courses);
  const visible = courses.filter(c => matchesEnrollmentCourse(c, search, practice.codes));
  const validSelection = selectedCourseIds.length > 0 &&
    selectedCourseIds.every(id => courses.some(c => c.id === id && c.is_published));
  return (
    <Dialog open={open} onOpenChange={value => { if (!isEnrolling) onOpenChange(value); }}>
      <DialogContent className="rounded-2xl max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="font-display flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-orange-500" />
            Зачислить на курсы
          </DialogTitle>
          <DialogDescription>
            Выберите курсы для зачисления всех учеников компании «{company?.name}»
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4 flex-1 overflow-hidden flex flex-col">
          <Input aria-label="Поиск курсов" placeholder="Название или шифр, например Б.9.3"
            value={search} disabled={isLoading || isEnrolling} onChange={e => setSearch(e.target.value)} />
          {practice.notice && <p role="status" className="text-sm text-muted-foreground">{practice.notice}</p>}
          {selectedCourseIds.length > 0 && (
            <div className="flex items-center gap-2 px-3 py-2 bg-orange-500/10 rounded-lg w-fit">
              <Check className="w-4 h-4 text-orange-500" />
              <span className="text-sm font-medium">{selectedCourseIds.length} курсов выбрано</span>
            </div>
          )}

          <div className="flex-1 overflow-y-auto border border-border rounded-xl p-2">
            {isLoading ? (
              <div className="flex items-center justify-center py-12">
                <SigmaSpinner size="lg" />
              </div>
            ) : !courses.some(c => c.is_published) ? (
              <div className="text-center py-12 text-muted-foreground">
                <BookOpen className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p>Нет доступных курсов</p>
              </div>
            ) : (
              <CourseGroupedList
                courses={visible}
                getCategoryById={getCategoryById}
                emptyMessage={practice.notice || "Курсы не найдены"}
                renderCourse={(course) => {
                  const isSelected = selectedCourseIds.includes(course.id);
                  return (
                    <label
                      key={course.id}
                      className={`flex items-center gap-4 p-4 hover:bg-secondary/50 transition-colors cursor-pointer rounded-xl ${
                        isSelected ? "bg-orange-500/5" : ""
                      }`}
                    >
                      <Checkbox
                        disabled={isEnrolling}
                        aria-label={classifiedCourseTitle(course.title, course.id, course.source_course_id)}
                        checked={isSelected}
                        onCheckedChange={() => onToggleCourse(course.id)}
                      />
                      <span className="flex min-w-0 items-center gap-3 flex-1">
                        <span className="w-10 h-10 shrink-0 rounded-lg bg-orange-500/10 flex items-center justify-center">
                          <BookOpen className="w-5 h-5 text-orange-500" />
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium">{classifiedCourseTitle(course.title, course.id, course.source_course_id)}</span>
                          <PracticeCaption codes={practice.codes.get(course.id)} />
                        </span>
                      </span>
                      <span className="text-xs px-2 py-1 rounded-full bg-sigma-green/10 text-sigma-green">Опубликован</span>
                    </label>
                  );
                }}
              />
            )}
          </div>
        </div>

        <div className="flex justify-between pt-4 border-t border-border">
          <Button
            variant="outline"
            className="rounded-xl"
            disabled={isEnrolling}
            onClick={() => onOpenChange(false)}
          >
            Отмена
          </Button>
          <Button
            className="btn-gradient rounded-xl gap-2"
            onClick={onEnroll}
            disabled={!validSelection || isLoading || isEnrolling}
          >
            {isEnrolling ? (
              <>
                <SigmaSpinner size="sm" />
                Зачисление...
              </>
            ) : (
              <>
                <GraduationCap className="w-4 h-4" />
                Зачислить ({selectedCourseIds.length})
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
