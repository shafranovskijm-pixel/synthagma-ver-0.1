import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHookWithQueryClient as renderHook } from "@/test/renderHookWithQueryClient";
import { bridgeIds, learnerFixture } from "@/lib/__tests__/managedRtnCourseFixtures";
import type { ManagedRtnLearnerMetadata } from "@/types/rtn-course-bridge";
import { useManagedRtnCourseBridge } from "../useManagedRtnCourseBridge";

const api = vi.hoisted(() => ({ learner: vi.fn(), management: vi.fn() }));
vi.mock("@/api/rtn-course-bridge", () => ({ getManagedRtnCourseUnit: api.learner, getManagedRtnCourseManagement: api.management }));

function input() {
  return {
    actorId: bridgeIds.actor, actorRole: "student", courseId: bridgeIds.course, organizationId: bridgeIds.org,
    enrollmentId: bridgeIds.enrollment, epoch: "1", ordinaryReady: true, offline: false,
    preview: false, libraryOpen: false, viewGeneration: 1, routeKey: "/course/managed",
    lessonId: bridgeIds.lesson, lessonType: "test", isCurrent: () => true, refreshProgress: vi.fn().mockResolvedValue(undefined),
  };
}
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => { vi.resetAllMocks(); api.learner.mockResolvedValue(learnerFixture()); });
afterEach(cleanup);

