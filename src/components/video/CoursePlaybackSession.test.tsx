import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCoursePlaybackMemory, CoursePlaybackSessionProvider, useCoursePlaybackSession } from "./CoursePlaybackSession";
import { VideoPreviewInline } from "@/components/course-builder/VideoPreviewInline";
import { CourseVideoPlayer } from "./CourseVideoPlayer";
import { observeOfflineAccess, setOfflineAuthActor } from "@/utils/courseCache";

const provider = vi.hoisted(() => ({ players: [] as any[], create: vi.fn(), load: vi.fn() }));
vi.mock("./kinescopeApi", () => ({ loadKinescopeApi: provider.load, isKinescopePlayGestureDenial: () => false }));
vi.mock("./kinescopeAutoRecovery", () => ({ isKinescopeHandshakeTimeout: () => false, recoverKinescopeConnection: vi.fn() }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));


// Keep provider, parser and presentation adapters explicit, so these lifecycle
// regressions run against the same contract in the full repository and in isolation.
vi.mock("./VideoControls", () => ({ VideoControls: (p: any) => <div data-testid="transport" data-playing={String(p.playing)} data-time={p.time} data-duration={p.duration}><button onClick={p.onTogglePlay}>Toggle play</button></div> }));
vi.mock("@/components/ui/SigmaSpinner", () => ({ SigmaSpinner: () => <span>spinner</span> }));
vi.mock("@/components/course-builder/LazyMediaPreview", () => ({ LazyMediaPreview: (p: any) => <>{p.children}</> }));
vi.mock("@/mobile/NativeWebMaterial", () => ({ NativeWebMaterial: (p: any) => <p>{p.label}</p> }));
vi.mock("@/mobile/nativeLearnerScope", () => ({ nativeInlineVideoAllowed: () => true }));
vi.mock("@/utils/proxyFetch", () => ({ proxiedAssetUrl: (source: string) => source }));
vi.mock("@/utils/courseBuilderHelpers", () => ({
  getKinescopeVideoId: (source: string) => source.startsWith("kinescope:") ? source.slice(10) : null,
  getKinescopeEmbedUrl: (id: string) => "https://kinescope.io/embed/" + id,
  isDirectVideoFileUrl: (source: string) => /\.(mp4|webm)(?:[?#]|$)/i.test(source),
  isMpegTsOrHlsUrl: () => false, isIframeEmbed: (source: string) => /<iframe/i.test(source), getVideoEmbedUrl: () => null,
}));

function player() {
  const listeners = new Map<string, Set<(event: any) => void>>();
  const result = { Events: Object.fromEntries(["Loaded", "DurationChange", "TimeUpdate", "Play", "Playing", "Pause", "Ended", "Waiting", "Error", "VolumeChange", "PlaybackRateChange"].map(s => [s, s])),
    on: vi.fn((name: string, fn: (event: any) => void) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name)!.add(fn); }),
    off: vi.fn((name: string, fn: (event: any) => void) => listeners.get(name)?.delete(fn)),
    emit: (name: string, data: any = {}) => listeners.get(name)?.forEach(fn => fn({ data })),
    seekTo: vi.fn(async (_time: number) => {}), getDuration: vi.fn(async () => 0), getCurrentTime: vi.fn(async () => 0),
    play: vi.fn(async () => {}), pause: vi.fn(async () => {}), destroy: vi.fn(async () => {}),
    setVolume: vi.fn(async () => {}), setPlaybackRate: vi.fn(async () => {}), mute: vi.fn(async () => {}), unmute: vi.fn(async () => {}),
  };
  return result;
}
const firstSource = "kinescope:6d656a2e-eeda-4f27-9847-7b22317e9b44";
function View({ allowed = true, identity = "current-view", source = firstSource }: { allowed?: boolean; identity?: string; source?: string }) {
  const memory = useCoursePlaybackSession(identity, "actor");
  return <CoursePlaybackSessionProvider value={memory}>{allowed ? <VideoPreviewInline content={source} playbackKey="main-block" eager /> : <p>Media held pending access check</p>}</CoursePlaybackSessionProvider>;
}
const nextPlayer = async (index: number) => { await waitFor(() => expect(provider.players.length).toBeGreaterThan(index)); await act(async () => { await Promise.resolve(); }); return provider.players[index]; };
const emit = (p: ReturnType<typeof player>, event: string, data: any = {}) => act(() => p.emit(event, data));
beforeEach(() => {
  vi.clearAllMocks(); provider.players.length = 0;
  provider.create.mockImplementation(async () => { const p = player(); provider.players.push(p); return p; });
  provider.load.mockResolvedValue({ create: provider.create });
  setOfflineAuthActor(null); setOfflineAuthActor("actor");
});
afterEach(() => cleanup());

