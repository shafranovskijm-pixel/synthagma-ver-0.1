import { CourseStudyGuide } from "@/components/course-learning/CourseStudyGuide";
import { StudentEditionMaterial } from "@/components/student/StudentCourseUpdates";
import { LessonQuestion } from "@/components/course-learning/LessonQuestion";
import { ManagedRtnCourseTest } from "@/components/course-learning/ManagedRtnCourseTest";
import { AtlasNavigation, AtlasWelcome, AtlasDiagram } from "@/components/course-learning/atlas/Atlas";
import { atlasScope } from "@/components/course-learning/atlas/atlasCourse";
import { CoursePlaybackSessionProvider, useCoursePlaybackSession } from "@/components/video/CoursePlaybackSession";
import { TestAttemptStatus } from '@/components/course-learning/TestAttemptStatus';
import { Capacitor } from '@capacitor/core';
import { NativeWebMaterial } from '@/mobile/NativeWebMaterial';
import { VideoIdentification } from '@/components/student/VideoIdentification';
import { useRef, useEffect, useMemo, lazy, Suspense } from "react";
import { classifiedCourseTitle } from "@/lib/courseClassification";
import { availableWorkbooks, WORKBOOK_TYPE } from "@/lib/practiceWorkbook";
import { useParams, useSearchParams } from "react-router-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSwipeGesture } from "@/hooks/useSwipeGesture";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { 
  CheckCircle2, FileText, Video, ClipboardList, 
  ChevronLeft, ChevronRight, Trophy, Sparkles, Clock, 
  Volume2, Square, MessageCircle, Send, List, 
  Lock, Settings2, Headphones, ChevronDown,
  MessageSquare, BookCheck
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { BlockRenderer } from "@/components/course-builder/block-editor";
import { cn } from "@/lib/utils";
import { TTSSettingsDialog, SALUTE_VOICES, saveTTSSettings } from "@/components/student/TTSSettingsDialog";
import { SigmaLogo } from "@/components/ui/SigmaLogo";
import { VideoPlayerInline } from "@/components/course-learning/VideoPlayerInline";
import { SliderLessonViewer } from "@/components/course-learning/SliderLessonViewer";
import { useCourseLearning, getOptionText } from "@/hooks/useCourseLearning";
import { OfflineBanner } from "@/components/student/OfflineBanner";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useState as useReactState } from "react";
import { isLegacyCourseMediaAllowed, isEmbeddedCourseMedia, type CourseFilePreviewReference } from "@/lib/courseFileConsumer";
import { CourseTextWithoutResources, CourseFileHeldNotice } from "@/components/course-learning/CourseTextWithoutResources";
import { FilePreviewDialog } from "@/components/course-learning/FilePreviewDialog";
import { proxiedAssetUrl } from "@/utils/proxyFetch";
import { HomeworkSubmission } from "@/components/course-learning/HomeworkSubmission";
import { canRenderPlatformHomeworkHtml, HomeworkTaskDescription } from "@/components/course-learning/HomeworkTaskDescription";
import { resolveHomeworkContext } from "@/lib/homeworkReport";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { CourseSidebarContent } from "@/components/course-learning/CourseSidebar";
import { LessonAttachments } from "@/components/course-learning/LessonAttachments";
import { AiChatPanel } from "@/components/course-learning/AiChatPanel";
import { LessonAIAvatar } from "@/components/course-learning/LessonAIAvatar";
import { sanitizeCourseHtml } from "@/lib/security/courseHtml";
import { CourseLibraryReader } from "@/components/course-library/CourseLibraryReader";
import { resolveCourseElectronicLibraryView } from "@/lib/courseLibrary";
import { getTestAnswerKeyNotice, getTestAnswerKeyState } from "@/utils/testAnswerKey";
import { usePostpaidLessonActivity } from "@/hooks/usePostpaidLessonActivity";
import { usePlatformHomeworkTaskProof } from "@/hooks/usePlatformHomeworkTaskProof";
import { TestAttemptHistory } from "@/components/course-learning/TestAttemptHistory";

