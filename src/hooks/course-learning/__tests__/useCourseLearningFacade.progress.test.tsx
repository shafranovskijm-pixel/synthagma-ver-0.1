import { act, cleanup, waitFor } from '@testing-library/react';
import { renderHookWithQueryClient as renderHook } from "@/test/renderHookWithQueryClient";
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCourseLearning } from '../useCourseLearningFacade';
import { setOfflineAuthActor } from '@/utils/courseCache';

const mocks = vi.hoisted(() => ({
  user: { id: 'student-a' },
  from: vi.fn(), rpc: vi.fn(), navigate: vi.fn(),
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
  savedLessons: new Set<string>(), savedProgress: 0, failSave: false, lockedNext: false,
  mutations: [] as { table: string; payload: Record<string, unknown> }[],
  completionCount: { data: 0 as unknown, error: null as unknown },
  postpaid: false, protocol: vi.fn(), storage: vi.fn(), upload: vi.fn(),
  testProps: null as null | { handleCourseCompletion: (score?: { score: number; max: number }) => Promise<void> },
}));
vi.mock('react-router-dom', () => ({ useParams: () => ({ courseId: 'course-a' }), useNavigate: () => mocks.navigate }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('@/hooks/useSwipeGesture', () => ({ useSwipeGesture: () => ({ current: null }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc, storage: { from: mocks.storage } } }));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('@/utils/courseCache', async importOriginal => ({ ...await importOriginal<typeof import('@/utils/courseCache')>(), cacheCourseData: vi.fn().mockResolvedValue(undefined), getCachedCourseData: vi.fn().mockResolvedValue(null) }));
vi.mock('@/utils/offlineSync', () => ({ setupOfflineSyncListeners: () => () => {} }));
vi.mock('@/utils/safeInvoke', () => ({ safeInvoke: vi.fn().mockResolvedValue({ error: null }) }));
vi.mock('@/utils/limitToast', () => ({ showLimitToast: vi.fn() }));
vi.mock('@/utils/generateAttestationProtocol', () => ({ generateAttestationProtocol: mocks.protocol }));
vi.mock('@/lib/postpaidAccess', () => ({ fetchPostpaidAccessProfile: async () => ({ active: mocks.postpaid }) }));
vi.mock('@/api/courseLibrary', () => ({ fetchCourseLibraryShell: vi.fn() }));
vi.mock('@/hooks/course-learning/useLessonVideo', () => ({ useLessonVideo: () => ({ setVideoWatchProgress: vi.fn() }) }));
vi.mock('@/hooks/course-learning/useLessonTest', () => ({ useLessonTest: (props: NonNullable<typeof mocks.testProps>) => { mocks.testProps = props; return { testQuestions: [], testAttemptId: null, testSubmitted: false, testScore: null }; } }));
vi.mock('@/hooks/course-learning/useLessonTTS', () => ({ useLessonTTS: () => ({}) }));
vi.mock('@/hooks/course-learning/useLessonChat', () => ({ useLessonChat: () => ({}) }));

// Exercise the real facade + markLessonProgress with network adapters only.
// Server grading/tenant isolation are exercised separately against actual SQL.
class Query {
  private columns = '';
  private payload: Record<string, unknown> | null = null;
  constructor(private table: string) {}
  select(columns: string) { this.columns = columns; return this; }
  eq() { return this; }
  in() { return this; }
  order() { return this; }
  insert(payload: Record<string, unknown>) { this.payload = payload; return this; }
  upsert(payload: Record<string, unknown>) { this.payload = payload; return this; }
  update(payload: Record<string, unknown>) { this.payload = payload; return this; }
  private response() {
    if (this.payload) {
      mocks.mutations.push({ table: this.table, payload: this.payload });
      if (this.table === 'lesson_progress') {
        if (mocks.failSave) return { data: null, error: { message: 'permission denied' } };
        mocks.savedLessons.add(this.payload.lesson_id as string);
      }
      if (this.table === 'enrollments') mocks.savedProgress = this.payload.progress as number;
      return { data: null, error: null };
    }
    switch (this.table) {
      case 'courses': return { data: { id: 'course-a', organization_id: 'org-a', title: 'Sequential QA course', sequential_lessons: true, skip_video_identification: true }, error: null };
      case 'lessons': return { data: this.columns === 'content' ? { content: '<p>Synthetic lesson</p>' } : [
        { id: 'lesson-a', course_id: 'course-a', title: 'First', type: 'text', order_index: 0, module_id: null },
        { id: 'lesson-b', course_id: 'course-a', title: 'Second', type: 'text', order_index: 1, module_id: null, is_locked: mocks.lockedNext },
        { id: 'lesson-test', course_id: 'course-a', title: 'Test', type: 'test', order_index: 2, module_id: null },
      ], error: null };
      case 'enrollments': return { data: { id: 'enrollment-a', user_id: 'student-a', course_id: 'course-a', status: 'active', progress: mocks.savedProgress }, error: null };
      case 'profiles': return { data: { organization_id: 'org-a' }, error: null };
      case 'organizations': return { data: { id: 'org-a', name: 'Synthetic organization', subscription_plan: 'start' }, error: null };
      case 'lesson_progress': return { data: [...mocks.savedLessons].map(lesson_id => ({ lesson_id, completed: true })), error: null };
      case 'lesson_attachments': case 'course_modules': case 'course_documents': return { data: [], error: null };
      default: throw new Error('Unexpected synthetic query: ' + this.table);
    }
  }
  single() { return Promise.resolve(this.response()); }
  maybeSingle() { return Promise.resolve(this.response()); }
  then(resolve: (value: ReturnType<Query['response']>) => unknown, reject?: (error: unknown) => unknown) {
    return Promise.resolve(this.response()).then(resolve, reject);
  }
}

beforeEach(() => {
  setOfflineAuthActor(null); setOfflineAuthActor('student-a');
  vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear();
  mocks.savedLessons.clear(); mocks.savedProgress = 0; mocks.failSave = false; mocks.lockedNext = false; mocks.mutations.length = 0;
  mocks.completionCount = { data: 0, error: null }; mocks.postpaid = false;
  mocks.protocol.mockResolvedValue(null); mocks.testProps = null;
  mocks.upload.mockResolvedValue({ data: null, error: null }); mocks.storage.mockReturnValue({ upload: mocks.upload });
  mocks.from.mockImplementation(table => new Query(table));
  const learningSnapshot = () => ({ data: {
    enrollment: { id: 'enrollment-a', user_id: 'student-a', course_id: 'course-a', status: 'active', progress: mocks.savedProgress, learning_progress_epoch: '0' },
    lesson_progress: [...mocks.savedLessons].map(lesson_id => ({ lesson_id, completed: true })),
    learning_progress_epoch: '0', learning_progress_reset_at: null,
  }, error: null });
  mocks.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_course_learning_snapshot') return learningSnapshot();
    if (name === 'save_own_lesson_progress') {
      if (mocks.failSave) return { data: null, error: { code: '42501', message: 'permission denied' } };
      if (args.p_completed) mocks.savedLessons.add(args.p_lesson_id);
      mocks.savedProgress = Math.floor(mocks.savedLessons.size * 100 / 3);
      return learningSnapshot();
    }
    return name === 'count_org_completions_this_month' ? mocks.completionCount
      : name === 'complete_own_course_enrollment_at_epoch' ? { data: { id: 'enrollment-a', status: 'completed', progress: 100, learning_progress_epoch: '0', learning_progress_reset_at: null }, error: null }
      : { data: null, error: null };
  });
});
afterEach(cleanup);