describe("view-scoped TEXT video memory", () => {
  it("keeps two blocks using the same source independent", () => {
    const memory = createCoursePlaybackMemory(() => true);
    const a = memory.bind("a", firstSource)!; const b = memory.bind("b", firstSource)!;
    a.save(187, 464); b.save(42, 464);
    expect(a.read()?.position).toBe(187); expect(b.read()?.position).toBe(42);
  });
  it("clears the old source and rejects its delayed callback even when the old source returns later", () => {
    const memory = createCoursePlaybackMemory(() => true);
    const old = memory.bind("a", firstSource)!; old.save(187, 464);
    const replacement = memory.bind("a", "kinescope:different")!; old.save(300, 464);
    expect(replacement.read()).toBeNull(); expect(old.read()).toBeNull();
    expect(memory.bind("a", firstSource)!.read()).toBeNull();
  });
  it("accepts only finite valid playback and bounds a near-end snapshot", () => {
    const binding = createCoursePlaybackMemory(() => true).bind("a", firstSource)!;
    binding.save(187, 464);
    for (const [position, duration] of [[NaN, 464], [3, Infinity], [-1, 464], [0, 0], [3, -1]]) binding.save(position, duration);
    expect(binding.read()).toEqual({ position: 187, duration: 464 });
    binding.save(465, 464); expect(binding.read()).toEqual({ position: 464, duration: 464 });
  });
  it("immediately denies reads and stale writes when its owner is no longer current", () => {
    let current = true; const memory = createCoursePlaybackMemory(() => current); const old = memory.bind("a", firstSource)!;
    old.save(187, 464); current = false; old.save(300, 464);
    expect(old.read()).toBeNull(); expect(memory.bind("a", firstSource)).toBeNull();
  });
  it.each(["actor/effective", "course/tenant", "lesson", "enrollment", "reset-epoch", "offline/preview/generation"])("forgets playback on a changed %s identity", part => {
    const h = renderHook(({ identity }) => useCoursePlaybackSession(identity, "actor"), { initialProps: { identity: "old-" + part } });
    const old = h.result.current.bind("a", firstSource)!; old.save(187, 464);
    h.rerender({ identity: "new-" + part }); old.save(300, 464);
    expect(old.read()).toBeNull(); expect(h.result.current.bind("a", firstSource)!.read()).toBeNull(); h.unmount();
  });
  it("fences an observed access/auth revision synchronously", () => {
    const h = renderHook(() => useCoursePlaybackSession("view", "actor"));
    const old = h.result.current.bind("a", firstSource)!; old.save(187, 464);
    act(() => { observeOfflineAccess("actor", "new-access"); old.save(300, 464); expect(old.read()).toBeNull(); });
    expect(h.result.current.bind("a", firstSource)!.read()).toBeNull(); h.unmount();
  });
  it("rejects retained callbacks after the learning view unmounts", () => {
    const h = renderHook(() => useCoursePlaybackSession("view", "actor"));
    const old = h.result.current.bind("a", firstSource)!; old.save(187, 464); h.unmount(); old.save(300, 464);
    expect(old.read()).toBeNull();
  });
  it("continues to work after StrictMode effect replay", () => {
    const h = renderHook(() => useCoursePlaybackSession("view", "actor"), { wrapper: StrictMode });
    const binding = h.result.current.bind("a", firstSource)!; binding.save(187, 464);
    expect(binding.read()?.position).toBe(187); h.unmount();
  });
});

