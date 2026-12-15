import { forwardRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseIndex } from "@/lib/practiceReleaseIndex";
import { WORKBOOK_TYPE } from "@/lib/practiceWorkbook";
const practiceOverrides = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const retry = vi.hoisted(() => ({ visible: false, open: vi.fn() }));
const mocks = vi.hoisted(() => ({ practiceOnly: false, kind: "text", content: "", legacy: false, library: false, download: false, image: false, generation: 1, course: "course-a", dialog: vi.fn(), reader: vi.fn(), video: vi.fn(), slider: vi.fn(), blocks: vi.fn(), complete: vi.fn(), submit: vi.fn(), answers: vi.fn(), mobile: false, lessonCount: 1, accessible: [0], completed: [] as number[], current: 0, run: null as { enrollmentId: string; epoch: string } | null, offline: false, admin: false, go: vi.fn(), history: vi.fn() }));
vi.mock("react-router-dom", () => ({ useParams: () => ({ courseId: mocks.course }), useSearchParams: () => [new URLSearchParams(mocks.practiceOnly ? "view=practice" : mocks.library ? "view=library" : ""), vi.fn()] }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock("@/hooks/useSwipeGesture", () => ({ useSwipeGesture: () => ({ current: null }) }));
vi.mock("@/hooks/usePostpaidLessonActivity", () => ({ usePostpaidLessonActivity: () => {} }));
vi.mock("@/hooks/usePlatformHomeworkTaskProof", () => ({ usePlatformHomeworkTaskProof: () => ({ scope: null, proof: null }) }));
vi.mock("@/hooks/useCourseLearning", () => ({ getOptionText: (value: any) => value.text || String(value), useCourseLearning: () => ({
  managedRtnBridge: { discovery: false, blockOrdinaryTest: false, passport: null, checking: false, error: null },
  user: { id: "actor" }, navigate: vi.fn(), isMobile: mocks.mobile, contentRef: { current: null }, course: { id: mocks.course, organization_id: "actual-course-org", title: mocks.course === "3ef04715-2be1-4981-a5c1-c84e6b57087c" ? "Требования промышленной безопасности к подъемным сооружениям" : "Курс", allow_materials_download: mocks.download, landing_content: { electronic_library: { enabled: true } } },
  lessons: Array.from({ length: mocks.lessonCount }, (_, i) => ({ id: i ? `lesson-${i}` : "lesson", type: mocks.kind, title: i ? `Урок ${i + 1}` : "Урок" })), currentLesson: { id: mocks.current ? `lesson-${mocks.current}` : "lesson", course_id: mocks.course, type: mocks.kind, title: "Урок", content: mocks.content }, currentLessonIndex: mocks.current, lessonProgress: [], loading: false,
  testQuestions: mocks.image ? [{ id: "question", question: "Вопрос", options: ["Ответ"], image_url: "/private/question.png" }] : [], allBankQuestions: [], testAttemptId: "attempt", testSubmitted: false, testScore: null, testPassingScore: 70,
  testExplanations: {}, answers: {}, setAnswers: mocks.answers, submitTest: mocks.submit, testQuestionsLoading: false, testQuestionsError: null,
  ttsSettings: { provider: "none" }, sidebarOpen: false, setSidebarOpen: vi.fn(), setTtsSettingsOpen: vi.fn(), setTtsSettings: vi.fn(),
  isLessonAccessible: (index: number) => mocks.accessible.includes(index), isLessonCompleted: (id: string) => mocks.completed.includes(id === 'lesson' ? 0 : Number(id.split('-')[1])), markLessonComplete: mocks.complete, goToLesson: mocks.go, getLessonIcon: () => "text", lessonButtonRefs: { current: [] },
  lessonAttachments: {}, courseDocuments: [{ id: mocks.course === "3ef04715-2be1-4981-a5c1-c84e6b57087c" ? "03c82cee-b700-4f23-ac8f-d4ce8c9a6906" : "stable-document", course_id: mocks.course, organization_id: "actual-course-org", lesson_id: null, module_id: null, reference_kind: "course_document", name: "Программа.pdf", file_url: null, file_type: "pdf", file_size: null, category: "material", visible_to_students: true, allow_download: true }], materialsError: false,
  courseFileDeliveryMode: mocks.legacy ? { state: "legacy", context: { mode: "legacy" } } : { state: "frozen_required", context: { mode: "frozen_required", cohort: null } }, fileEffectiveUserId: "actor", fileViewGeneration: mocks.generation,
  isOfflineMode: mocks.offline, isAdminView: mocks.admin, learningRun: mocks.run, completedCount: 0, progressPercent: 0, chatMessages: [], chatInput: "", chatScrollRef: { current: null }, isChatOpen: false,
  ...practiceOverrides.value,
  ...(retry.visible ? {course: null, retryOpen: retry.open} : {}),
}) }));
vi.mock("@/components/course-learning/PracticeWorkbook", () => ({ default: () => <div data-testid="open-workbook" /> }));
vi.mock("@/components/course-learning/FilePreviewDialog", () => ({ FilePreviewDialog: (props: unknown) => { mocks.dialog(props); return null; } }));
vi.mock("@/components/course-library/CourseLibraryReader", () => ({ CourseLibraryReader: (props: unknown) => { mocks.reader(props); return <p>Библиотека</p>; } }));
vi.mock("@/components/course-learning/VideoPlayerInline", () => ({ VideoPlayerInline: (props: unknown) => { mocks.video(props); return <video src="/raw-video" />; } }));
vi.mock("@/components/course-learning/SliderLessonViewer", () => ({ SliderLessonViewer: (props: unknown) => { mocks.slider(props); return <iframe src="/raw-slides" title="raw" />; } }));
vi.mock("@/components/course-builder/block-editor", () => ({ BlockRenderer: (props: unknown) => { mocks.blocks(props); return <img src="/raw-block" />; } }));
vi.mock("@/components/course-learning/CourseSidebar", () => ({ CourseSidebarContent: () => null }));
vi.mock("@/components/course-learning/AiChatPanel", () => ({ AiChatPanel: () => null }));
vi.mock("@/components/course-learning/LessonAIAvatar", () => ({ LessonAIAvatar: () => <img src="/raw-avatar" /> }));
vi.mock("@/components/course-learning/HomeworkSubmission", () => ({ HomeworkSubmission: () => null }));
vi.mock("@/components/course-learning/HomeworkTaskDescription", () => ({ HomeworkTaskDescription: () => null, canRenderPlatformHomeworkHtml: () => false }));
vi.mock("@/components/course-learning/TestAttemptStatus", () => ({ TestAttemptStatus: () => null }));
vi.mock("@/components/course-learning/TestAttemptHistory", () => ({ TestAttemptHistory: (props: unknown) => { mocks.history(props); return <p>История прохождений</p>; } }));
vi.mock("@/components/student/VideoIdentification", () => ({ VideoIdentification: () => null }));
vi.mock("@/components/student/TTSSettingsDialog", () => ({ TTSSettingsDialog: () => null, SALUTE_VOICES: [], saveTTSSettings: vi.fn() }));
vi.mock("@/components/ui/SigmaLogo", () => ({ SigmaLogo: () => null }));
vi.mock("@/components/ui/scroll-area", () => ({ ScrollArea: forwardRef(({children}: any, ref: any) => <div ref={ref}>{children}</div>) }));
vi.mock("@/components/course-learning/ManagedRtnCourseTest", () => ({ ManagedRtnCourseTest: () => null }));
import CourseLearning from "../CourseLearning";
beforeEach(() => { vi.clearAllMocks(); mocks.kind = "text"; mocks.content = "Учебный текст"; mocks.legacy = false; mocks.library = false; mocks.download = false; mocks.image = false; mocks.generation = 1; mocks.course = "course-a"; mocks.mobile = false; mocks.lessonCount = 1; mocks.accessible = [0]; mocks.completed = []; mocks.current = 0; mocks.run = null; mocks.offline = false; mocks.admin = false; });
afterEach(cleanup);
afterEach(() => { mocks.practiceOnly = false; practiceOverrides.value = {}; });
describe("learner file delivery page integration", () => {
  it("shows a practice lesson's existing blocks instead of an empty page", () => {
    mocks.kind = "practice"; mocks.legacy = true;
    const blocks = [{ id: "instruction", type: "paragraph", content: "Выполните самостоятельную работу" }, { id: "video", type: "video", content: "kinescope:synthetic" }];
    mocks.content = JSON.stringify(blocks);
    render(<CourseLearning />);
    expect(screen.getByRole("heading", { name: "Урок" })).toBeInTheDocument();
    expect(mocks.blocks).toHaveBeenCalledWith(expect.objectContaining({ blocks }));
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("shows plain practice instructions without changing progress", () => {
    mocks.kind = "practice"; mocks.legacy = true; mocks.content = "Соберите модель и сравните размеры";
    render(<CourseLearning />);
    expect(screen.getByText("Соберите модель и сравните размеры")).toBeInTheDocument();
    expect(mocks.blocks).not.toHaveBeenCalled(); expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("preserves the resource fence for practice lessons", () => {
    mocks.kind = "practice";
    mocks.content = JSON.stringify([{ id: "text", type: "paragraph", content: "Условие работы" }, { id: "video", type: "video", content: "https://private.example/raw" }]);
    const view = render(<CourseLearning />);
    expect(view.container.textContent).toContain("Условие работы");
    expect(view.container.querySelector("[src],[href],iframe,audio,video")).toBeNull();
    expect(mocks.blocks).not.toHaveBeenCalled(); expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("disables and marks locked mobile dots even when an old completed badge exists", () => {
    mocks.mobile = true; mocks.lessonCount = 3; mocks.completed = [2];
    render(<CourseLearning />);
    const second = screen.getByRole("button", { name: "Урок 2: Урок 2 — заблокирован" });
    const third = screen.getByRole("button", { name: "Урок 3: Урок 3 — заблокирован" });
    expect(second).toBeDisabled(); expect(third).toBeDisabled(); expect(third.querySelector('.lucide-lock')).not.toBeNull();
    fireEvent.click(second); expect(mocks.go).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Следующий урок" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Урок 1: Урок" })).toBeEnabled();
  });
  it("holds a currently inaccessible lesson body while leaving its read-only course history available", () => {
    mocks.current = 1; mocks.lessonCount = 3; mocks.kind = "video"; mocks.legacy = true; mocks.run = { enrollmentId: "enrollment", epoch: "1" };
    render(<CourseLearning />);
    expect(screen.getByText(/Урок пока недоступен/)).toBeInTheDocument();
    expect(mocks.video).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: /Завершить урок/ })).not.toBeInTheDocument();
    expect(screen.getByText("История прохождений")).toBeInTheDocument();
  });
  it("keeps history scope valid across lesson changes and invalidates it when the run changes", () => {
    mocks.lessonCount = 3; mocks.accessible = [0, 1, 2]; mocks.run = { enrollmentId: "enrollment", epoch: "1" };
    const view = render(<CourseLearning />);
    const first = mocks.history.mock.calls.at(-1)![0] as { isCurrent: () => boolean };
    mocks.current = 1; view.rerender(<CourseLearning />); expect(first.isCurrent()).toBe(true);
    mocks.run = { enrollmentId: "enrollment", epoch: "2" }; view.rerender(<CourseLearning />); expect(first.isCurrent()).toBe(false);
  });
  it("does not offer an active completion button from offline materials without a confirmed run", () => {
    mocks.offline = true;
    render(<CourseLearning />);
    expect(screen.getByRole("button", { name: "Завершить урок" })).toBeDisabled();
    expect(screen.getByText(/Актуальный прогресс не подтверждён/)).toBeInTheDocument();
  });
  it("preserves readable text without mounting resource blocks while mode is frozen", () => {
    mocks.content = JSON.stringify([{ id: "a", type: "paragraph", content: "Учебный текст <img src='/secret'>" }, { id: "d", type: "document", documentUrl: "urn:bound", content: "" }]);
    const view = render(<CourseLearning />); expect(view.container.textContent).toContain("Учебный текст"); expect(view.container.querySelector("[src],[href],iframe")).toBeNull(); expect(mocks.blocks).not.toHaveBeenCalled();
  });
  it.each(["video", "audio", "slider", "ai_avatar"])("holds unsupported %s before mounting and does not auto-complete", kind => {
    mocks.kind = kind; mocks.content = "https://private.example/raw"; const view = render(<CourseLearning />); expect(view.container.querySelector("[src],[href],iframe,audio,video")).toBeNull(); expect(mocks.video).not.toHaveBeenCalled(); expect(mocks.slider).not.toHaveBeenCalled(); expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("keeps the original renderer after an explicit legacy classification", () => {
    mocks.legacy = true; mocks.kind = "video"; mocks.content = "/ordinary"; render(<CourseLearning />); expect(mocks.video).toHaveBeenCalled();
  });
  it("sends exact course org/effective actor to the library reader", () => {
    mocks.library = true; render(<CourseLearning />); expect(mocks.reader).toHaveBeenCalledWith(expect.objectContaining({ courseId: "course-a", organizationId: "actual-course-org", effectiveUserId: "actor" }));
  });
  it("opens NULL-URL target references and respects the explicit course download denial", () => {
    const view = render(<CourseLearning />); fireEvent.click(screen.getByRole("button", { name: /Программа.pdf/ })); expect(mocks.dialog).toHaveBeenLastCalledWith(expect.objectContaining({ reference: expect.objectContaining({ referenceId: "stable-document", legacyUrl: null }), allowDownload: false, effectiveUserId: "actor" }));
    mocks.dialog.mockClear(); mocks.generation++; view.rerender(<CourseLearning />); expect(mocks.dialog).not.toHaveBeenCalled();
  });
  it("does not mount an unbound question image or submit an image-dependent test", () => {
    mocks.kind = "test"; mocks.image = true; const view = render(<CourseLearning />); expect(view.container.querySelector("img")).toBeNull(); expect((screen.getByRole("button", { name: "Отправить ответы" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Ответ")); expect(mocks.answers).not.toHaveBeenCalled(); expect(mocks.submit).not.toHaveBeenCalled();
  });
});

it("keeps practice separate from assessment, offline data and other actors", () => {
  mocks.course = "3ef04715-2be1-4981-a5c1-c84e6b57087c";
  mocks.run = {enrollmentId: "enrollment", epoch: "0", userId: "actor", courseId: mocks.course} as NonNullable<typeof mocks.run>;
  const tree = render(<CourseLearning />);
  const trainer = () => screen.queryByRole("button", {name: "Обучающий тренажёр"});
  expect(trainer()).toBeInTheDocument();
  expect(screen.queryByText("Программа.pdf")).not.toBeInTheDocument();
  mocks.offline = true;
  tree.rerender(<CourseLearning />);
  expect(trainer()).not.toBeInTheDocument();
  mocks.offline = false; mocks.kind = "test";
  tree.rerender(<CourseLearning />);
  expect(trainer()).not.toBeInTheDocument();
  mocks.kind = "text"; mocks.run = {...mocks.run, userId: "other"} as NonNullable<typeof mocks.run>;
  tree.rerender(<CourseLearning />);
  expect(trainer()).not.toBeInTheDocument();
  expect(mocks.submit).not.toHaveBeenCalled();
  expect(mocks.complete).not.toHaveBeenCalled();
});
it('discards the open workbook when a copy changes organisation, assignment or programme', async () => {
  const origin = releaseIndex.find(r => r.code === "Б.2.1")!;
  mocks.course = "copy";
  mocks.run = {enrollmentId: "enrollment", epoch: "0", userId: "actor", courseId: mocks.course} as NonNullable<typeof mocks.run>;
  const configure = (org: string, docOrg = org, supplement = true, parent: string = origin.course, fileOrg = org) => {
    const base = { course_id: mocks.course, organization_id: docOrg, id: "base", name: origin.label,
      documentType: WORKBOOK_TYPE, file_url: null, visible_to_students: true };
    const extra = {...base, id: "extra", name: "Б.2.1 · Дополнение к перечню для чтения"};
    practiceOverrides.value = {
      fileOrganizationId: fileOrg,
      course: { id: mocks.course, organization_id: org, source_course_id: parent,
        title: "Требования промышленной безопасности в нефтяной и газовой промышленности" },
      courseDocuments: supplement ? [base, extra] : [base],
    };
  };
  configure("A");
  const tree = render(<CourseLearning />);
  const trainer = () => screen.queryByRole("button", {name: "Обучающий тренажёр"});
  const open = async () => {
    fireEvent.click(trainer()!);
    expect(await screen.findByTestId("open-workbook")).toBeInTheDocument();
  };
  const refreshClosed = (visible: boolean) => {
    tree.rerender(<CourseLearning />);
    expect(!!trainer()).toBe(visible);
    expect(screen.queryByTestId("open-workbook")).toBeNull();
  };
  await open();
  configure("B", "A"); refreshClosed(false);
  configure("A"); refreshClosed(true);
  await open();
  configure("B"); refreshClosed(true);
  await open();
  configure("B", "B", false); refreshClosed(true);
  await open();
  configure("B", "B", false, "unrelated"); refreshClosed(false);
  configure("B", "B", true, origin.course, "A"); refreshClosed(false);
  expect(mocks.submit).not.toHaveBeenCalled();
  expect(mocks.complete).not.toHaveBeenCalled();
});
it('lets the learner retry a connection error without implying removal', () => {
  retry.visible = true;
  try {
    render(<CourseLearning />);
    expect(screen.getByText('Не удалось загрузить курс')).toBeTruthy();
    expect(screen.queryByText('Курс не найден')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name: 'Повторить загрузку'}));
    expect(retry.open).toHaveBeenCalledTimes(1);
  } finally {retry.visible = false;}
});

it("opens the registered practice directly without mounting or completing a lesson", async () => {
  mocks.practiceOnly = true;
  mocks.course = "3ef04715-2be1-4981-a5c1-c84e6b57087c";
  mocks.legacy = true; mocks.kind = "slider";
  const run = {enrollmentId:"enrollment",epoch:"0",userId:"actor",courseId:mocks.course,resetAt:null};
  practiceOverrides.value = {practiceLearner:true, learningRun:run};
  const tree = render(<CourseLearning />);
  expect(await screen.findByTestId("open-workbook")).toBeVisible();
  expect(mocks.slider).not.toHaveBeenCalled();
  expect(mocks.complete).not.toHaveBeenCalled();
  for (const patch of [
    {practiceLearner:false}, {learningRun:null}, {learningRun:{...run,userId:"other"}},
    {isAdminView:true}, {isOfflineMode:true}, {fileEffectiveUserId:"other"}, {courseDocuments:[]},
    {managedRtnBridge:{blockOrdinaryTest:true}},
  ]) {
    practiceOverrides.value = {practiceLearner:true,learningRun:run,...patch};
    tree.rerender(<CourseLearning />);
    expect(screen.queryByTestId("open-workbook")).toBeNull();
    expect(screen.getByRole("button",{name:"К моим курсам"})).toBeVisible();
  }
  expect(mocks.complete).not.toHaveBeenCalled();
  expect(mocks.submit).not.toHaveBeenCalled();
});

describe("learning atlas in the course player", () => {
  const active = {
    course: { id:"course-a", title:"Курс", organization_id:"actual-course-org",
      landing_content:{ learning_atlas:{version:1,enabled:true} } },
    learningRun:{ courseId:"course-a",userId:"actor",enrollmentId:"current",epoch:"0" },
    setIsChatOpen:vi.fn(), practiceLearner:true,
  };
  beforeEach(() => {practiceOverrides.value=active;});
  it.each([false,true])("offers navigation and notes without submitting progress, mobile %s", async mobile => {
    mocks.mobile=mobile;
    mocks.lessonCount=2;
    render(<CourseLearning/>);
    expect(screen.getByLabelText("Обложка курса")).toBeVisible();
    expect(screen.getByRole("button",{name:"Тренажёр"})).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Курс"}));
    expect(screen.getByText("Урок 2").closest("button")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Вернуться к занятию"));
    fireEvent.click(screen.getByRole("button",{name:"Моя тетрадь"}));
    expect(await screen.findByLabelText("Личная запись")).toBeVisible();
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("removes the panel across actor, assignment, access and assessment boundaries",()=>{
    const tree=render(<CourseLearning/>);
    const nav=()=>screen.queryByRole("navigation",{name:"Учебный атлас"});
    expect(nav()).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Курс"}));
    expect(screen.getByRole("dialog")).toBeVisible();
    for(const change of [{fileEffectiveUserId:"another"},{learningRun:null},{practiceLearner:false},
        {isAdminView:true},{isOfflineMode:true},{fileOrganizationId:"other"},{testPhotoChallenge:{}},
        {course:{...active.course,landing_content:{}}}]) {
      practiceOverrides.value={...active,...change};
      tree.rerender(<CourseLearning/>);
      expect(nav()).toBeNull();
      expect(screen.queryByText("Программа курса")).toBeNull();
    }
    practiceOverrides.value=active;
    mocks.kind="test"; tree.rerender(<CourseLearning/>);
    expect(nav()).toBeNull();
    mocks.kind="text"; mocks.accessible=[]; tree.rerender(<CourseLearning/>);
    expect(nav()).toBeNull();
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});
