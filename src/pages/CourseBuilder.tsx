import { useContext, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SigmaLogo } from "@/components/ui/SigmaLogo";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { ArrowLeft, Save, Eye, Plus, FileUp, Wand2, Check, AlertCircle, BookOpen, Layers, SearchCheck, History } from "lucide-react";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { SortableLessonItem } from "@/components/course-builder/SortableLessonItem";
import { CourseBuilderLessonsNav } from "@/components/course-builder/CourseBuilderLessonsNav";
import { AIGenerateDialog } from "@/components/course-builder/AIGenerateDialog";
import { AIActionsMenu } from "@/components/course-builder/AIActionsMenu";
import { QueryClientContext } from "@tanstack/react-query";
import { CourseGenerationDialog } from "@/components/course-builder/CourseGenerationDialog";
import { canGenerateFor, type Scope } from "@/components/course-builder/generationPreview";
import { orderCourseLessons } from "@/lib/courseLessonOrder";
import { SavedCourseCheckDialog } from "@/components/course-builder/SavedCourseCheckDialog";
import { CourseReviewDialog } from "@/components/course-builder/CourseReviewDialog";
import { CourseSnapshotsDialog } from "@/components/course-builder/CourseSnapshotsDialog";
import { CourseGenerationProgress } from "@/components/course-builder/CourseGenerationProgress";
import { useCourseBuilder } from "@/hooks/useCourseBuilder";
import { useCourseReview } from "@/hooks/useCourseReview";
import { useCourseSnapshots } from "@/hooks/useCourseSnapshots";

import { SigmaSpinner } from "@/components/ui/SigmaSpinner";

interface CourseBuilderProps {
  embedded?: boolean;
  embeddedCourseId?: string;
  onExitEditor?: () => void;
}