async function ready(result: { current: ReturnType<typeof useCourseLearning> }) {
  await waitFor(() => expect(result.current.enrollmentId).toBe('enrollment-a'));
  expect(result.current.loading).toBe(false);
  expect(mocks.navigate).not.toHaveBeenCalled();
}

describe('sequential learner progress through the actual facade', () => {
  it.each([
    { data: 0, error: new Error('count denied') },
    { data: null, error: null },
    { data: 'invalid', error: null },
    { data: '', error: null },
    { data: -1, error: null },
    { data: 0.5, error: null },
  ])('does not complete or generate a protocol for unconfirmed monthly usage %j', async response => {
    mocks.completionCount = response;
    const { result } = renderHook(() => useCourseLearning());
    await ready(result);
    await act(async () => { await result.current.retryCourseCompletion(); });
    expect(mocks.rpc.mock.calls.filter(([name]) => name === 'count_org_completions_this_month')).toHaveLength(1);
    expect(mocks.rpc.mock.calls.filter(([name]) => name === 'complete_own_course_enrollment_at_epoch')).toHaveLength(0);
    expect(mocks.protocol).not.toHaveBeenCalled();
    expect(result.current.completedCount).toBe(0);
    const { showLimitToast } = await import('@/utils/limitToast');
    expect(showLimitToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ allowed: false, reason: 'verification_error' }));
  });

  it('rechecks failed usage on an explicit user retry and completes only the confirmed attempt', async () => {
    mocks.completionCount = { data: null, error: new Error('temporarily unavailable') };
    const { result } = renderHook(() => useCourseLearning());
    await ready(result);
    await act(async () => { await result.current.retryCourseCompletion(); });
    expect(mocks.protocol).not.toHaveBeenCalled();
    mocks.completionCount = { data: 0, error: null };
    await act(async () => { await result.current.retryCourseCompletion(); });
    expect(mocks.rpc.mock.calls.filter(([name]) => name === 'count_org_completions_this_month')).toHaveLength(2);
    expect(mocks.rpc.mock.calls.filter(([name]) => name === 'complete_own_course_enrollment_at_epoch')).toHaveLength(1);
    expect(mocks.protocol).not.toHaveBeenCalled();
  });

  it('preserves confirmed postpaid completion without consulting a finite monthly counter', async () => {
    mocks.postpaid = true;
    mocks.completionCount = { data: null, error: new Error('must not be requested') };
    const { result } = renderHook(() => useCourseLearning());
    await ready(result);
    await act(async () => { await result.current.retryCourseCompletion(); });
    expect(mocks.rpc.mock.calls.filter(([name]) => name === 'count_org_completions_this_month')).toHaveLength(0);
    expect(mocks.rpc.mock.calls.filter(([name]) => name === 'complete_own_course_enrollment_at_epoch')).toHaveLength(1);
    expect(mocks.protocol).not.toHaveBeenCalled();
  });


  it('preserves a confirmed test completion and notification without learner organization-document uploads or automatic attestation', async () => {
    const { result } = renderHook(() => useCourseLearning());
    await ready(result);
    expect(mocks.testProps?.handleCourseCompletion).toBeTypeOf('function');
    await act(async () => { await mocks.testProps!.handleCourseCompletion({ score: 2, max: 2 }); });
    expect(mocks.rpc).toHaveBeenCalledWith('complete_own_course_enrollment_at_epoch', { p_enrollment_id: 'enrollment-a', p_expected_epoch: '0' });
    expect(result.current.completedCount).toBe(3);
    expect(mocks.protocol).not.toHaveBeenCalled();
    expect(mocks.storage).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.mutations.filter(row => row.table === 'org_documents')).toEqual([]);
    const { safeInvoke } = await import('@/utils/safeInvoke');
    expect(safeInvoke).toHaveBeenCalledExactlyOnceWith('notify-course-completion', { body: { enrollment_id: 'enrollment-a', course_id: 'course-a', user_id: 'student-a' } });
    expect(mocks.toast.success).toHaveBeenCalledExactlyOnceWith('Курс завершён. Результат сохранён.');
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it('does not report completion, notify or create a document when the authoritative completion RPC fails', async () => {
    const originalRpc = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation(async (name, args) => name === 'complete_own_course_enrollment_at_epoch'
      ? { data: null, error: { code: '42501', message: 'completion denied' } }
      : originalRpc(name, args));
    const { result } = renderHook(() => useCourseLearning());
    await ready(result);
    await act(async () => { await mocks.testProps!.handleCourseCompletion({ score: 2, max: 2 }); });
    expect(result.current.completedCount).toBe(0);
    expect(mocks.protocol).not.toHaveBeenCalled();
    expect(mocks.storage).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.mutations.filter(row => row.table === 'org_documents')).toEqual([]);
    const { safeInvoke } = await import('@/utils/safeInvoke');
    expect(safeInvoke).not.toHaveBeenCalled();
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.toast.error).toHaveBeenCalledWith('Не удалось завершить курс. Попробуйте ещё раз.');
  });

  it('one completion click advances each saved lesson and unlocks the final test', async () => {
    const { result, unmount } = renderHook(() => useCourseLearning());
    await ready(result);
    expect(result.current.isLessonAccessible(1)).toBe(false);
    await act(async () => { await result.current.markLessonComplete(); });
    await waitFor(() => expect(result.current.currentLesson?.id).toBe('lesson-b'));
    expect(mocks.savedProgress).toBe(33);
    expect(mocks.toast.error).not.toHaveBeenCalled();
    await act(async () => { await result.current.markLessonComplete(); });
    await waitFor(() => expect(result.current.currentLesson?.id).toBe('lesson-test'));
    expect(mocks.savedProgress).toBe(66);
    expect([...mocks.savedLessons]).toEqual(['lesson-a', 'lesson-b']);
    expect(mocks.savedLessons.has('lesson-test')).toBe(false);
    unmount();
    const remounted = renderHook(() => useCourseLearning());
    await ready(remounted.result);
    expect(remounted.result.current.completedCount).toBe(2);
    expect(remounted.result.current.isLessonAccessible(2)).toBe(true);
  });

  it('does not advance or unlock the test when the lesson write is denied', async () => {
    mocks.failSave = true;
    const { result } = renderHook(() => useCourseLearning());
    await ready(result);
    await act(async () => { await result.current.markLessonComplete(); });
    expect(result.current.currentLesson?.id).toBe('lesson-a');
    expect(result.current.completedCount).toBe(0);
    expect(result.current.isLessonAccessible(1)).toBe(false);
    expect(mocks.savedLessons.size).toBe(0);
    expect(mocks.mutations.some(row => row.table === 'enrollments')).toBe(false);
    expect(mocks.toast.error).toHaveBeenCalledWith('Ошибка сохранения прогресса. Попробуйте ещё раз.');
  });

  it('preserves a teacher-locked next lesson after saving the previous one', async () => {
    mocks.lockedNext = true;
    const { result } = renderHook(() => useCourseLearning());
    await ready(result);
    await act(async () => { await result.current.markLessonComplete(); });
    expect(result.current.currentLesson?.id).toBe('lesson-a');
    expect(result.current.completedCount).toBe(1);
    expect(result.current.isLessonAccessible(1)).toBe(false);
    expect(result.current.isLessonAccessible(2)).toBe(false);
  });

  it('keeps the next step inaccessible before a completion action', async () => {
    const { result } = renderHook(() => useCourseLearning());
    await ready(result);
    await act(async () => { result.current.goToNextLesson(); });
    expect(result.current.currentLesson?.id).toBe('lesson-a');
    expect(mocks.savedLessons.size).toBe(0);
    expect(mocks.toast.error).toHaveBeenCalledWith('Сначала завершите текущий урок');
  });
});
