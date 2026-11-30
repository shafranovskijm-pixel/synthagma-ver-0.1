import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { captureOfflineAuthRevision, isOfflineActorCurrent, subscribeOfflineAuthRevision } from "@/utils/courseCache";

export interface CoursePlaybackPosition { readonly position: number; readonly duration: number }
export interface CoursePlaybackEntry {
  read: () => CoursePlaybackPosition | null;
  save: (position: number, duration: number) => void;
}
export interface CoursePlaybackMemory {
  readonly identity: string;
  bind: (blockId: string, authoredSource: string) => CoursePlaybackEntry | null;
  clear: () => void;
}

/** View-owned playback detail only: this object cannot grant media access or save learning progress. */
export function createCoursePlaybackMemory(isCurrent: () => boolean, identity = ""): CoursePlaybackMemory {
  let valid = true;
  const entries = new Map<string, { source: string; position: CoursePlaybackPosition | null; binding: CoursePlaybackEntry }>();
  return {
    identity,
    bind(blockId, authoredSource) {
      if (!valid || !isCurrent() || !blockId || !authoredSource) return null;
      const previous = entries.get(blockId);
      if (previous?.source === authoredSource) return previous.binding;
      const entry = { source: authoredSource, position: null as CoursePlaybackPosition | null, binding: null as unknown as CoursePlaybackEntry };
      const current = () => valid && isCurrent() && entries.get(blockId) === entry;
      entry.binding = {
        read: () => current() ? entry.position : null,
        save(position, duration) {
          if (!current() || !Number.isFinite(position) || !Number.isFinite(duration) || position < 0 || duration <= 0) return;
          entry.position = { position: Math.min(position, duration), duration };
        },
      };
      entries.set(blockId, entry);
      return entry.binding;
    },
    clear() { valid = false; entries.clear(); },
  };
}

const PlaybackContext = createContext<CoursePlaybackMemory | null>(null);
export function CoursePlaybackSessionProvider({ value, children }: { value: CoursePlaybackMemory; children: ReactNode }) {
  return <PlaybackContext.Provider key={value.identity} value={value}>{children}</PlaybackContext.Provider>;
}

/** Call above media permission gates; a classification refresh is deliberately not part of identityKey. */
export function useCoursePlaybackSession(identityKey: string, actorId: string | undefined): CoursePlaybackMemory {
  const authRevision = useSyncExternalStore(subscribeOfflineAuthRevision, captureOfflineAuthRevision, captureOfflineAuthRevision);
  const mounted = useRef(true);
  const owner = useRef<{ key: string; memory: CoursePlaybackMemory } | null>(null);
  const key = JSON.stringify([identityKey, actorId, authRevision]);
  if (!owner.current || owner.current.key !== key) {
    owner.current?.memory.clear();
    const next = { key, memory: null as unknown as CoursePlaybackMemory };
    next.memory = createCoursePlaybackMemory(() => mounted.current && owner.current === next && !!actorId && isOfflineActorCurrent(actorId, authRevision), key);
    owner.current = next;
  }
  useEffect(() => {
    mounted.current = true;
    // No global owner survives unmount; stale callbacks fail immediately.
    // Do not permanently invalidate the ref during React StrictMode effect replay.
    return () => { mounted.current = false; };
  }, []);
  return owner.current.memory;
}

/** No provider outside the learner view means ordinary editor previews keep their existing behavior. */
export function useCourseVideoPlayback(blockId: string | undefined, authoredSource: string) {
  const memory = useContext(PlaybackContext);
  const binding = blockId ? memory?.bind(blockId, authoredSource) : null;
  const snapshot = binding?.read();
  return binding ? { savedPosition: snapshot?.position ?? 0, onSavePosition: binding.save } : {};
}