describe("actual preview/player remount contract", () => {
  it("restores a paused TEXT Kinescope block after mandatory gate unmount, ignoring pre-metadata zero", async () => {
    const view = render(<View />); const original = await nextPlayer(0);
    emit(original, "Loaded", { duration: 464 }); emit(original, "TimeUpdate", { currentTime: 187 }); emit(original, "Pause");
    view.rerender(<View allowed={false} />);
    expect(screen.getByText("Media held pending access check")).toBeInTheDocument(); expect(document.querySelector("iframe")).toBeNull();
    view.rerender(<View />); const restored = await nextPlayer(1);
    expect(provider.create.mock.calls[0][1].behavior.preload).toBe("none");
    expect(provider.create.mock.calls[1][1].behavior.preload).toBe("metadata");
    emit(restored, "TimeUpdate", { currentTime: 0 }); emit(restored, "Loaded", { duration: 464 });
    expect(restored.seekTo).toHaveBeenCalledWith(187); expect(restored.play).not.toHaveBeenCalled();
    expect(screen.getByTestId("transport")).toHaveAttribute("data-playing", "false");
    expect(screen.getByTestId("transport")).toHaveAttribute("data-time", "187");
  });
  it("does not overwrite remembered position with a provider zero while the restore seek is pending", async () => {
    const view = render(<View />); const original = await nextPlayer(0);
    emit(original, "Loaded", { duration: 464 }); emit(original, "TimeUpdate", { currentTime: 187 });
    view.rerender(<View allowed={false} />); view.rerender(<View />); const restored = await nextPlayer(1);
    emit(restored, "Loaded", { duration: 464 }); emit(restored, "TimeUpdate", { currentTime: 0 });
    view.rerender(<View allowed={false} />); view.rerender(<View />); const again = await nextPlayer(2);
    emit(again, "Loaded", { duration: 464 }); expect(again.seekTo).toHaveBeenCalledWith(187);
  });
  it("never makes an iframe while the current media gate remains held", async () => {
    const view = render(<View allowed={false} />);
    await act(async () => { await Promise.resolve(); });
    expect(provider.create).not.toHaveBeenCalled(); expect(document.querySelector("iframe")).toBeNull();
    view.rerender(<View allowed={false} identity="new-view" />); expect(provider.create).not.toHaveBeenCalled();
  });
  it("remounts a changed view identity without lending the previous player position", async () => {
    const view = render(<View />); const old = await nextPlayer(0); emit(old, "Loaded", { duration: 464 }); emit(old, "TimeUpdate", { currentTime: 187 });
    view.rerender(<View identity="next-lesson-or-run" />); const next = await nextPlayer(1); emit(next, "Loaded", { duration: 464 });
    expect(next.seekTo).not.toHaveBeenCalled(); expect(next.play).not.toHaveBeenCalled();
  });
  it("does not restore the prior source into a replacement authored video", async () => {
    const view = render(<View />); const old = await nextPlayer(0); emit(old, "Loaded", { duration: 464 }); emit(old, "TimeUpdate", { currentTime: 187 });
    view.rerender(<View source="kinescope:292eb2f8-263b-494e-bbce-c1f687a565aa" />); const next = await nextPlayer(1); emit(next, "Loaded", { duration: 300 });
    expect(next.seekTo).not.toHaveBeenCalled(); expect(next.play).not.toHaveBeenCalled();
  });
  it("restores a paused near-end snapshot inside metadata bounds rather than reopening at zero", async () => {
    render(<CourseVideoPlayer src="https://kinescope.io/embed/near-end" kinescope savedPosition={464} />); const p = await nextPlayer(0);
    emit(p, "Loaded", { duration: 464 });
    expect(p.seekTo).toHaveBeenCalledTimes(1); expect(p.seekTo.mock.calls[0][0]).toBeGreaterThan(463); expect(p.seekTo.mock.calls[0][0]).toBeLessThan(464);
    expect(p.play).not.toHaveBeenCalled();
  });
  it("does not turn a restoration event into a new completion or save", async () => {
    const complete = vi.fn(), save = vi.fn();
    render(<CourseVideoPlayer src="https://kinescope.io/embed/restore" kinescope savedPosition={187} onVideoComplete={complete} onSavePosition={save} />);
    const p = await nextPlayer(0); emit(p, "Loaded", { duration: 200 }); emit(p, "TimeUpdate", { currentTime: 187 });
    expect(complete).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(p.play).not.toHaveBeenCalled();
  });
});


