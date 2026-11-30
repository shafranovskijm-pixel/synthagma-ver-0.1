import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useVideoProgress, type VideoProgressAuthority } from "./useVideoProgress";
import type { LearningProgressRun } from "@/lib/learningProgress";

const api = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn(), maybeSingle: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/learningProgress", () => ({ fetchOwnLearningProgress: api.fetch, saveOwnLearningProgress: api.save }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: api.from } }));
const run = (patch: Partial<LearningProgressRun> = {}): LearningProgressRun => ({ userId: "learner", courseId: "course", enrollmentId: "enrollment", epoch: "0", resetAt: null, ...patch });
const snapshot = (r: LearningProgressRun, position = 30) => ({ learning_progress_epoch: r.epoch, lesson_progress: [{ lesson_id: "lesson", video_position: position, video_duration: 464 }] });
const authority = (r = run(), readOnlyPreview = false) => {
  const current = vi.fn(() => true);
  return { current, value: { learningRun: readOnlyPreview ? null : r, captureProgress: vi.fn(() => ({ run: r, current })), onProgressReset: vi.fn(async () => false), readOnlyPreview } satisfies VideoProgressAuthority };
};
const mount = async (a: VideoProgressAuthority, userId = "learner", lessonId = "lesson") => {
  const hook = renderHook(props => useVideoProgress(props.userId, props.lessonId, props.authority), { initialProps: { userId, lessonId, authority: a } });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
};
beforeEach(() => {
  vi.clearAllMocks();
  api.fetch.mockImplementation(async () => snapshot(run()));
  api.save.mockResolvedValue(undefined);
  api.maybeSingle.mockResolvedValue({ data: { video_position: 30, video_duration: 464 }, error: null });
  const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: api.maybeSingle };
  query.select.mockReturnValue(query); query.eq.mockReturnValue(query); api.from.mockReturnValue(query);
});

describe("useVideoProgress ephemeral restoration after mandatory media unmount", () => {
  it("supplies the latest paused position to a recreated player without waiting for the database debounce", async () => {
    const a = authority(); const h = await mount(a.value);
    expect(h.result.current.savedPosition).toBe(30);
    act(() => h.result.current.savePosition(187, 464));
    // File-mode revalidation removes the media child, but leaves this hook alive.
    h.rerender({ userId: "learner", lessonId: "lesson", authority: { ...a.value } });
    expect(h.result.current.savedPosition).toBe(187);
    expect(h.result.current.savedDuration).toBe(464);
    expect(api.save).not.toHaveBeenCalled(); h.unmount();
  });
  it("retains a short playback position below the database save threshold", async () => {
    api.fetch.mockResolvedValue(snapshot(run(), 0));
    const a = authority(); const h = await mount(a.value);
    act(() => h.result.current.savePosition(6.25, 464));
    h.rerender({ userId: "learner", lessonId: "lesson", authority: { ...a.value } });
    expect(h.result.current.savedPosition).toBe(6.25);
    expect(api.save).not.toHaveBeenCalled(); h.unmount();
  });
  it("remembers immediate saves locally as well as persisting the authorized run", async () => {
    const a = authority(); const h = await mount(a.value);
    await act(async () => { await h.result.current.savePositionImmediate(187, 464); });
    h.rerender({ userId: "learner", lessonId: "lesson", authority: { ...a.value } });
    expect(h.result.current.savedPosition).toBe(187);
    expect(api.save).toHaveBeenCalledExactlyOnceWith(run(), "lesson", { videoPosition: 187, videoDuration: 464 }); h.unmount();
  });
  it("tracks preview playback only in this mounted scope and never writes learner progress", async () => {
    const a = authority(run(), true); const h = await mount(a.value);
    act(() => h.result.current.savePosition(187, 464));
    h.rerender({ userId: "learner", lessonId: "lesson", authority: { ...a.value } });
    expect(h.result.current.savedPosition).toBe(187);
    expect(api.save).not.toHaveBeenCalled(); expect(api.fetch).not.toHaveBeenCalled();
    expect(a.value.captureProgress).not.toHaveBeenCalled(); h.unmount();
  });
  it("keeps preview immediate saves local, without granting database authority", async () => {
    const a = authority(run(), true); const h = await mount(a.value);
    await act(async () => { await h.result.current.savePositionImmediate(187, 464); });
    h.rerender({ userId: "learner", lessonId: "lesson", authority: { ...a.value } });
    expect(h.result.current.savedPosition).toBe(187);
    expect(api.save).not.toHaveBeenCalled(); expect(a.value.captureProgress).not.toHaveBeenCalled(); h.unmount();
  });
  it.each(["user", "lesson", "course", "enrollment", "epoch"] as const)("does not lend a previous %s scope position or callback to the next scope", async kind => {
    const original = authority(); const h = await mount(original.value);
    const stale = h.result.current;
    act(() => stale.savePosition(187, 464));
    const nextRun = run(kind === "user" ? { userId: "other-learner" } : kind === "course" ? { courseId: "other-course" } : kind === "enrollment" ? { enrollmentId: "other-enrollment" } : kind === "epoch" ? { epoch: "1" } : {});
    const next = authority(nextRun);
    const nextLesson = kind === "lesson" ? "other-lesson" : "lesson";
    api.fetch.mockResolvedValue({ learning_progress_epoch: nextRun.epoch, lesson_progress: [] });
    h.rerender({ userId: nextRun.userId, lessonId: nextLesson, authority: next.value });
    expect(h.result.current.savedPosition).toBe(0);
    await act(async () => { stale.savePosition(300, 464); await stale.savePositionImmediate(300, 464); });
    await waitFor(() => expect(h.result.current.isLoading).toBe(false));
    expect(h.result.current.savedPosition).toBe(0); expect(api.save).not.toHaveBeenCalled(); h.unmount();
  });
  it("rejects invalid or no-longer-current playback callbacks without changing local position", async () => {
    const a = authority(); const h = await mount(a.value);
    a.current.mockReturnValue(false);
    await act(async () => { h.result.current.savePosition(187, 464); await h.result.current.savePositionImmediate(187, 464); });
    h.rerender({ userId: "learner", lessonId: "lesson", authority: { ...a.value } });
    expect(h.result.current.savedPosition).toBe(30); expect(api.save).not.toHaveBeenCalled(); h.unmount();
  });
  it("ignores non-finite and negative positions or durations", async () => {
    const a = authority(); const h = await mount(a.value);
    for (const [position, duration] of [[NaN, 464], [187, Infinity], [-1, 464], [187, -1]]) {
      await act(async () => { h.result.current.savePosition(position, duration); await h.result.current.savePositionImmediate(position, duration); });
    }
    h.rerender({ userId: "learner", lessonId: "lesson", authority: { ...a.value } });
    expect(h.result.current.savedPosition).toBe(30); expect(api.save).not.toHaveBeenCalled(); h.unmount();
  });
});
