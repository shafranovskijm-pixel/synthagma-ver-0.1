/** Private, browser-local notes. The caller supplies a verified enrolment scope. */
export const ATLAS_NOTE_LIMIT = 18_000;

export type AtlasNote =
  | { status: "ready"; raw: string | null; text: string; savedAt: number | null }
  | { status: "unavailable" | "invalid" };

type WriteStatus = "saved" | "conflict" | "locked" | "invalid" | "unavailable" | "full";

export function atlasNoteKey(scope: string, lessonId: string) {
  // The scope is opaque. Two different (scope, lesson) pairs must never share a key.
  if (!scope?.trim() || !lessonId?.trim()) throw new Error("Missing notebook scope");
  return "atlas.note.v1." + JSON.stringify([scope, lessonId]);
}

export function readAtlasNote(scope: string, lessonId: string): AtlasNote {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(atlasNoteKey(scope, lessonId));
  } catch {
    return { status: "unavailable" };
  }
  if (raw === null) return { status: "ready", raw, text: "", savedAt: null };
  try {
    const data = JSON.parse(raw);
    if (data?.version === 1 && data.scope === scope && data.lessonId === lessonId &&
        typeof data.text === "string" && data.text.trim() && data.text.length <= ATLAS_NOTE_LIMIT &&
        Number.isSafeInteger(data.savedAt) && data.savedAt > 0 && Number.isFinite(new Date(data.savedAt).getTime())) {
      return { status: "ready", raw, text: data.text, savedAt: data.savedAt };
    }
  } catch {
    // Never treat an unreadable or foreign record as a blank one.
  }
  return { status: "invalid" };
}

export async function writeAtlasNote(
  scope: string, lessonId: string, expected: string | null, text: string | null,
  stillOpen: () => boolean,
): Promise<WriteStatus> {
  if (text === null ? expected === null : !text.trim() || text.length > ATLAS_NOTE_LIMIT) return "invalid";
  try {
    const key = atlasNoteKey(scope, lessonId);
    const commit = (): WriteStatus => {
      // The lesson can lock or the enrolment can change while we wait for another tab.
      if (!stillOpen()) return "locked";
      const before = readAtlasNote(scope, lessonId);
      if (before.status !== "ready") return before.status;
      if (before.raw !== expected) return "conflict";
      const next = text === null ? null : JSON.stringify({ version: 1, scope, lessonId, text, savedAt: Date.now() });
      if (next === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, next);
      return window.localStorage.getItem(key) === next ? "saved" : "conflict";
    };
    // On older browsers we still check the value immediately before and after the write.
    return navigator.locks?.request ? await navigator.locks.request(key, commit) : commit();
  } catch (error) {
    return error instanceof DOMException && error.name === "QuotaExceededError" ? "full" : "unavailable";
  }
}