describe("native restoration and no-seek guard", () => {
  it("retains a direct-video TEXT block across the same mandatory gate remount without autoplay", () => {
    const source = "https://media.example.test/lesson.mp4";
    const view = render(<View source={source} />);
    let video = document.querySelector("video")!;
    Object.defineProperty(video, "duration", { configurable: true, value: 464 });
    fireEvent.loadedMetadata(video); video.currentTime = 187; fireEvent.timeUpdate(video); fireEvent.pause(video);
    view.rerender(<View allowed={false} source={source} />); expect(document.querySelector("video")).toBeNull();
    view.rerender(<View source={source} />); video = document.querySelector("video")!;
    expect(video.preload).toBe("metadata");
    Object.defineProperty(video, "duration", { configurable: true, value: 464 });
    fireEvent.timeUpdate(video); fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(187); expect(video.paused).toBe(true);
    expect(screen.getByTestId("transport")).toHaveAttribute("data-playing", "false");
  });
  it("restores an allowed prior native position while still rejecting forward seeking in a no-seek lesson", () => {
    render(<CourseVideoPlayer src="https://media.example.test/no-seek.mp4" allowSeek={false} savedPosition={30} />);
    const video = document.querySelector("video")!;
    Object.defineProperty(video, "duration", { configurable: true, value: 464 });
    fireEvent.loadedMetadata(video); expect(video.currentTime).toBe(30);
    video.currentTime = 200; fireEvent.seeking(video); expect(video.currentTime).toBe(30);
    expect(video.paused).toBe(true);
  });
});


describe("coarse provider restoration confirmation", () => {
  it("accepts a valid later time update without getting stuck waiting for an exact seek timestamp", async () => {
    const save = vi.fn(), complete = vi.fn();
    render(<CourseVideoPlayer src="https://kinescope.io/embed/coarse" kinescope savedPosition={187} onSavePosition={save} onVideoComplete={complete} />);
    const p = await nextPlayer(0); emit(p, "Loaded", { duration: 464 }); emit(p, "Playing"); emit(p, "TimeUpdate", { currentTime: 190 });
    expect(screen.getByTestId("transport")).toHaveAttribute("data-time", "190");
    expect(save).toHaveBeenLastCalledWith(190, 464); expect(complete).not.toHaveBeenCalled();
    emit(p, "TimeUpdate", { currentTime: 191 }); expect(save).toHaveBeenLastCalledWith(191, 464);
  });
});


describe("paused restoration never grants viewing credit", () => {
  it.each(["coarse-first", "exact-first"])("holds near-end %s acknowledgements and duplicate paused ticks until real playback resumes", async order => {
    const save = vi.fn(), complete = vi.fn(), progress = vi.fn();
    render(<CourseVideoPlayer src="https://kinescope.io/embed/paused-near-end" kinescope savedPosition={95}
      onSavePosition={save} onVideoComplete={complete} onProgressChange={progress} />);
    const p = await nextPlayer(0); emit(p, "Loaded", { duration: 100 });
    if (order === "exact-first") emit(p, "TimeUpdate", { currentTime: 95 });
    emit(p, "TimeUpdate", { currentTime: 96 }); emit(p, "TimeUpdate", { currentTime: 95 });
    emit(p, "TimeUpdate", { currentTime: 96 }); emit(p, "TimeUpdate", { currentTime: 96 });
    emit(p, "TimeUpdate", { currentTime: 0 });
    expect(screen.getByTestId("transport")).toHaveAttribute("data-time", "96");
    expect(screen.getByTestId("transport")).toHaveAttribute("data-playing", "false");
    expect(save).not.toHaveBeenCalled(); expect(complete).not.toHaveBeenCalled(); expect(progress).not.toHaveBeenCalled();
    expect(p.play).not.toHaveBeenCalled();
    emit(p, "Playing"); emit(p, "TimeUpdate", { currentTime: 97 });
    expect(save).toHaveBeenLastCalledWith(97, 100); expect(progress).toHaveBeenLastCalledWith(97);
    expect(complete).toHaveBeenCalledOnce();
  });
});