const PracticeWorkbook = lazy(() => import("@/components/course-learning/PracticeWorkbook"));
const CourseLearning = () => {
  const { courseId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const practiceOnly = searchParams.get("view") === "practice";
  
  const {
    managedRtnBridge, practiceLearner, user, navigate, isMobile, contentRef,
    course, lessons, currentLessonIndex, lessonProgress, loading, retryOpen,
    sidebarOpen, setSidebarOpen, isTransitioning,
    testQuestions, testSubmitted, testScore, testPassingScore, testExplanations, allBankQuestions, testMaxAttempts, testAttemptsUsed,
    testQuestionsLoading, testQuestionsError, testLegacy, testHistoryOnly, testSubmitting, testAttemptId, testShowAnswers, testManualCredit, testLimitReached,
    testMaxAttemptsPerDay, testAttemptsUsedToday, startTest, refreshTestState,
    testPhotoRequired, testPhotoChallenge, closeTestPhoto, completeTestPhoto,
    answers, setAnswers,
    isSpeaking, speakText, ttsSettingsOpen, setTtsSettingsOpen, ttsSettings, setTtsSettings,
    isChatOpen, setIsChatOpen, chatMessages, chatInput, setChatInput, isChatLoading, chatScrollRef, sendChatMessage,
    videoWatchProgress, setVideoWatchProgress, savedPosition, isVideoProgressLoading, saveVideoPosition,
    currentLesson, completedCount, progressPercent,
    feedbackAnswer, setFeedbackAnswer, feedbackSent, feedbackSending, submitFeedback,
    isLessonAccessible, isLessonCompleted,
    goToNextLesson, goToPrevLesson, goToLesson, markLessonComplete, resetCourseProgress,
    submitTest, retryTest, retryCourseCompletion,
    getLessonIcon, lessonButtonRefs, lessonAttachments,
    isOfflineMode, offlineCachedAt, isAdminView, learningRun, onLearningProgressReset, courseDocuments = [], materialsError = false, retryMaterials, courseFileDeliveryMode, fileEffectiveUserId, fileViewGeneration, fileOrganizationId } = useCourseLearning(practiceOnly);
  const [retryingFiles, setRetryingFiles] = useReactState(false);

  // Async child callbacks retain the view that created them. A reset, access
  // transition or lesson switch must not relabel that work as the next run.
  const learningChildKey = JSON.stringify([user?.id, courseId, currentLesson?.id,
    learningRun?.enrollmentId, learningRun?.epoch, isOfflineMode, isAdminView]);
  const learningChildMounted = useRef(true);
  useEffect(() => { learningChildMounted.current = true; return () => { learningChildMounted.current = false; }; }, []);
  const learningChildRef = useRef({ key: learningChildKey });
  if (learningChildRef.current.key !== learningChildKey) learningChildRef.current = { key: learningChildKey };
  const learningChild = learningChildRef.current;
  const childIsCurrent = () => learningChildMounted.current && learningChildRef.current === learningChild;
  const historyKey = JSON.stringify([user?.id, courseId, learningRun?.enrollmentId, learningRun?.epoch, isOfflineMode, isAdminView]);
  const historyScopeRef = useRef({ key: historyKey });
  if (historyScopeRef.current.key !== historyKey) historyScopeRef.current = { key: historyKey };
  const historyScope = historyScopeRef.current;
  const historyIsCurrent = () => learningChildMounted.current && historyScopeRef.current === historyScope;
  const completeCurrentChild = (autoAdvance = true) => {
    if (!childIsCurrent() || isOfflineMode || (!learningRun && !isAdminView)) return;
    void markLessonComplete(autoAdvance);
  };
  const homeworkContext = resolveHomeworkContext(courseId, course, currentLesson, user?.id, isAdminView);

  const currentFileOrganizationId = fileOrganizationId ?? course?.organization_id ?? null;
  const fileViewKey = JSON.stringify([user?.id, fileEffectiveUserId, course?.id, currentFileOrganizationId, isAdminView, fileViewGeneration, isOfflineMode]);
  const fileViewRef = useRef({ key: fileViewKey });
  if (fileViewRef.current.key !== fileViewKey) fileViewRef.current = { key: fileViewKey };
  const fileView = fileViewRef.current;
  // Keep pause position above the mandatory media-access gate, bound to this view/run.
  const playbackSession = useCoursePlaybackSession(JSON.stringify([learningChildKey, fileViewKey]), user?.id);
  const [selectedFile, setSelectedFile] = useReactState<{ view: typeof fileView; reference: CourseFilePreviewReference; allowDownload: boolean } | null>(null);
  const previewFile = selectedFile?.view === fileView && selectedFile.reference.courseId === course?.id
    && selectedFile.reference.organizationId === currentFileOrganizationId ? selectedFile : null;
  const openMaterial = (reference: CourseFilePreviewReference, allowDownload: boolean) => {
    if (fileViewRef.current !== fileView || reference.courseId !== course?.id || reference.organizationId !== currentFileOrganizationId || isOfflineMode) return;
    setSelectedFile({ view: fileView, reference, allowDownload });
  };
  const legacyEmbeddedMediaAllowed = !isOfflineMode && isLegacyCourseMediaAllowed(courseFileDeliveryMode);
  const testMediaHeld = !legacyEmbeddedMediaAllowed && testQuestions.some(question => !!question.image_url);
  const lessonMediaHeld = !legacyEmbeddedMediaAllowed && isEmbeddedCourseMedia(currentLesson?.type, currentLesson?.content);
  const [hasNativeVideoTracking, setHasNativeVideoTracking] = useReactState(false);
  const handleSwipeLeft = () => { if (currentLessonIndex < lessons.length - 1) goToNextLesson(); };
  const handleSwipeRight = () => { if (currentLessonIndex > 0) goToPrevLesson(); };
  const isTestActive = currentLesson?.type === 'test' && !!testAttemptId && !testSubmitted;
  const [reviewOpen, setReviewOpen] = useReactState(false);
  const [chatBtnVisible, setChatBtnVisible] = useReactState(true);
  const libraryView = resolveCourseElectronicLibraryView(
    course?.landing_content,
    searchParams.get("view"),
  );
  const libraryOpen = libraryView.open;
  // CourseMaterialFile retains the course organisation observed when the list loaded.
  // A refresh can replace the programme before replacing that list.
  const workbooks = courseId && course?.id === courseId && course.title &&
    currentFileOrganizationId && course.organization_id === currentFileOrganizationId
    ? availableWorkbooks(courseId, courseDocuments.filter(doc =>
        doc.organization_id === currentFileOrganizationId && doc.file_url === null
      ), course.title, course.source_course_id) : [];
  const workbook = workbooks[0];
  const workbookKey = JSON.stringify([historyKey, fileViewKey, course?.source_course_id, course?.title,
    workbooks.map(r => [r.document, r.readingDocument, r.sha256, r.archived,
      r.previous?.map(old => [old.document, old.readingDocument, old.sha256])])]);
  // Returning to the same programme must not reopen a previous selection.
  const workbookScope = useMemo(() => ({ key: workbookKey }), [workbookKey]);
  const [workbookView, setWorkbookView] = useReactState<typeof workbookScope | null>(null);
  const practiceScope = !isAdminView && !isOfflineMode && learningRun && user?.id === learningRun.userId &&
    course?.id === learningRun.courseId && course.organization_id ? {
      userId: learningRun.userId, enrollmentId: learningRun.enrollmentId, courseId: learningRun.courseId,
      organizationId: course.organization_id, epoch: String(learningRun.epoch)
    } : undefined;
  const canPractice = workbook && user?.id && !isOfflineMode && !isTestActive && !testSubmitting &&
    !managedRtnBridge?.blockOrdinaryTest && (isAdminView || (learningRun?.enrollmentId &&
      learningRun.userId === user.id && learningRun.courseId === courseId));
  const workbookOpen = canPractice && workbookView === workbookScope;
  const files = courseDocuments.filter(doc => doc.documentType !== WORKBOOK_TYPE && !workbooks.some(r => r.document === doc.id));
  const { scope: homeworkTaskScope, proof: homeworkTaskProof } = usePlatformHomeworkTaskProof({
    scope: { routeCourseId: courseId, course, lesson: currentLesson, actorId: user?.id },
    content: currentLesson?.content, lessonType: currentLesson?.type,
    enabled: !practiceOnly && !loading && !isOfflineMode && !libraryOpen && isLessonAccessible(currentLessonIndex),
    contextKey: JSON.stringify(['learn', isAdminView, isOfflineMode, libraryOpen]),
  });
  usePostpaidLessonActivity(currentLesson?.id, user?.id,
    !practiceOnly && !loading && !!course && !!currentLesson && !isAdminView && !isOfflineMode && !libraryOpen
    && isLessonAccessible(currentLessonIndex));

  useEffect(() => {
    if (loading || !course || !libraryView.shouldClearRequestedView) return;
    const next = new URLSearchParams(searchParams);
    next.delete("view");
    setSearchParams(next, { replace: true });
  }, [course, libraryView.shouldClearRequestedView, loading, searchParams, setSearchParams]);

  const openLibrary = () => {
    if (!libraryView.enabled) return;
    const next = new URLSearchParams(searchParams);
    next.set("view", "library");
    setSearchParams(next, { replace: false });
    setIsChatOpen(false);
  };

  const selectLesson = (index: number) => {
    const next = new URLSearchParams(searchParams);
    next.delete("view");
    setSearchParams(next, { replace: false });
    goToLesson(index);
  };

  // Auto-hide floating AI chat button while scrolling the lesson content on mobile,
  // so it doesn't overlap the "Отправить"/pagination controls in tests.
  useEffect(() => {
    if (!isMobile) { setChatBtnVisible(true); return; }
    const el = contentRef?.current as HTMLElement | null;
    if (!el) return;
    let lastY = el.scrollTop;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      const y = el.scrollTop;
      if (y > lastY + 6) setChatBtnVisible(false);
      else if (y < lastY - 6) setChatBtnVisible(true);
      lastY = y;
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => setChatBtnVisible(true), 1200);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, [isMobile, contentRef, currentLesson?.id]);

  // Reset native-tracking flag whenever the lesson changes; VideoPlayerInline re-reports
  useEffect(() => { setHasNativeVideoTracking(false); }, [currentLesson?.id, learningRun?.enrollmentId, learningRun?.epoch]);

  useEffect(() => {
    if (!practiceOnly && !isOfflineMode && learningRun?.resetAt === null && legacyEmbeddedMediaAllowed && currentLesson?.type === 'slider' && !isLessonCompleted(currentLesson.id)) {
      completeCurrentChild(false);
    }
  }, [practiceOnly, currentLesson?.id, legacyEmbeddedMediaAllowed, isOfflineMode, learningRun?.enrollmentId, learningRun?.epoch, learningChild]);
  
  const swipeRef = useSwipeGesture<HTMLDivElement>({
    onSwipeLeft: isMobile && !isTestActive && !libraryOpen ? handleSwipeLeft : undefined,
    onSwipeRight: isMobile && !isTestActive && !libraryOpen ? handleSwipeRight : undefined,
    threshold: 100, minSwipeDistance: 70 });

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center"><SigmaSpinner size="xl" className="mx-auto mb-4" /><p className="text-muted-foreground">Загрузка курса...</p></div>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Clock className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
          <h1 className="text-2xl font-bold mb-4">{retryOpen ? 'Не удалось загрузить курс' : 'Курс недоступен'}</h1>
          {retryOpen && <p className="text-muted-foreground mb-4" role="status">Проверьте соединение и повторите загрузку.</p>}
          <div className="flex flex-wrap justify-center gap-2">
            {retryOpen && <Button onClick={retryOpen}>Повторить загрузку</Button>}
            <Button variant={retryOpen ? 'outline' : 'default'} onClick={() => navigate('/student')}>Вернуться в кабинет</Button>
          </div>
        </div>
      </div>
    );
  }

  // A catalogue link is only a view request. Resolve the same local documents
  // as the in-course button after the normal, fresh course access check.
  if (practiceOnly) {
    const back = () => navigate("/student?tab=catalog", { replace:true });
    if (practiceLearner && canPractice && practiceScope && !isAdminView && fileEffectiveUserId===user?.id) {
      return <Suspense fallback={<div role="status">Открываем тренажёр…</div>}>
        <PracticeWorkbook key={workbookScope.key} releases={workbooks} sync={practiceScope} scope={historyKey} close={back} />
      </Suspense>;
    }
    return <main className="grid min-h-screen place-items-center bg-background px-4">
      <div className="max-w-md space-y-4 text-center">
        <h1 className="text-xl font-semibold">Обучающий тренажёр</h1>
        <p role="status">{isOfflineMode ? "Подключитесь к интернету и снова откройте тренажёр."
          : materialsError ? "Не удалось загрузить список материалов курса."
          : "Тренажёр для этого курса сейчас недоступен."}</p>
        {materialsError && !isOfflineMode && <Button type="button" variant="outline"
          disabled={retryingFiles} onClick={async () => {
            setRetryingFiles(true);
            try { await retryMaterials(); } finally { setRetryingFiles(false); }
          }}>Повторить загрузку</Button>}
        <div><Button type="button" onClick={back}>К моим курсам</Button></div>
      </div>
    </main>;
  }

  const atlasKey = practiceLearner && !isAdminView && !isOfflineMode && !libraryOpen &&
    !isTestActive && !testSubmitting && !testPhotoChallenge && !managedRtnBridge?.blockOrdinaryTest &&
    currentLesson && isLessonAccessible(currentLessonIndex)
    ? atlasScope(course, courseId, user?.id, learningRun, fileEffectiveUserId, currentFileOrganizationId)
    : null;
  const pauseForAtlas = () => {
    contentRef?.current?.querySelectorAll("video, audio").forEach(media => (media as HTMLMediaElement).pause());
    if (isSpeaking) speakText();
    setIsChatOpen(false);
  };

  const sidebarProps = {
    courseTitle: classifiedCourseTitle(course.title, course.id, course.source_course_id),
    lessons, currentLessonIndex, completedCount, progressPercent,
    getLessonIcon, isLessonCompleted, isLessonAccessible, goToLesson: selectLesson,
    resetCourseProgress, onNavigateBack: () => navigate('/student'),
    isLibraryOpen: libraryOpen,
    onOpenLibrary: libraryView.enabled ? openLibrary : undefined,
  };

  const testPassed = !!testManualCredit || (!testLegacy && testScore ? Math.round((testScore.score / testScore.max) * 100) >= testPassingScore : false);

  return (
    <div className={cn("flex h-screen overflow-hidden bg-background", atlasKey && "la-reader")}>
      {!isMobile && <aside className="w-80 bg-card border-r border-border flex flex-col h-screen sticky top-0 shrink-0"><CourseSidebarContent {...sidebarProps} /></aside>}
      {isMobile && <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}><SheetContent side="left" className="w-[85%] max-w-sm p-0 flex flex-col"><CourseSidebarContent {...sidebarProps} onNavigate={() => setSidebarOpen(false)} /></SheetContent></Sheet>}
      
      <main className="flex-1 flex flex-col h-screen overflow-hidden">
        {/* Header */}
        <header className={cn("border-b border-border bg-card flex items-center justify-between shrink-0 sticky top-0 z-10", isMobile ? "px-3 py-3" : "px-6 py-4")}>
          <div className="flex items-center gap-2 md:gap-4 flex-1 min-w-0">
            {isMobile && <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(true)} className="shrink-0"><List className="w-5 h-5" /></Button>}
            {!isMobile && <><SigmaLogo size="sm" /><span className="text-muted-foreground">|</span></>}
            <span className={cn("font-medium truncate", isMobile ? "text-sm max-w-[140px]" : "max-w-md")}>{libraryOpen ? "Электронная библиотека" : currentLesson?.title}</span>
          </div>
          <div className="flex items-center gap-1 md:gap-2 shrink-0">
            {!libraryOpen && (currentLesson?.type === 'text' || currentLesson?.type === 'test') && (
              <>
                <Button variant={isSpeaking ? "default" : "outline"} size="sm" onClick={speakText} className={cn("rounded-lg", isSpeaking && "bg-primary text-primary-foreground", isMobile && "h-8 w-8 p-0")} title={isSpeaking ? "Стоп" : "Озвучить"}>
                  {isSpeaking ? <Square className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  {!isMobile && <span className="ml-1">{isSpeaking ? 'Стоп' : 'Озвучить'}</span>}
                </Button>
                {ttsSettings.provider === 'salutespeech' ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className={cn("rounded-lg gap-1", isMobile && "h-8 px-2")} title="Выбор голоса">
                        <Settings2 className="w-4 h-4" />
                        {!isMobile && <><span className="text-xs max-w-[80px] truncate">{SALUTE_VOICES.find(v => v.id === ttsSettings.saluteVoice)?.name.split(' ')[0] || 'Голос'}</span><ChevronDown className="w-3 h-3" /></>}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuLabel className="text-xs text-muted-foreground">SaluteSpeech — голос</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {SALUTE_VOICES.map(voice => (
                        <DropdownMenuItem key={voice.id} onClick={() => { const updated = { ...ttsSettings, saluteVoice: voice.id }; setTtsSettings(updated); saveTTSSettings(updated); }} className={cn(ttsSettings.saluteVoice === voice.id && "bg-primary/10 font-medium")}>
                          <Volume2 className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                          {voice.name}
                          {ttsSettings.saluteVoice === voice.id && <CheckCircle2 className="w-3.5 h-3.5 ml-auto text-primary" />}
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setTtsSettingsOpen(true)}>
                        <Settings2 className="w-3.5 h-3.5 mr-2" />Все настройки
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => setTtsSettingsOpen(true)} className={cn("rounded-lg", isMobile && "h-8 w-8 p-0")} title="Настройки"><Settings2 className="w-4 h-4" /></Button>
                )}
              </>
            )}
            {!libraryOpen && (
              <>
                <Button variant="outline" size="sm" aria-label="Предыдущий урок" disabled={!isLessonAccessible(currentLessonIndex - 1)} onClick={goToPrevLesson} className={cn("rounded-lg", isMobile && "h-8 w-8 p-0")}><ChevronLeft className="w-4 h-4" /></Button>
                <div className={cn("bg-secondary rounded-lg text-sm", isMobile ? "px-2 py-1" : "px-3 py-1")}><span className="font-medium">{currentLessonIndex + 1}</span><span className="text-muted-foreground">/{lessons.length}</span></div>
                <Button variant="outline" size="sm" aria-label="Следующий урок" disabled={!isLessonAccessible(currentLessonIndex + 1)} onClick={goToNextLesson} className={cn("rounded-lg", isMobile && "h-8 w-8 p-0")}><ChevronRight className="w-4 h-4" /></Button>
              </>
            )}
          </div>
        </header>

        {atlasKey && !workbookOpen && <AtlasNavigation key={atlasKey} scope={atlasKey}
          course={course} lessons={lessons} active={currentLessonIndex}
          canOpen={isLessonAccessible} completed={isLessonCompleted} onOpen={selectLesson}
          onPause={pauseForAtlas} protect={!!(course.landing_content as {copy_protection?:boolean})?.copy_protection}
          onWorkbook={canPractice ? () => setWorkbookView(workbookScope) : undefined}/>}
        {!atlasKey && canPractice && workbook && <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-primary/5 px-3 py-2 sm:px-6">
          <span className="text-sm font-semibold text-primary">{workbooks.length > 1 ? "Выбор области" : workbook.code}<span className="hidden pl-2 sm:inline">· {workbooks.length > 1 ? workbooks.map(r => r.code).join(" / ") : workbook.name}</span></span>
          <Button type="button" size="sm" className="h-auto whitespace-normal" onClick={() => {
            contentRef?.current?.querySelectorAll("video, audio").forEach(media => (media as HTMLMediaElement).pause());
            setWorkbookView(workbookScope);
          }}>
            <BookCheck aria-hidden="true"/>Обучающий тренажёр
          </Button>
        </div>}
        {workbookOpen && workbook && <Suspense fallback={<div role="status">Открываем тренажёр…</div>}>
          <PracticeWorkbook key={workbookScope.key} releases={workbooks} sync={practiceScope} scope={isAdminView ? undefined : historyKey} close={() => setWorkbookView(null)} />
        </Suspense>}
        {isOfflineMode && <OfflineBanner cachedAt={offlineCachedAt} />}
        <ScrollArea className="flex-1" ref={contentRef}>
          <div 
            ref={swipeRef} 
            className={cn(
              "max-w-4xl mx-auto transition-all duration-300 min-h-full",
              atlasKey && "la-paper",
              isMobile ? "p-4" : "p-8", 
              isTransitioning ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0",
              (course as any)?.landing_content?.copy_protection && "select-none"
            )}
            onContextMenu={(course as any)?.landing_content?.copy_protection ? (e: React.MouseEvent) => e.preventDefault() : undefined}
            onCopy={(course as any)?.landing_content?.copy_protection ? (e: React.ClipboardEvent) => e.preventDefault() : undefined}
          >
            {libraryOpen && courseId ? (
              <CourseLibraryReader courseId={courseId} organizationId={currentFileOrganizationId} effectiveUserId={fileEffectiveUserId ?? null} />
            ) : !isLessonAccessible(currentLessonIndex) ? (
              <p role="status" className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">Урок пока недоступен. Пройдите предыдущие уроки или дождитесь открытия доступа учебной организацией.</p>
            ) : (
              <>
            {currentLesson?.id && course?.id && user?.id && !isAdminView && !isOfflineMode &&
              !practiceOnly && !isTestActive && !testSubmitted && !testSubmitting && !testPhotoChallenge &&
              !managedRtnBridge?.blockOrdinaryTest && learningRun?.enrollmentId &&
              learningRun.userId === user.id && learningRun.courseId === course.id && (
                <StudentEditionMaterial actor={user.id} course={course.id} enrollment={learningRun.enrollmentId} lesson={currentLesson.id} />
              )}
            {atlasKey && currentLessonIndex === 0 && (
              <AtlasWelcome key={atlasKey} course={course} lessons={lessons} allowCover={legacyEmbeddedMediaAllowed}/>
            )}
            {/* Text and practice lessons share the authored block renderer and resource fence. */}
            {(currentLesson?.type === 'text' || currentLesson?.type === 'lesson' || currentLesson?.type === 'practice') && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <div className="flex items-center gap-3 pb-3 md:pb-4 border-b border-border">
                  <div className={cn("rounded-xl bg-primary/10 flex items-center justify-center shrink-0", isMobile ? "w-8 h-8" : "w-10 h-10")}><FileText className={cn(isMobile ? "w-4 h-4" : "w-5 h-5", "text-primary")} /></div>
                  <div className="min-w-0"><h1 className={cn("font-bold line-clamp-2", isMobile ? "text-lg" : "text-2xl")}>{currentLesson.title}</h1><p className="text-xs md:text-sm text-muted-foreground">Урок {currentLessonIndex + 1}</p></div>
                </div>
                {!legacyEmbeddedMediaAllowed ? <CourseTextWithoutResources content={currentLesson.content} /> : (() => { const blocks = currentLesson.content ? (() => { try { const p = JSON.parse(currentLesson.content); return Array.isArray(p) && p.every((x: any) => x.type && x.id) ? p : []; } catch { return []; } })() : []; return blocks.length > 0 ? <CoursePlaybackSessionProvider value={playbackSession}><BlockRenderer blocks={blocks} /></CoursePlaybackSessionProvider> : <div className="prose prose-lg max-w-none dark:prose-invert"><div className="whitespace-pre-wrap" dangerouslySetInnerHTML={{ __html: sanitizeCourseHtml(currentLesson.content?.replace(/\n/g, '<br/>')) }} /></div>; })()}
              </div>
            )}

            {/* Video lesson */}
            {currentLesson?.type === 'video' && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <div className="flex items-center gap-3 pb-3 md:pb-4 border-b border-border">
                  <div className={cn("rounded-xl bg-red-500/10 flex items-center justify-center shrink-0", isMobile ? "w-8 h-8" : "w-10 h-10")}><Video className={cn(isMobile ? "w-4 h-4" : "w-5 h-5", "text-red-500")} /></div>
                  <div className="min-w-0"><h1 className={cn("font-bold line-clamp-2", isMobile ? "text-lg" : "text-2xl")}>{currentLesson.title}</h1><p className="text-xs md:text-sm text-muted-foreground">Видеоурок {currentLessonIndex + 1}</p></div>
                </div>
                <div className="aspect-video bg-muted rounded-2xl flex items-center justify-center overflow-hidden shadow-lg relative">
                  {workbookOpen ? null : !legacyEmbeddedMediaAllowed ? <CourseFileHeldNotice /> : isVideoProgressLoading ? <div className="flex items-center justify-center"><SigmaSpinner size="lg" /></div> : currentLesson.content ? (
                    <VideoPlayerInline key={`${currentLesson.id}-${learningRun?.enrollmentId}-${learningRun?.epoch}-${course?.allow_video_seek !== false ? "seek" : "no-seek"}`} content={currentLesson.content} allowSeek={course?.allow_video_seek !== false} userId={user?.id} lessonId={currentLesson.id} courseId={course?.id} savedPosition={savedPosition} onSavePosition={(position, duration) => { if (childIsCurrent() && learningRun && !isOfflineMode) saveVideoPosition(position, duration); }} onProgressChange={progress => { if (childIsCurrent()) setVideoWatchProgress(progress); }} onFinishLesson={() => completeCurrentChild()} onVideoComplete={async () => { if (childIsCurrent() && !isLessonCompleted(currentLesson.id)) completeCurrentChild(); }} onPlayerTypeDetected={(t) => { if (childIsCurrent()) setHasNativeVideoTracking(t === 'native'); }} />
                  ) : <div className="text-center text-muted-foreground"><Video className="w-16 h-16 mx-auto mb-4" /><p>Видео не загружено</p></div>}
                  {(course as any)?.landing_content?.video_watermark && user?.email && (
                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-10">
                      <span className="text-white/20 text-lg md:text-2xl font-bold rotate-[-30deg] select-none whitespace-nowrap">{user.email}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Slider lesson */}
            {currentLesson?.type === 'slider' && (
              <>{legacyEmbeddedMediaAllowed ? <CourseStudyGuide key={currentLesson.id} mode="lesson" content={currentLesson.content} links={!isOfflineMode}><SliderLessonViewer content={currentLesson.content ?? null} title={currentLesson.title} lessonIndex={currentLessonIndex} isMobile={!!isMobile} /></CourseStudyGuide> : <CourseFileHeldNotice />}</>
            )}

            {/* Audio lesson */}
            {currentLesson?.type === 'audio' && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <div className="flex items-center gap-3 pb-3 md:pb-4 border-b border-border">
                  <div className={cn("rounded-xl bg-green-500/10 flex items-center justify-center shrink-0", isMobile ? "w-8 h-8" : "w-10 h-10")}><Headphones className={cn(isMobile ? "w-4 h-4" : "w-5 h-5", "text-green-500")} /></div>
                  <div className="min-w-0"><h1 className={cn("font-bold line-clamp-2", isMobile ? "text-lg" : "text-2xl")}>{currentLesson.title}</h1><p className="text-xs md:text-sm text-muted-foreground">Аудиолекция {currentLessonIndex + 1}</p></div>
                </div>
                <div className={cn("bg-card rounded-2xl border border-border", isMobile ? "p-4" : "p-6")}>
                  {!legacyEmbeddedMediaAllowed ? <CourseFileHeldNotice /> : currentLesson.content && currentLesson.content.startsWith('http') ? (
                    <audio controls preload="auto" className="w-full"><source src={proxiedAssetUrl(currentLesson.content)} type="audio/mpeg" />Ваш браузер не поддерживает аудио.</audio>
                  ) : <div className="text-center text-muted-foreground py-8"><Headphones className={cn(isMobile ? "w-12 h-12" : "w-16 h-16", "mx-auto mb-4 opacity-50")} /><p>Аудио не загружено</p></div>}
                </div>
              </div>
            )}

            {/* Feedback lesson */}
            {currentLesson?.type === 'feedback' && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <div className="flex items-center gap-3 pb-3 md:pb-4 border-b border-border">
                  <div className={cn("rounded-xl bg-blue-500/10 flex items-center justify-center shrink-0", isMobile ? "w-8 h-8" : "w-10 h-10")}><MessageSquare className={cn(isMobile ? "w-4 h-4" : "w-5 h-5", "text-blue-500")} /></div>
                  <div className="min-w-0"><h1 className={cn("font-bold line-clamp-2", isMobile ? "text-lg" : "text-2xl")}>{currentLesson.title}</h1><p className="text-xs md:text-sm text-muted-foreground">Обратная связь • Урок {currentLessonIndex + 1}</p></div>
                </div>
                <div className={cn("bg-card rounded-2xl border border-border", isMobile ? "p-4" : "p-6")}>
                  {currentLesson.content && <div className="mb-6"><p className="text-lg font-medium">{currentLesson.content}</p></div>}
                  {feedbackSent ? (
                    <div className="text-center py-8">
                      <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-4" />
                      <h3 className="text-lg font-semibold mb-2">Ваш ответ отправлен</h3>
                      <p className="text-muted-foreground text-sm">Спасибо за обратную связь! Организация получит ваше сообщение в чате.</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <textarea value={feedbackAnswer} onChange={(e) => setFeedbackAnswer(e.target.value)} placeholder="Напишите ваш ответ..."
                        className="flex min-h-[120px] w-full rounded-xl border border-input bg-background px-4 py-3 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" rows={5} />
                      <Button onClick={submitFeedback} disabled={!feedbackAnswer.trim() || feedbackSending} className="btn-gradient rounded-xl gap-2">
                        {feedbackSending ? <SigmaSpinner size="sm" /> : <Send className="w-4 h-4" />}
                        {feedbackSending ? 'Отправка...' : 'Отправить ответ'}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Homework lesson */}
            {atlasKey && currentLesson?.type === "homework" && <AtlasDiagram key={currentLesson.id} source={currentLesson.content}/>}
            {currentLesson?.type === 'homework' && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <div className="flex items-center gap-3 pb-3 md:pb-4 border-b border-border">
                  <div className={cn("rounded-xl bg-indigo-500/10 flex items-center justify-center shrink-0", isMobile ? "w-8 h-8" : "w-10 h-10")}><BookCheck className={cn(isMobile ? "w-4 h-4" : "w-5 h-5", "text-indigo-500")} /></div>
                  <div className="min-w-0"><h1 className={cn("font-bold line-clamp-2", isMobile ? "text-lg" : "text-2xl")}>{currentLesson.title}</h1><p className="text-xs md:text-sm text-muted-foreground">Задание • Урок {currentLessonIndex + 1}</p></div>
                </div>
                {isAdminView ? (
                  <>
                    <p role="status">Режим просмотра: сдача задания и завершение урока недоступны.</p>
                    {canRenderPlatformHomeworkHtml(homeworkTaskScope, homeworkTaskProof, currentLesson.content ?? null) && <HomeworkTaskDescription content={currentLesson.content ?? null} scope={homeworkTaskScope} proof={homeworkTaskProof} role="document" aria-label="Условия задания" className="text-sm whitespace-pre-wrap" />}
                  </>
                ) : homeworkContext ? (
                  <HomeworkSubmission {...homeworkContext} learningRun={learningRun} onLearningProgressReset={onLearningProgressReset} readOnly={!learningRun || isOfflineMode} taskScope={homeworkTaskScope} taskProof={homeworkTaskProof} taskDescription={currentLesson.content ?? null} isMobile={!!isMobile} allowAttachments={homeworkContext.courseId !== '7630559a-6caf-42e7-97f9-1cd0e4598c39'} onComplete={() => completeCurrentChild(false)} />
                ) : (
                  <p role="alert">Контекст курса и урока ещё не подтверждён. Отправка задания недоступна.</p>
                )}
              </div>
            )}

            {/* AI Avatar lesson */}
            {currentLesson?.type === 'ai_avatar' && (
              !legacyEmbeddedMediaAllowed ? <CourseFileHeldNotice /> : Capacitor.isNativePlatform()
                ? <NativeWebMaterial label="Занятие с ИИ-преподавателем" />
                : <LessonAIAvatar key={`${currentLesson.id}-${learningRun?.enrollmentId}-${learningRun?.epoch}`} lesson={currentLesson as any} onComplete={() => completeCurrentChild(false)} isMobile={!!isMobile} />
            )}
            {currentLesson?.type === 'test' && managedRtnBridge.blockOrdinaryTest && <ManagedRtnCourseTest key={managedRtnBridge.scopeKey} bridge={managedRtnBridge} />}
            {currentLesson?.type === 'test' && !managedRtnBridge.blockOrdinaryTest && (
              <div className="space-y-4 md:space-y-6 animate-fade-in">
                <div className="flex items-center gap-3 pb-3 md:pb-4 border-b border-border">
                  <div className={cn("rounded-xl bg-sigma-purple/10 flex items-center justify-center shrink-0", isMobile ? "w-8 h-8" : "w-10 h-10")}><ClipboardList className={cn(isMobile ? "w-4 h-4" : "w-5 h-5", "text-sigma-purple")} /></div>
                  <div className="min-w-0"><h1 className={cn("font-bold line-clamp-2", isMobile ? "text-lg" : "text-2xl")}>{currentLesson.title}</h1><p className="text-xs md:text-sm text-muted-foreground">Тестирование • {testQuestionsLoading ? 'загрузка состояния…' : !testAttemptId && !testSubmitted ? 'вопросы откроются после начала теста' : `${testQuestions.length} вопросов`} • Проходной балл: {testPassingScore}%</p></div>
                </div>
                {!testQuestionsLoading && !testQuestionsError && !testAttemptId && !testSubmitted && !testPhotoChallenge && !testSubmitting && (
                  <CourseStudyGuide key={currentLesson.id} content={currentLesson.content} links={legacyEmbeddedMediaAllowed && !isOfflineMode} />
                )}
                {!testQuestionsLoading && <TestAttemptStatus maxAttempts={testMaxAttempts} attemptsUsed={testAttemptsUsed} maxAttemptsPerDay={testMaxAttemptsPerDay} attemptsUsedToday={testAttemptsUsedToday} active={!!testAttemptId} submitted={testSubmitted} busy={testSubmitting || testQuestionsLoading} blocked={testLimitReached} error={testQuestionsError} manualCredit={testManualCredit} photoRequired={testPhotoRequired} onStart={startTest} onRefresh={refreshTestState} />}
                {testHistoryOnly && <p role="status" className="text-sm text-muted-foreground">Ранее сохранённый результат доступен в истории прохождений. Он не восстанавливает текущий прогресс.</p>}
                {testPhotoRequired && !testAttemptId && !testManualCredit && <p className="text-sm text-muted-foreground">Перед каждой новой попыткой итогового теста требуется фото с камеры. Ранее сделанное фото не заменяет эту проверку.</p>}
                {user && testPhotoChallenge && <VideoIdentification key={testPhotoChallenge.challengeId} userId={user.id} userName={user.user_metadata?.full_name || 'Слушатель'} finalTestPhoto={testPhotoChallenge} isOpen onOpenChange={open => { if (!open) closeTestPhoto(); }} onVerified={() => { void completeTestPhoto(testPhotoChallenge.challengeId); }} />}
                {testQuestionsLoading && (
                  <div className="flex items-center justify-center gap-3 rounded-2xl border border-border bg-card p-8 text-muted-foreground">
                    <SigmaSpinner size="sm" />
                    <span>Загружаем вопросы выбранного теста…</span>
                  </div>
                )}
                {!testQuestionsLoading && testQuestionsError && (
                  <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive">
                    <p className="font-semibold">Тест сейчас недоступен</p>
                    <p className="mt-1">{testQuestionsError}</p>
                  </div>
                )}
                {testScore && (
                  <div className={cn("p-6 rounded-2xl border transition-all", testLegacy ? "bg-muted border-border" : testPassed ? "bg-sigma-green/10 border-sigma-green/20" : "bg-destructive/10 border-destructive/20")}>
                    <div className="flex items-center gap-4">
                      <div className={cn("w-16 h-16 rounded-full flex items-center justify-center", testPassed ? "bg-sigma-green/20" : "bg-destructive/20")}><Trophy className={cn("w-8 h-8", testPassed ? "text-sigma-green" : "text-destructive")} /></div>
                      <div><h3 className="text-xl font-bold">{testLegacy ? 'Результат прошлой попытки' : testPassed ? 'Тест пройден!' : 'Тест не пройден'}</h3><p className="text-muted-foreground">Результат: {testScore.score} из {testScore.max} ({Math.round(testScore.score / testScore.max * 100)}%)</p></div>
                    </div>
                    {testLegacy && <p className="mt-2 text-sm text-muted-foreground">В этой исторической записи не сохранялись версия вопросов и проходной балл. Разбор на момент сдачи недоступен.</p>}
                    {!testPassed && (
                      <div className="mt-4 flex items-center gap-3 flex-wrap">
                        <Button onClick={retryTest} disabled={testLimitReached || testQuestionsLoading || testSubmitting || !!testQuestionsError}><Sparkles className="w-4 h-4 mr-2" />Попробовать снова</Button>
                      </div>
                    )}
                  </div>
                )}
                {testSubmitted && testScore && !testLegacy && testShowAnswers && (
                  <Collapsible open={reviewOpen} onOpenChange={setReviewOpen}>
                    <CollapsibleTrigger asChild>
                      <Button variant="outline" className="w-full rounded-xl"><ClipboardList className="w-4 h-4 mr-2" />{reviewOpen ? 'Скрыть разбор ответов' : 'Показать разбор ответов'}</Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="space-y-4 mt-4">
                      {testQuestions.map((q, i) => {
                        const options = Array.isArray(q.options) ? q.options : [];
                        const userAnswer = answers[q.id];
                        const correctAnswer = q.correct_answer;
                        const answerKeyState = getTestAnswerKeyState(correctAnswer, options);
                        const keyNotice = getTestAnswerKeyNotice(answerKeyState);
                        const hasValidKey = answerKeyState === 'valid';
                        const isCorrect = hasValidKey && userAnswer === correctAnswer;
                        return (
                          <div key={q.id} className="bg-card rounded-2xl p-5 border border-border shadow-sm space-y-3">
                            <h3 className="font-semibold flex items-center gap-2">
                              <span className={cn("w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold", !hasValidKey ? "bg-muted text-muted-foreground" : isCorrect ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400")}>{i + 1}</span>
                              {q.question}
                            </h3>
                            {keyNotice && <p className="text-sm text-muted-foreground">{keyNotice}</p>}
                            {(q as any).image_url && (legacyEmbeddedMediaAllowed ? <img src={(q as any).image_url} alt="Вопрос" className="max-h-48 rounded-lg border border-border object-contain" /> : <CourseFileHeldNotice />)}
                            <div className="space-y-2">
                              {options.map((opt: any, oi: number) => {
                                const isCorrectOption = hasValidKey && oi === correctAnswer;
                                const isUserWrong = hasValidKey && oi === userAnswer && oi !== correctAnswer;
                                return (
                                  <div key={oi} className={cn("flex items-center gap-3 p-3 rounded-xl border transition-all text-sm",
                                    isCorrectOption ? "border-green-500 bg-green-50 dark:bg-green-900/20 dark:border-green-600" :
                                    isUserWrong ? "border-red-500 bg-red-50 dark:bg-red-900/20 dark:border-red-600" : "border-border")}>
                                    <div className={cn("w-5 h-5 rounded-full border flex items-center justify-center shrink-0",
                                      isCorrectOption ? "border-green-500 bg-green-500" : isUserWrong ? "border-red-500 bg-red-500" : "border-muted-foreground")}>
                                      {(isCorrectOption || isUserWrong) && <div className="w-2 h-2 rounded-full bg-white" />}
                                    </div>
                                    <span>{getOptionText(opt)}</span>
                                    {!hasValidKey && oi === userAnswer && <span className="text-xs text-muted-foreground ml-auto">Ваш ответ</span>}
                                    {isCorrectOption && <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 ml-auto shrink-0" />}
                                  </div>
                                );
                              })}
                            </div>
                            {testExplanations[q.id] && (
                              <div className="mt-2 p-3 rounded-xl bg-muted/50 text-sm text-muted-foreground">
                                <span className="font-medium text-foreground">Пояснение: </span>{testExplanations[q.id]}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </CollapsibleContent>
                  </Collapsible>
                )}
                {!testQuestionsLoading && !testSubmitted && testQuestions.map((q, i) => (
                  <div key={q.id} className="bg-card rounded-2xl p-6 border border-border shadow-sm">
                    <h3 className="font-semibold mb-4 flex items-center gap-2"><span className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-sm font-bold text-primary">{i + 1}</span>{q.question}</h3>
                    {(q as any).image_url && (legacyEmbeddedMediaAllowed ? <img src={(q as any).image_url} alt="Вопрос" className="max-h-64 rounded-lg border border-border object-contain mb-4" /> : <CourseFileHeldNotice />)}
                    <div className="space-y-2">{(Array.isArray(q.options) ? q.options : []).map((opt: any, oi: number) => (
                      <div key={oi} onClick={() => { if (!testMediaHeld) setAnswers(p => ({ ...p, [q.id]: oi })); }} className={cn("flex items-center gap-3 p-4 rounded-xl border cursor-pointer transition-all", answers[q.id] === oi ? "border-primary bg-primary/5 shadow-sm" : "border-border hover:bg-muted")}>
                        <div className={cn("w-5 h-5 rounded-full border flex items-center justify-center shrink-0", answers[q.id] === oi ? "border-primary bg-primary" : "border-muted-foreground")}>{answers[q.id] === oi && <div className="w-2 h-2 rounded-full bg-white" />}</div>
                        <span className="text-sm">{opt.text || opt}</span>
                      </div>
                    ))}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Course file assignments retain their target IDs; the live gateway checks availability. */}
            {files.length > 0 && <LessonAttachments attachments={files} onPreview={openMaterial} />}
            {materialsError && <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span role="status">Не удалось подтвердить список файлов. Часть материалов может быть недоступна.</span>
              <Button type="button" size="sm" variant="outline" disabled={retryingFiles} onClick={async () => {
                setRetryingFiles(true);
                try { await retryMaterials(); } finally { setRetryingFiles(false); }
              }}>{retryingFiles ? "Обновляем…" : "Обновить материалы"}</Button>
            </div>}
            {testMediaHeld && <CourseFileHeldNotice />}
            {/* Attachments */}
            {currentLesson && lessonAttachments[currentLesson.id] && lessonAttachments[currentLesson.id].length > 0 && (
              <LessonAttachments attachments={lessonAttachments[currentLesson.id]} onPreview={openMaterial} />
            )}
              </>
            )}
            {practiceLearner && practiceScope && !libraryOpen && !workbookOpen && !Capacitor.isNativePlatform() &&
              !isTestActive && !testSubmitting && !testPhotoChallenge && !managedRtnBridge?.blockOrdinaryTest &&
              currentLesson && currentLesson.course_id === courseId && practiceScope.courseId === courseId &&
              isLessonAccessible(currentLessonIndex) && (
              <LessonQuestion key={learningChildKey} studentId={practiceScope.userId} onOpen={pauseForAtlas}
                context={{ organizationId: practiceScope.organizationId, course: { id: practiceScope.courseId, title: course.title },
                  lesson: { id: currentLesson.id, title: currentLesson.title } }} />
            )}
            {!libraryOpen && !isAdminView && !isOfflineMode && user && courseId && learningRun && (
              <TestAttemptHistory key={historyKey} userId={user.id} courseId={courseId} enrollmentId={learningRun.enrollmentId} learningEpoch={learningRun.epoch} isCurrent={historyIsCurrent} onProgressReset={onLearningProgressReset} />
            )}
          </div>
        </ScrollArea>

        {/* Mobile lesson dots */}
        {isMobile && !libraryOpen && (
          <div className="border-t border-border bg-card px-4 py-2 flex overflow-x-auto no-scrollbar gap-2 shrink-0">
            {lessons.map((l, i) => {
              const completed = isLessonCompleted(l.id);
              const current = i === currentLessonIndex;
              const accessible = isLessonAccessible(i);
              return (
                <button key={l.id} ref={el => { lessonButtonRefs.current[i] = el; }} onClick={() => goToLesson(i)} disabled={!accessible} aria-label={`Урок ${i + 1}: ${l.title}${!accessible ? ' — заблокирован' : ''}`} aria-current={current ? "step" : undefined} className={cn("flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium transition-all", current && "ring-2 ring-primary scale-110", !accessible && "opacity-50 cursor-not-allowed", completed ? "bg-sigma-green text-white" : current ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                  {!accessible ? <Lock className="w-4 h-4" /> : completed ? <CheckCircle2 className="w-4 h-4" /> : i + 1}
                </button>
              );
            })}
          </div>
        )}

        {/* Footer */}
        {!libraryOpen && isLessonAccessible(currentLessonIndex) && <footer className={cn("border-t border-border bg-card flex justify-between items-center shrink-0", isMobile ? "px-3 py-3" : "px-6 py-4")}>
          <div className="text-sm text-muted-foreground">{isLessonCompleted(currentLesson?.id || '') && <span className="flex items-center gap-2 text-sigma-green font-medium"><CheckCircle2 className="w-4 h-4" />{!isMobile && "Урок завершён"}</span>}</div>
          <div className="flex gap-2 md:gap-3">
            {currentLesson?.type === 'test' && !managedRtnBridge.blockOrdinaryTest && !!testAttemptId && !testSubmitted && <Button onClick={submitTest} disabled={testMediaHeld || testSubmitting || testQuestionsLoading || !!testQuestionsError || testQuestions.length === 0 || Object.keys(answers).length !== testQuestions.length} className={cn("btn-gradient rounded-xl", isMobile && "text-sm px-3")}>{testSubmitting ? "Отправка…" : testQuestionsLoading ? "Загрузка…" : isMobile ? "Отправить" : "Отправить ответы"}</Button>}
            {currentLesson?.type !== 'test' && currentLesson?.type !== 'feedback' && currentLesson?.type !== 'homework' && !isLessonCompleted(currentLesson?.id || '') && (() => {
              const VIDEO_FINISH_THRESHOLD = 85; // допускаем 85% — на мобильных последние ~10% часто пропускаются
              const gated = currentLesson?.type === 'video' && hasNativeVideoTracking && videoWatchProgress < VIDEO_FINISH_THRESHOLD;
              return (
                <Button
                  disabled={lessonMediaHeld || (!isAdminView && (!learningRun || isOfflineMode))}
                  onClick={() => {
                    if (lessonMediaHeld) return;
                    if (gated) {
                      import("sonner").then(({ toast }) => toast.info(`Просмотрите минимум ${VIDEO_FINISH_THRESHOLD}% видео (сейчас ${Math.floor(videoWatchProgress)}%)`));
                      return;
                    }
                    markLessonComplete();
                  }}
                  title={gated ? `Просмотрите минимум ${VIDEO_FINISH_THRESHOLD}% видео (сейчас ${Math.floor(videoWatchProgress)}%)` : currentLesson?.type === 'video' ? 'Подтвердить просмотр и завершить урок' : undefined}
                  className={cn("btn-gradient rounded-xl", isMobile && "text-sm px-3", gated && "opacity-70")}
                >
                  {gated
                    ? (isMobile ? `Ещё ${Math.max(0, VIDEO_FINISH_THRESHOLD - Math.floor(videoWatchProgress))}%` : `Досмотрите видео (${Math.floor(videoWatchProgress)}%/${VIDEO_FINISH_THRESHOLD}%)`)
                    : (isMobile ? "Завершить" : currentLesson?.type === 'video' && !hasNativeVideoTracking ? "Подтвердить просмотр" : "Завершить урок")}
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              );
            })()}
            {isLessonCompleted(currentLesson?.id || '') && currentLessonIndex < lessons.length - 1 && <Button onClick={goToNextLesson} className={cn("btn-gradient rounded-xl", isMobile && "text-sm px-3")}>{isMobile ? "Далее" : "Следующий урок"}<ChevronRight className="w-4 h-4 ml-1" /></Button>}
            {currentLesson?.type === 'test' && !managedRtnBridge.blockOrdinaryTest && testPassed && !isLessonCompleted(currentLesson.id) && currentLessonIndex === lessons.length - 1 && (
              <Button onClick={retryCourseCompletion} className={cn("btn-gradient rounded-xl", isMobile && "text-sm px-3")}>
                <Trophy className="w-4 h-4 mr-1" />{isMobile ? "Завершить" : "Завершить курс"}
              </Button>
            )}
            {isLessonCompleted(currentLesson?.id || '') && currentLessonIndex === lessons.length - 1 && <Button onClick={() => navigate('/student')} className={cn("btn-gradient rounded-xl", isMobile && "text-sm px-3")}><Trophy className="w-4 h-4 mr-1" />{isMobile ? "К курсам" : "К списку курсов"}</Button>}
          </div>
        </footer>}
      </main>

      {/* AI Chat — скрываем на мобильных, когда курс полностью пройден, чтобы кнопка не перекрывала точки навигации и «Готово!» */}
      {!libraryOpen && !(isMobile && lessons.length > 0 && lessons.every(l => isLessonCompleted(l.id))) && (
        <Button onClick={() => setIsChatOpen(true)} className={cn("fixed shadow-md z-40 bg-gradient-to-r from-primary to-primary/80 rounded-full p-0", isMobile ? "bottom-36 right-3 w-9 h-9" : "bottom-24 right-6 w-11 h-11", isChatOpen && "hidden", isMobile && !chatBtnVisible && "opacity-0 pointer-events-none translate-y-4")}><MessageCircle className={cn(isMobile ? "w-4 h-4" : "w-5 h-5")} /></Button>
      )}
      {isChatOpen && <AiChatPanel isMobile={!!isMobile} chatMessages={chatMessages} chatInput={chatInput} setChatInput={setChatInput} isChatLoading={isChatLoading} chatScrollRef={chatScrollRef} sendChatMessage={sendChatMessage} onClose={() => setIsChatOpen(false)} />}

      <TTSSettingsDialog open={ttsSettingsOpen} onOpenChange={setTtsSettingsOpen} settings={ttsSettings} onSettingsChange={setTtsSettings} />
      {previewFile && <FilePreviewDialog open onOpenChange={(open) => { if (!open && fileViewRef.current === fileView) setSelectedFile(null); }} reference={previewFile.reference} accessMode={isAdminView ? "staff_preview" : "learner"} effectiveUserId={fileEffectiveUserId ?? null} allowDownload={!isOfflineMode && course?.allow_materials_download === true && previewFile.allowDownload === true} />}
    </div>
  );
};

export default CourseLearning;