describe("actual managed bridge query and read fence", () => {
  it("keeps ordinary organizations outside discovery without calling managed APIs", () => {
    const props = { ...input(), organizationId: "ordinary-organization" };
    const hook = renderHook(() => useManagedRtnCourseBridge(props));
    expect(hook.result.current.discovery).toBe(false);
    expect(hook.result.current.blockOrdinaryTest).toBe(false);
    expect(hook.result.current.unit).toBeNull();
    expect(api.learner).not.toHaveBeenCalled(); expect(api.management).not.toHaveBeenCalled();
  });

  it("holds an unresolved target until the server positively confirms it is unconfigured", async () => {
    const response = pending<ManagedRtnLearnerMetadata>(); api.learner.mockReturnValue(response.promise);
    const hook = renderHook(() => useManagedRtnCourseBridge(input()));
    await waitFor(() => expect(api.learner).toHaveBeenCalledTimes(1));
    expect(hook.result.current.blockOrdinaryTest).toBe(true); expect(hook.result.current.canReadTraining()).toBe(false);
    const unconfigured = { ...learnerFixture(), configured: false, replacement_required: false, test_lesson_id: null, unit: null };
    await act(async () => { response.resolve(unconfigured); });
    await waitFor(() => expect(hook.result.current.resolved).toBe(true));
    expect(hook.result.current.blockOrdinaryTest).toBe(false); expect(hook.result.current.unit).toBeNull();
  });

  it("does not fall back to the ordinary test when configured but no release is available", async () => {
    api.learner.mockResolvedValue({ ...learnerFixture(), service_enabled: false, unit: null });
    const hook = renderHook(() => useManagedRtnCourseBridge(input()));
    await waitFor(() => expect(hook.result.current.resolved).toBe(true));
    expect(hook.result.current.blockOrdinaryTest).toBe(true); expect(hook.result.current.canReadTraining()).toBe(false);
  });

  it.each(["entitlement_denied", "course_unpublished"] as const)("hides cached training during refresh and after %s", async state => {
    const hook = renderHook(() => useManagedRtnCourseBridge(input()));
    await waitFor(() => expect(hook.result.current.canReadTraining()).toBe(true));
    const oldReadFence = hook.result.current.canReadTraining;
    const response = pending<ManagedRtnLearnerMetadata>(); api.learner.mockReturnValue(response.promise);
    let refresh!: Promise<void>;
    act(() => { refresh = hook.result.current.refetch(); });
    await waitFor(() => expect(api.learner).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(oldReadFence()).toBe(false));
    const denied = learnerFixture(); denied.unit!.state = state; denied.unit!.can_start = false;
    if (state === "course_unpublished") denied.course_published = false;
    await act(async () => { response.resolve(denied); await refresh; });
    await waitFor(() => expect(hook.result.current.unit?.state).toBe(state));
    expect(hook.result.current.canReadTraining()).toBe(false); expect(oldReadFence()).toBe(false);
    expect(hook.result.current.blockOrdinaryTest).toBe(true);
  });

  it("hides a previously readable cached response after a failed refresh", async () => {
    const hook = renderHook(() => useManagedRtnCourseBridge(input()));
    await waitFor(() => expect(hook.result.current.canReadTraining()).toBe(true));
    const oldReadFence = hook.result.current.canReadTraining;
    api.learner.mockRejectedValue(new Error("Synthetic access recheck failed"));
    await act(async () => { await hook.result.current.refetch(); });
    await waitFor(() => expect(hook.result.current.error).toBeInstanceOf(Error));
    expect(hook.result.current.unit).toBeNull(); expect(hook.result.current.passport).toBeNull();
    expect(oldReadFence()).toBe(false); expect(hook.result.current.blockOrdinaryTest).toBe(true);
  });

  it("does not expose a deferred A response after an A to B to A context change", async () => {
    const oldA = pending<ManagedRtnLearnerMetadata>(), b = pending<ManagedRtnLearnerMetadata>(), freshA = pending<ManagedRtnLearnerMetadata>();
    api.learner.mockReturnValueOnce(oldA.promise).mockReturnValueOnce(b.promise).mockReturnValueOnce(freshA.promise);
    const initial = input();
    const hook = renderHook(props => useManagedRtnCourseBridge(props), { initialProps: initial });
    await waitFor(() => expect(api.learner).toHaveBeenCalledTimes(1));
    const oldIsCurrent = hook.result.current.isCurrent;
    hook.rerender({ ...initial, actorId: "another-actor" });
    await waitFor(() => expect(api.learner).toHaveBeenCalledTimes(2));
    hook.rerender(initial);
    await waitFor(() => expect(api.learner).toHaveBeenCalledTimes(3));
    await act(async () => { oldA.resolve(learnerFixture()); b.resolve(learnerFixture()); });
    expect(oldIsCurrent()).toBe(false); expect(hook.result.current.unit).toBeNull();
    expect(hook.result.current.resolved).toBe(false); expect(hook.result.current.blockOrdinaryTest).toBe(true);
    await act(async () => { freshA.resolve(learnerFixture()); });
    await waitFor(() => expect(hook.result.current.canReadTraining()).toBe(true));
  });

  it.each(["offline", "libraryOpen"] as const)("invalidates the previous read context when %s becomes true", async field => {
    const initial = input();
    const hook = renderHook(props => useManagedRtnCourseBridge(props), { initialProps: initial });
    await waitFor(() => expect(hook.result.current.canReadTraining()).toBe(true));
    const oldReadFence = hook.result.current.canReadTraining;
    hook.rerender({ ...initial, [field]: true });
    expect(oldReadFence()).toBe(false); expect(hook.result.current.unit).toBeNull();
    expect(hook.result.current.blockOrdinaryTest).toBe(true); expect(api.learner).toHaveBeenCalledTimes(1);
  });

  it("creates a fresh query cache for a separately mounted learner", async () => {
    const first = renderHook(() => useManagedRtnCourseBridge(input()));
    await waitFor(() => expect(first.result.current.canReadTraining()).toBe(true)); first.unmount();
    api.learner.mockReturnValue(pending<ManagedRtnLearnerMetadata>().promise);
    const second = renderHook(() => useManagedRtnCourseBridge(input()));
    await waitFor(() => expect(api.learner).toHaveBeenCalledTimes(2));
    expect(second.result.current.unit).toBeNull(); expect(second.result.current.canReadTraining()).toBe(false);
    expect(second.result.current.blockOrdinaryTest).toBe(true);
  });
});