export default function CourseBuilder({ embedded, embeddedCourseId, onExitEditor }: CourseBuilderProps = {}) {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isSavingForPreview, setIsSavingForPreview] = useState(false);

  const {
    courseTitle, setCourseTitle, courseDescription, setCourseDescription,
    lessons, isLoading, isGenerating, isSaving, isImporting, hasUnsavedChanges,
    showExitDialog, setShowExitDialog, showAIGenerateDialog, setShowAIGenerateDialog,
    addLesson, updateLessons, updateLesson, isDraft, deleteLesson, toggleLesson, markAsChanged,
    handleAIGenerate, handleGenerateStructure, handleFileImport,
    canPlan, outline, acceptOutline, cancelOutline,
    handleSaveAndExit, handleExitWithoutSave, handleBackClick,
    sensors, handleDragEnd, saveCourse, autoSaveStatus,
    courseId: resolvedCourseId,
    organizationId, scopeError, lessonContentStatus, draftStatus, isCurrentContext, getCommittedCourseId,
    activeLessonId, setActiveLessonId, scrollToLesson, loadLessonContent,
    modules, createModule, renameModule, deleteModule, toggleModuleCollapsed,
    collapseAllModules, expandAllModules } = useCourseBuilder(embeddedCourseId);

  useEffect(() => { setIsSavingForPreview(false); }, [isCurrentContext]);

  // Lazy-load full content of the currently active lesson (list query omits content for perf).
  useEffect(() => {
    if (activeLessonId) void loadLessonContent(activeLessonId);
  }, [activeLessonId, loadLessonContent]);

  const {
    isReviewing, reviewResult, activeFindings, dismissedIds, appliedIds, applyingId,
    startReview, dismissFinding, dismissAll } = useCourseReview();
  const [checking, setChecking] = useState(false);
  const [showReviewDialog, setShowReviewDialog] = useState(false);
  const [showReviewConfirm, setShowReviewConfirm] = useState(false);
  useEffect(() => {
    setChecking(false);
    setShowReviewConfirm(false);
    setShowReviewDialog(false);
  }, [resolvedCourseId, organizationId, isCurrentContext]);
  const [showSnapshotsDialog, setShowSnapshotsDialog] = useState(false);

  const {
    snapshots, isLoading: snapshotsLoading, isCreating: snapshotCreating,
    isRestoring: snapshotRestoring, createSnapshot, restoreSnapshot, deleteSnapshot,
  } = useCourseSnapshots(resolvedCourseId ?? null, organizationId ?? null);
  

  // Подсветка активного урока в левом меню обновляется только по клику пользователя.
  // Автоматическое отслеживание видимости при скролле отключено намеренно —
  // оно создавало ощущение, что список «сам ездит» при прокрутке колесом.

  // Ctrl/Cmd+S — мгновенное сохранение курса
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!isSaving) {
          saveCourse(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSaving, saveCourse]);


  const handleStartReview = () => {
    if (!resolvedCourseId) {
      toast.error("Сначала сохраните курс");
      return;
    }
    if (hasUnsavedChanges || isSaving) {
      toast.info("Сохраните изменения перед проверкой.");
      return;
    }
    setChecking(true);
  };

  const runReviewAfterConfirm = async () => {
    setShowReviewConfirm(false);
    if (!resolvedCourseId || !isCurrentContext() || isSaving || hasUnsavedChanges) return;
    setShowReviewDialog(true);
    await startReview(resolvedCourseId);
  };

  const [generation, setGeneration] = useState<Scope | null>(null);
  const previewCache = useContext(QueryClientContext);
  useEffect(() => { setGeneration(null); }, [isCurrentContext, organizationId]);
  const handleGenerateLessonWithPrompt = (instructions: string, title: string) => {
    setGeneration({ kind: "new", instructions, lesson: {
      id: crypto.randomUUID(), title, content: "", type: "text", module_id: modules[0]?.id, expanded: true,
    } });
  };
  const openPreview = (id: string) => {
    const ids = new Set(lessons.map(l => l.id));
    previewCache?.removeQueries({ type: "inactive", predicate: ({ queryKey: [key, value] }) =>
      (key === "coursePreview" && value === id)
      || ((key === "lesson-content" || key === "testQuestions") && ids.has(String(value))) });
    navigate(`/course-preview/${id}`);
  };

  const handlePreview = async () => {
    if (!isCurrentContext()) return;
    if (resolvedCourseId && !hasUnsavedChanges) {
      openPreview(resolvedCourseId);
      return;
    }
    setIsSavingForPreview(true);
    const success = await saveCourse(true);
    if (!isCurrentContext()) return;
    setIsSavingForPreview(false);
    if (success) {
      const committedId = getCommittedCourseId();
      setTimeout(() => {
        if (!isCurrentContext()) return;
        if (committedId && getCommittedCourseId() === committedId) {
          toast.success("Курс сохранён");
          openPreview(committedId);
        } else {
          toast.error("Не удалось определить ID курса");
        }
      }, 100);
    }
  };

  if (isLoading) return <div className={cn(embedded ? "py-16" : "min-h-screen", "bg-background flex items-center justify-center")}><SigmaSpinner size="lg" /></div>;

  if (scopeError) return (
    <div className={cn(embedded ? "py-12" : "min-h-screen", "bg-background flex items-center justify-center px-4")}>
      <div className="w-full max-w-lg rounded-2xl border border-destructive/30 bg-card p-6 text-center shadow-sm">
        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-destructive/10">
          <AlertCircle className="h-6 w-6 text-destructive" />
        </span>
        <h1 className="font-display text-lg font-semibold">Организация курса не подтверждена</h1>
        <p className="mt-2 text-sm text-muted-foreground">{scopeError}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button variant="outline" className="rounded-xl" onClick={handleBackClick}>Вернуться к курсам</Button>
          <Button className="rounded-xl" onClick={() => window.location.reload()}>Повторить проверку</Button>
        </div>
      </div>
    </div>
  );

  return (
    <TooltipProvider delayDuration={300}>
    <div className={cn(embedded ? "" : "min-h-screen", "bg-background")}>
      {!embedded && (
        <header className="bg-card border-b border-border sticky top-0 z-10">
          <div className="container mx-auto px-3 sm:px-6 py-3 sm:py-4 flex items-center justify-between backdrop-blur-sm bg-card/80">
            <div className="flex items-center gap-2 sm:gap-4">
              <Tooltip><TooltipTrigger asChild>
                <Button variant="ghost" size="sm" onClick={handleBackClick} className="rounded-xl"><ArrowLeft className="w-4 h-4 mr-2" />Назад</Button>
              </TooltipTrigger><TooltipContent>Вернуться к списку курсов</TooltipContent></Tooltip>
              <SigmaLogo size="sm" />
            </div>
            <div className="flex items-center gap-3">
              <Tooltip><TooltipTrigger asChild>
                <Button variant="outline" onClick={handlePreview} disabled={isSavingForPreview} className="rounded-xl gap-2">
                  {isSavingForPreview ? <SigmaSpinner size="sm" /> : <Eye className="w-4 h-4" />}
                  <span className="hidden sm:inline">{isSavingForPreview ? 'Сохранение...' : 'Предпросмотр'}</span>
                </Button>
              </TooltipTrigger><TooltipContent>Посмотреть курс глазами ученика</TooltipContent></Tooltip>
            </div>
          </div>
        </header>
      )}

      {!embedded && (
      <div className="fixed bottom-0 inset-x-0 z-50 bg-gradient-to-t from-background via-background to-transparent pb-3 sm:pb-4 pt-6 sm:pt-8 pointer-events-none">
        <div className="container mx-auto px-3 sm:px-6 pointer-events-auto flex flex-col items-center gap-2">
          <Tooltip><TooltipTrigger asChild>
            <Button onClick={() => saveCourse()} disabled={isSaving} size="lg" className="btn-gradient rounded-2xl gap-2 sm:gap-3 px-6 sm:px-8 py-5 sm:py-6 text-base sm:text-lg font-semibold shadow-2xl hover:scale-105 transition-transform w-full sm:w-auto">
              {isSaving ? <SigmaSpinner /> : <Save className="w-5 h-5" />}
              {isSaving ? "Сохранение..." : "Сохранить курс"}
              {hasUnsavedChanges && !isSaving && <span className="ml-1 w-2 h-2 rounded-full bg-white/80 animate-pulse" />}
            </Button>
          </TooltipTrigger><TooltipContent>Сохранить все изменения курса</TooltipContent></Tooltip>
          {autoSaveStatus === 'saved' && (
            <span className="text-xs text-sigma-green flex items-center gap-1 animate-in fade-in">
              <Check className="w-3 h-3" /> Сохранено
            </span>
          )}
          {autoSaveStatus === 'saving' && (
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <SigmaSpinner size="xs" /> Автосохранение...
            </span>
          )}
          {autoSaveStatus === 'newer-edits' && <span className="text-xs text-muted-foreground">Есть новые изменения. Сохраните курс.</span>}
          {autoSaveStatus === 'error' && (
            <span className="text-xs text-destructive flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> Не удалось сохранить весь курс
            </span>
          )}
        </div>
      </div>
      )}

      <div className={cn(embedded ? "px-0 py-4" : "container mx-auto px-3 sm:px-6 py-4 sm:py-8 pb-28 sm:pb-32")}>
        {draftStatus && <p role="status" className="mb-4 text-sm text-muted-foreground">{draftStatus}</p>}
        <div className="flex gap-4 lg:gap-6 items-start">
          {/* LEFT: sticky lessons navigation (desktop) */}
          <CourseBuilderLessonsNav
            lessons={lessons}
            modules={modules}
            activeLessonId={activeLessonId}
            sensors={sensors}
            onDragEnd={handleDragEnd}
            onLessonClick={scrollToLesson}
            onBack={onExitEditor}
            backLabel="Назад к разделам курса"
            embedded={embedded}
            onAddLesson={addLesson}
            onOpenAIDialog={() => setShowAIGenerateDialog(true)}
            onCreateModule={createModule}
            onRenameModule={renameModule}
            onDeleteModule={deleteModule}
            onToggleModuleCollapsed={toggleModuleCollapsed}
            onCollapseAll={collapseAllModules}
            onExpandAll={expandAllModules}
          />

          {/* CENTER: main content */}
          <div className="flex-1 min-w-0 space-y-6">
            {/* Persistent generation progress — visible after page reload too */}
            {resolvedCourseId && <CourseGenerationProgress courseId={resolvedCourseId} />}
            <div className="bg-card rounded-2xl border border-border border-t-2 border-t-primary/30">
              <Accordion type="single" collapsible>
                <AccordionItem value="info" className="border-b-0">
                  <AccordionTrigger className="px-4 sm:px-6 py-3 hover:no-underline">
                    <span className="flex items-center gap-2 font-display text-base font-semibold">
                      <BookOpen className="w-5 h-5 text-primary" />Информация о курсе
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="px-4 sm:px-6 pb-4 sm:pb-6 space-y-4">
                    <div className="space-y-2"><Label>Название курса</Label><Input value={courseTitle} onChange={e => { setCourseTitle(e.target.value); markAsChanged(); }} placeholder="Введите название курса" className="text-lg font-medium" /></div>
                    <div className="space-y-2"><Label>Описание</Label><Textarea value={courseDescription} onChange={e => { setCourseDescription(e.target.value); markAsChanged(); }} placeholder="О чем этот курс?" className="min-h-[100px]" /></div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </div>

            <div className="bg-card rounded-2xl border border-border p-4 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 sm:mb-6 gap-3">
                <h2 className="font-display text-lg sm:text-xl font-semibold">Содержание курса</h2>
                <div className="flex gap-2 sm:gap-3">
                  <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={isImporting} className="h-auto py-2 px-3 flex flex-col items-center gap-0.5">
                    <span className="flex items-center gap-1.5"><FileUp className="w-4 h-4" />{isImporting ? 'Импорт...' : 'Импорт'}</span>
                    <span className="text-[10px] text-muted-foreground font-normal">DOCX, TXT, MD, HTML</span>
                  </Button>
                  <input type="file" ref={fileInputRef} onChange={handleFileImport} multiple accept=".docx,.txt,.md,.html,.htm" className="hidden" />
                  <AIActionsMenu
                    isGenerating={isGenerating}
                    isReviewing={isReviewing}
                    canPlan={canPlan}
                    reviewDisabled={!resolvedCourseId || !organizationId || !lessons.length || isSaving || isImporting}
                    courseId={resolvedCourseId}
                    onGenerateStructure={(p) => handleGenerateStructure(p)}
                    onGenerateMaterials={lessons.some(canGenerateFor) && !isSaving && !isImporting
                      ? () => setGeneration({ kind: "course" }) : undefined}
                    onStartReview={handleStartReview}
                    onGenerateLessonWithPrompt={handleGenerateLessonWithPrompt}
                  />

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="outline" size="sm" onClick={() => setShowSnapshotsDialog(true)} disabled={!resolvedCourseId} className="h-auto py-2 px-3 flex flex-col items-center gap-0.5">
                        <span className="flex items-center gap-1.5"><History className="w-4 h-4" />История версий</span>
                        <span className="text-[10px] text-muted-foreground font-normal">Откат и снимки курса</span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Здесь можно создать снимок курса и открыть сохранённые версии.</TooltipContent>
                  </Tooltip>
                </div>
              </div>

              {(() => {
                const activeLesson = lessons.find(l => l.id === activeLessonId) ?? null;
                const activeIndex = activeLesson ? lessons.findIndex(l => l.id === activeLesson.id) : -1;

                if (lessons.length === 0) {
                  return (
                    <div className="text-center py-10 sm:py-16 border-2 border-dashed border-border rounded-xl">
                      <Layers className="w-12 h-12 sm:w-16 sm:h-16 mx-auto text-primary/20 mb-4" />
                      <h3 className="text-lg font-semibold mb-2">Начните создавать курс</h3>
                      <p className="text-muted-foreground mb-6 max-w-md mx-auto text-sm">Добавьте первый урок или импортируйте материалы.</p>
                      <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 justify-center px-4">
                        <Button variant="outline" onClick={() => addLesson('text')} className="gap-2" size="sm"><Plus className="w-4 h-4" />Добавить урок</Button>
                        <Button variant="outline" onClick={() => fileInputRef.current?.click()} className="gap-2" size="sm"><FileUp className="w-4 h-4" />Импорт</Button>
                        {canPlan && <Button onClick={() => handleGenerateStructure()} disabled={isGenerating} variant="outline" className="gap-2" size="sm"><Wand2 className="w-4 h-4" />Составить план</Button>}
                      </div>
                    </div>
                  );
                }

                if (!activeLesson) {
                  return (
                    <div className="text-center py-10 sm:py-16 border-2 border-dashed border-border rounded-xl">
                      <BookOpen className="w-12 h-12 sm:w-16 sm:h-16 mx-auto text-primary/20 mb-4" />
                      <h3 className="text-lg font-semibold mb-2">Выберите урок слева</h3>
                      <p className="text-muted-foreground max-w-md mx-auto text-sm">
                        Нажмите на урок в боковом меню, чтобы открыть его редактор. Или создайте новый через кнопку «+ Добавить урок».
                      </p>
                    </div>
                  );
                }

                return (
                  <SortableLessonItem
                    key={activeLesson.id}
                    lesson={activeLesson}
                    index={activeIndex}
                    onUpdate={(updates) => updateLesson(activeLesson.id, updates)}
                    onDelete={() => {
                      const idx = activeIndex;
                      deleteLesson(activeLesson.id);
                      const next = lessons[idx + 1] ?? lessons[idx - 1] ?? null;
                      setActiveLessonId(next ? next.id : null);
                    }}
                    onToggle={() => toggleLesson(activeLesson.id)}
                    courseId={resolvedCourseId}
                    courseTitle={courseTitle}
                    courseDescription={courseDescription}
                    organizationId={organizationId}
                    contentStatus={lessonContentStatus[activeLesson.id]}
                    onRetryContent={() => { void loadLessonContent(activeLesson.id); }}
                    onDraft={mode => setGeneration({ kind: "lesson", id: activeLesson.id, mode })}
                    onSaveQuestionBank={() => saveCourse(true)}
                  />
                );
              })()}
            </div>

            {/* Embedded save bar — внутри центральной колонки, чтобы не перекрывать боковые sticky-панели */}
            {embedded && (
              <div className="sticky bottom-4 z-30 flex flex-col items-center gap-2 pt-4 pointer-events-none">
                <div className="pointer-events-auto flex flex-col items-center gap-2">
                  <Tooltip><TooltipTrigger asChild>
                    <Button onClick={() => saveCourse()} disabled={isSaving} size="lg" className="btn-gradient rounded-2xl gap-2 sm:gap-3 px-6 sm:px-8 py-5 sm:py-6 text-base sm:text-lg font-semibold shadow-2xl hover:scale-105 transition-transform">
                      {isSaving ? <SigmaSpinner /> : <Save className="w-5 h-5" />}
                      {isSaving ? "Сохранение..." : "Сохранить курс"}
                      {hasUnsavedChanges && !isSaving && <span className="ml-1 w-2 h-2 rounded-full bg-white/80 animate-pulse" />}
                    </Button>
                  </TooltipTrigger><TooltipContent>Сохранить все изменения курса</TooltipContent></Tooltip>
                  {autoSaveStatus === 'saved' && <span className="text-xs text-sigma-green flex items-center gap-1 animate-in fade-in"><Check className="w-3 h-3" /> Сохранено</span>}
                  {autoSaveStatus === 'saving' && <span className="text-xs text-muted-foreground flex items-center gap-1"><SigmaSpinner size="xs" /> Автосохранение...</span>}
                  {autoSaveStatus === 'newer-edits' && <span className="text-xs text-muted-foreground">Есть новые изменения. Сохраните курс.</span>}
                  {autoSaveStatus === 'error' && <span className="text-xs text-destructive flex items-center gap-1"><AlertCircle className="w-3 h-3" /> Не удалось сохранить весь курс</span>}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>


      <AlertDialog open={showExitDialog} onOpenChange={setShowExitDialog}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Есть несохраненные изменения</AlertDialogTitle><AlertDialogDescription>Вы хотите сохранить изменения перед выходом?</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowExitDialog(false)}>Отмена</AlertDialogCancel>
            <Button variant="destructive" onClick={handleExitWithoutSave}>Не сохранять</Button>
            <AlertDialogAction onClick={handleSaveAndExit}>Сохранить и выйти</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {generation && organizationId && <CourseGenerationDialog
        scope={generation} organizationId={organizationId} courseTitle={courseTitle} courseDescription={courseDescription}
        lessons={orderCourseLessons(lessons.map((lesson, order_index) => ({ lesson, order_index, module_id: lesson.module_id })), modules).map(r => r.lesson)}
        isCurrent={isCurrentContext} load={loadLessonContent} busy={isSaving || isImporting || isGenerating}
        onApply={changes => {
          if (!isCurrentContext()) return;
          if (generation.kind === "new") {
            const [next] = changes;
            addLesson(next.type, next.module_id, next);
            setActiveLessonId(next.id);
          } else {
            const byId = new Map(changes.map(l => [l.id, l]));
            updateLessons(prev => prev.map(l => byId.get(l.id) ?? l));
          }
        }}
        onClose={() => setGeneration(null)}
      />}
      <AIGenerateDialog open={showAIGenerateDialog} onOpenChange={setShowAIGenerateDialog} onGenerate={async (type, prompt) => {
          if (type !== "test" || !isDraft) return handleAIGenerate(type, prompt);
          setGeneration({ kind: "new", instructions: prompt, lesson: {
            id: crypto.randomUUID(), title: "Итоговый тест", type: "test", content: "", expanded: true, questions: [],
          } });
        }} courseTitle={courseTitle} courseDescription={courseDescription} courseId={resolvedCourseId} />

      {outline && (
        <AlertDialog open onOpenChange={open => { if (!open) cancelOutline(); }}>
          <AlertDialogContent className="max-h-[85vh] flex flex-col">
            <AlertDialogHeader>
              <AlertDialogTitle>План курса · {outline.topics.length} тем</AlertDialogTitle>
              <AlertDialogDescription>
                Это только названия. Тексты, задания и вопросы нужно добавить отдельно. Пока в курсе ничего не изменилось.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <ol className="overflow-auto list-decimal pl-6 text-sm space-y-2">
              {outline.topics.map((topic, i) => <li key={i}>{topic.title}</li>)}
            </ol>
            <AlertDialogFooter>
              <AlertDialogCancel>Отмена</AlertDialogCancel>
              <AlertDialogAction onClick={acceptOutline} disabled={!canPlan || isGenerating}>Добавить план в черновик</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {checking && resolvedCourseId && organizationId && !hasUnsavedChanges && (
        <SavedCourseCheckDialog
          key={organizationId + resolvedCourseId}
          courseId={resolvedCourseId} organizationId={organizationId} lessons={lessons}
          onClose={() => setChecking(false)}
          onOpenLesson={id => { setChecking(false); scrollToLesson(id); }}
          onAI={() => { setChecking(false); setShowReviewConfirm(true); }}
        />
      )}

      <CourseReviewDialog
        open={showReviewDialog}
        onOpenChange={setShowReviewDialog}
        isReviewing={isReviewing}
        reviewResult={reviewResult}
        activeFindings={activeFindings}
        dismissedCount={dismissedIds.size}
        appliedCount={appliedIds.size}
        applyingId={applyingId}
        onDismiss={dismissFinding}
        onDismissAll={dismissAll}
      />

      <AlertDialog open={showReviewConfirm} onOpenChange={setShowReviewConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Запустить AI-проверку курса (Beta)?</AlertDialogTitle>
            <AlertDialogDescription>
              ИИ предложит замечания по текстам и тестам черновика.
              <br /><br />
              <strong>Важно:</strong> ИИ может ошибаться в датах, номерах и статусе нормативных актов. Сверяйте правовые замечания с официальными источниками перед применением.
              <br /><br />
              <strong>Курс не изменится.</strong> Если замечание верно, откройте соответствующее занятие в конструкторе и внесите правку вручную.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={runReviewAfterConfirm}>Запустить проверку</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CourseSnapshotsDialog
        open={showSnapshotsDialog}
        onOpenChange={setShowSnapshotsDialog}
        snapshots={snapshots}
        isLoading={snapshotsLoading}
        isCreating={snapshotCreating}
        isRestoring={snapshotRestoring}
        onCreate={() => createSnapshot("manual", "Ручное сохранение")}
        onRestore={restoreSnapshot}
        onDelete={deleteSnapshot}
      />

    </div>
    </TooltipProvider>
  );
}
