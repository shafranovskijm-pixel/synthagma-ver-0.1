import { useEffect, useMemo, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { isExercise, restoreDrill, type DrillState } from "./drillState";
import type { Workbook } from "./practiceWorkbook";
import { readCourseMaterial, transientMaterialFailure } from "./readCourseMaterial";

export type PracticeSyncScope = Readonly<{
  userId: string; organizationId: string; courseId: string;
  enrollmentId: string; epoch: string; sha256: string;
}>;
export type EnergyScope = Readonly<{
  userId: string; organizationId: string; assignmentId: string; bankId: string;
  releaseId: string; attemptId: string; code: string; sha256: string;
}>;
type SyncScope = PracticeSyncScope | EnergyScope;
type MarkIndex = Workbook | {kind:"energy"; code:string; total:number; cards:{number:number}[]};
type Status = "local" | "syncing" | "synced" | "offline";
type Snapshot = { state: DrillState; volatile: boolean; status: Status; readBack?: boolean; clockError?: boolean; awaitingRead?: boolean };
class ClockError extends Error {}

const validateTime = (time: number) => {
  if (time > Date.now() + 86400000) throw new ClockError("invalid_clock");
  return time >= 0;
};

// No questions, selected options, answer keys, names or assessment records.
// Each value has its own logical clock and tie-breaker. A removed bookmark is
// retained as false so that an old tab cannot resurrect it.
type Mark<T> = [number, string, T];
type Marks = {
  v: 1;
  current: Mark<number>;
  results: Record<number, Mark<boolean>>;
  saved: Record<number, Mark<boolean>>;
};

const id = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
function objectPath(s?: SyncScope) {
  if (!s) return;
  if ("attemptId" in s) {
    if (![s.userId,s.organizationId,s.assignmentId,s.bankId,s.releaseId,s.attemptId].every(x=>id.test(x))
      || !s.code || !/^[0-9a-f]{64}$/.test(s.sha256)) return;
    return [s.userId,"energy-review-v1",s.organizationId,s.assignmentId,s.bankId,s.releaseId,s.attemptId,s.sha256+".json"].join("/");
  }
  if (![s.userId, s.organizationId, s.courseId, s.enrollmentId].every(x => id.test(x))
    || !/^(0|[1-9][0-9]{0,18})$/.test(s.epoch) || !/^[0-9a-f]{64}$/.test(s.sha256)) return;
  return [s.userId, "practice-v1", s.organizationId, s.courseId, s.enrollmentId, s.epoch, s.sha256 + ".json"].join("/");
}

function seed(state?: DrillState): Marks {
  // Legacy marks have no dates. They fill gaps but cannot overwrite dated marks.
  const m: Marks = { v: 1, current: [0, "", state?.current ?? 1], results: {}, saved: {} };
  for (const [n, value] of Object.entries(state?.results ?? {})) m.results[+n] = [0, "", value];
  for (const n of state?.saved ?? []) m.saved[n] = [0, "", true];
  return m;
}

// Б.2.1 appends read-only slots after the immutable graded base. A browser
// without the supplement must retain the full profile's coordinates without
// presenting missing cards or ever accepting marks for answers on them.
function validSlot(book: MarkIndex, n: number) {
  if (!Number.isSafeInteger(n) || n < 1) return false;
  if (book.cards[n - 1]?.number === n) return true;
  return book.code === "Б.2.1" && n > book.cards.length &&
    Number.isSafeInteger(book.total) && n <= (book.total ?? 0);
}

function decode(raw: unknown, book: MarkIndex, local = false): Marks {
  const m = raw as Marks;
  // A corrected system clock can move behind valid edits in this browser.
  // Keep their timestamps and removal markers locally, but refuse to send
  // them until they pass the same clock check as incoming server data.
  const valid = (x: unknown) => Array.isArray(x) && x.length === 3 && Number.isSafeInteger(x[0])
    && (local ? x[0] >= 0 && x[0] <= 8640000000000000 : validateTime(x[0])) && typeof x[1] === "string"
    && (x[0] === 0 ? x[1] === "" : /^[a-f0-9]{16}$/.test(x[1]));
  if (m?.v !== 1 || !valid(m.current) || !validSlot(book, m.current[2])
    || (book.kind === "energy" && (m.current[0] !== 0 || m.current[2] !== 1)))
    throw Error("invalid_position");
  const clean = seed();
  clean.current = m.current;
  for (const field of ["results", "saved"] as const) {
    if (!m[field] || typeof m[field] !== "object" || Array.isArray(m[field])) throw Error("invalid_marks");
    for (const [key, x] of Object.entries(m[field])) {
      const card = book.cards[+key - 1];
      if (!validSlot(book, +key) || String(+key) !== key || !valid(x) || typeof x[2] !== "boolean"
        || (field === "results" && (!card || !isExercise(card)))) throw Error("invalid_mark");
      clean[field][+key] = x;
    }
  }
  return clean;
}

function project(m: Marks, visible = Infinity): DrillState {
  const state: DrillState = { current: m.current[2] <= visible ? m.current[2] : 1, results: {}, saved: [] };
  for (const [key, value] of Object.entries(m.results)) state.results[+key] = value[2];
  for (const [key, value] of Object.entries(m.saved)) if (value[2] && +key <= visible) state.saved.push(+key);
  return state;
}

function latest<T extends boolean | number>(a: Mark<T> | undefined, b: Mark<T>): Mark<T> {
  if (!a) return b;
  if (a[0] !== b[0]) return a[0] > b[0] ? a : b;
  if (a[1] !== b[1]) return a[1] > b[1] ? a : b;
  return a[2] > b[2] ? a : b;
}

function merge(a: Marks, b: Marks): Marks {
  const m: Marks = { v: 1, current: latest(a.current, b.current), results: {...a.results}, saved: {...a.saved} };
  for (const field of ["results", "saved"] as const) {
    for (const [key, value] of Object.entries(b[field])) m[field][+key] = latest(m[field][+key], value);
  }
  return m;
}

// A foreground edit is an operation on the server snapshot we just read.
// A fast clock on another device must not silently undo that operation.
// Never give this priority to passive loads, storage events or old offline data.
function applyFreshEdits(local: Marks, remote: Marks, edits: Set<string>) {
  const next = merge(local, remote);
  if (!edits.size) return next;
  function apply<T extends number | boolean>(mine: Mark<T>, merged: Mark<T>): Mark<T> {
    if (!edits.has(mine[1]) || mine[2] === merged[2]) return merged;
    validateTime(merged[0] + 1);
    return [merged[0] + 1, mine[1], mine[2]];
  }
  next.current = apply(local.current, next.current);
  for (const field of ["results", "saved"] as const) {
    for (const [key, mark] of Object.entries(local[field])) next[field][+key] = apply(mark, next[field][+key]);
  }
  return next;
}

async function missing(error: unknown) {
  const e = error as { status?: number; statusCode?: string; originalError?: Response };
  if (e.status === 404 || e.statusCode === "404" || e.originalError?.status === 404) return true;
  // storage-js wraps failed blob requests as StorageUnknownError(Response).
  if (e.originalError?.status !== 400) return false;
  const body = await e.originalError.clone().json();
  return String(body?.statusCode) === "404" || body?.error === "NoSuchKey";
}

async function openOwnMarks(scope: SyncScope) {
  const {supabase} = await import("@/integrations/supabase/client");
  const session = async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data.session?.user.id !== scope.userId || !data.session.access_token) throw Error("session_changed");
    return data.session.access_token;
  };
  const token = await session();
  const headers = {Authorization: "Bearer " + token};
  const check = async () => { if (await session() !== token) throw Error("session_changed"); };
  if ("attemptId" in scope) {
    // Standalone energy reviews use assignments, not course enrollments. Check
    // the signed-in learner's current workspace before accessing any replica.
    const {getRtnStudentWorkspace} = await import("@/api/rostechnadzor");
    await check();
    const [actor, workspace] = await Promise.all([supabase.auth.getUser(token), getRtnStudentWorkspace()]);
    await check();
    if (actor.error || actor.data.user?.id !== scope.userId || !workspace.access.allowed ||
        !workspace.assignments.some(row=>row.id === scope.assignmentId && row.assignment_id === scope.assignmentId
          && row.organization_id === scope.organizationId && row.bank_id === scope.bankId && row.code === scope.code
          && row.status === "completed" && row.last_attempt_id === scope.attemptId && row.access_allowed === true
          && !row.managed_course?.integration_ready)) throw Error("unconfirmed_review");
    return {bucket: supabase.storage.from("student-documents"), headers, check};
  }
  const [actor, enrollment] = await Promise.all([
    supabase.auth.getUser(token),
    supabase.from("enrollments").select("id,user_id,course_id,status,expires_at,learning_progress_epoch,courses!inner(organization_id)")
      .eq("id", scope.enrollmentId).eq("user_id", scope.userId).eq("course_id", scope.courseId)
      .eq("courses.organization_id", scope.organizationId).setHeader("Authorization", headers.Authorization).maybeSingle(),
  ]);
  const row = enrollment.data;
  if (actor.error) throw actor.error;
  if (enrollment.error) throw enrollment.error;
  if (actor.data.user?.id !== scope.userId || !row || row.id !== scope.enrollmentId
    || row.user_id !== scope.userId || row.course_id !== scope.courseId || row.courses?.organization_id !== scope.organizationId
    || String(row.learning_progress_epoch) !== scope.epoch || (typeof row.learning_progress_epoch === "number" && !Number.isSafeInteger(row.learning_progress_epoch))
    || (row.status !== "completed" && (row.status !== "active" || (row.expires_at && !(Date.parse(row.expires_at) >= Date.now())))))
    throw Error("unconfirmed_enrollment");
  await check();
  return {bucket: supabase.storage.from("student-documents"), headers, check};
}

// Serialize overlapping unmount/reopen and delayed reads for this exact object.
const pending = new Map<string, Promise<void>>();
const encode = (m: Marks) => JSON.stringify(m);
const randomId = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), n => n.toString(16).padStart(2, "0")).join("");

// Never upsert the shared v1 object: concurrent phones can read the same version,
// change different fields and both receive a successful response to a lost write.
// Each browser writes a separate, bounded snapshot in this enrollment + epoch +
// edition only. Tabs can use the same slot only while holding the same Web Lock.
// Take the slot out of circulation BEFORE sending. A timeout (or a tab closing)
// can leave a write running on the server. Only an acknowledged write may reuse
// the slot. Old files always stay readable and are merged by readReplicas.
const tabSlots = new Map<string, string>();
function takeWriterSlot(path: string, locked: boolean) {
  if (locked) {
    try {
      const key = "practice.writer:" + path;
      const existing = localStorage.getItem(key);
      const id = existing && /^[a-f0-9]{32}$/.test(existing) ? existing : tabSlots.get(path) ?? randomId(16);
      if (existing) localStorage.removeItem(key);
      tabSlots.delete(path);
      return {id, confirm() {
        try { localStorage.setItem(key, id); }
        catch { tabSlots.set(path, id); }
      }};
    } catch { /* No persistent storage. Use an isolated slot in this tab. */ }
  }
  const id = tabSlots.get(path) ?? randomId(16);
  tabSlots.delete(path);
  return {id, confirm() { tabSlots.set(path, id); }};
}

type OwnBucket = Awaited<ReturnType<typeof openOwnMarks>>["bucket"];

// Practice slots have canonical lower-case names. Use the exact folder prefix
// rather than a case-insensitive search. Never mix pages from the two APIs.
async function singleReplicaPage(bucket: OwnBucket, folder: string, limit: number,
  check: () => Promise<void>, active: () => boolean) {
  if (typeof bucket.listV2 !== "function") return;
  const prefix = folder + "/";
  const {data, error} = await readCourseMaterial(async () => {
    await check();
    return bucket.listV2({prefix, limit, with_delimiter:true, sortBy:{column:"name",order:"asc"}});
  }, active);
  await check();
  if (error) {
    const cause = error as {status?:number; code?:string; statusCode?:string};
    if (cause.status === 404 || ((cause.status === 400 || !cause.status)
      && (cause.code === "FeatureNotEnabled" || cause.statusCode === "FeatureNotEnabled"))) return;
    throw error;
  }
  if (!data || !Array.isArray(data.objects) || data.objects.length > limit ||
      !Array.isArray(data.folders) || data.folders.length || typeof data.hasNext !== "boolean")
    throw Error("invalid_replica_list");
  const seen = new Set<string>();
  const entries = data.objects.map(row => {
    if (typeof row?.name !== "string" || !row.name.startsWith(prefix)) throw Error("invalid_replica");
    const name = row.name.slice(prefix.length);
    if (!/^[a-f0-9]{32}\.json$/.test(name) || seen.has(name)) throw Error("invalid_replica");
    seen.add(name);
    return {name, updated_at:row.updated_at};
  });
  if (!data.hasNext) return entries;
}

async function readReplicas(bucket: OwnBucket, folder: string, check: () => Promise<void>,
  active: () => boolean, book: MarkIndex, base: Marks, fresh: boolean) {
  const names = new Set<string>();
  const versions = new Map<string, number>();
  const limit = 100;
  const complete = book.kind === "energy" ? undefined : await singleReplicaPage(bucket, folder, limit, check, active);
  for (let offset = 0; ; offset += limit) {
    if (!active()) throw Error("inactive");
    const page = complete ? {data:complete, error:null} : await readCourseMaterial(async () => {
      await check();
      return bucket.list(folder, {limit, offset, sortBy: { column: "name", order: "asc" }});
    }, active);
    if (page.error) throw page.error;
    if (!Array.isArray(page.data) || page.data.length > limit) throw Error("invalid_replica_list");
    for (const entry of page.data) {
      if (typeof entry?.name !== "string" || !/^[a-f0-9]{32}\.json$/.test(entry.name)
        || names.has(entry.name)) throw Error("invalid_replica");
      names.add(entry.name);
      // Supabase Storage cacheNonce (Smart CDN). The object key is unchanged.
      // Only a numeric revision from the authenticated listing goes in the URL.
      const version = typeof entry.updated_at === "string" ? Date.parse(entry.updated_at) : NaN;
      if (Number.isSafeInteger(version) && version > 0) versions.set(entry.name, version);
    }
    if (complete || page.data.length < limit) break;
    if (!active()) throw Error("inactive");
  }
  let remote = base;
  for (const name of names) {
    if (!active()) throw Error("inactive");
    const part = await readCourseMaterial(async () => {
      await check();
      const version = versions.get(name);
      // Another device can receive an older updated_at even after a successful
      // write. On entry, return or manual refresh, read the known slot under
      // a unique cache key. Routine edits keep the cheaper versioned request.
      const query = fresh ? "?cacheNonce=read-" + randomId(8) : version ? "?cacheNonce=" + version : "";
      return bucket.download(folder + "/" + name + query);
    }, active);
    if (part.error) throw part.error;
    if (!part.data || part.data.size > 256 * 1024) throw Error("oversized_marks");
    remote = merge(remote, decode(JSON.parse(await part.data.text()), book));
  }
  return {names, remote};
}

function createStore(book: MarkIndex, key?: string, scope?: SyncScope, archive = false) {
  const path = objectPath(scope);
  const listeners = new Set<() => void>();
  const load = () => {
    if (key) {
      try {
        const raw = JSON.parse(localStorage.getItem(key) || "null");
        if (raw?._marks) return decode(raw._marks, book, true);
      } catch { /* Fall back to the original locally validated shape. */ }
    }
    return seed(book.kind === "energy" ? undefined : restoreDrill(book, key));
  };
  let marks = load();
  let snapshot: Snapshot = {state: project(marks, book.cards.length), volatile: false, status: path ? "syncing" : "local"};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let mounted = false;
  let dirty = false;
  let running: Promise<void> | undefined;
  let onlineDuringFlight = false;
  let refreshOnReturn = false;
  // Keep this only in this enrollment/edition's store. A successful upload
  // may not yet be visible in the next listing or GET.
  let acknowledged: {slot: string; payload: string} | undefined;
  const edits = new Set<string>();

  function publish(status: Status, persist = false, flags: Pick<Snapshot, "readBack" | "clockError" | "awaitingRead"> = {}) {
    let volatile = snapshot.volatile;
    if (!archive && persist && key && (book.kind !== "energy" || Object.keys(marks.saved).length > 0)) {
      try {
        marks = merge(marks, load());
        const json = JSON.stringify({...project(marks), _marks: marks});
        if (localStorage.getItem(key) !== json) localStorage.setItem(key, json);
        volatile = false;
      } catch { volatile = true; }
    }
    snapshot = {state: project(marks, book.cards.length), status, volatile, ...flags};
    listeners.forEach(listener => listener());
  }

  async function exchange(locked: boolean, fresh = false, retryCreate = true): Promise<void> {
    if (!scope || !path || (!mounted && !dirty)) return;
    const {bucket, check, headers} = await openOwnMarks(scope);
    const response = await readCourseMaterial(async () => {
      await check();
      return bucket.download(path);
    }, () => mounted || dirty);
    let base = seed();
    if (response.error) {
      if (!await missing(response.error)) throw response.error;
    } else {
      if (!response.data || response.data.size > 256 * 1024) throw Error("oversized_marks");
      base = decode(JSON.parse(await response.data.text()), book);
    }
    const folder = path.slice(0, -5) + "-devices";
    // A tab can regain focus while a normal save is already in flight.
    // Coalesce return signals up to this read, including when there are unsent edits.
    const freshReplicas = refreshOnReturn || (fresh && !dirty);
    refreshOnReturn = false;
    const replicas = await readReplicas(bucket, folder, check, () => mounted || dirty, book, base, freshReplicas);
    const names = replicas.names;
    let remote = replicas.remote;
    let found = !response.error || names.size > 0;
    await check();
    // If this read predates a return, do not write a stale union or confirm
    // it as up to date. perform() will consume the signal in the next pass.
    if ((!mounted && !dirty) || refreshOnReturn) return;
    const verifying = !dirty && acknowledged?.payload === encode(marks) ? acknowledged : undefined;
    if (verifying && encode(merge(marks, remote)) !== encode(remote)) {
      // An explicit refresh should never write the very same payload again.
      // Check just the acknowledged object once, including discovery if needed.
      const {slot} = verifying;
      let listed = names.has(slot);
      if (slot && !listed) {
        const page = await bucket.list(folder, {limit:1, search:slot});
        if (page.error) throw page.error;
        if (!Array.isArray(page.data) || page.data.length > 1 ||
            (page.data.length && page.data[0]?.name !== slot)) throw Error("invalid_replica");
        listed = page.data.length === 1;
        await check();
      }
      if (!slot || listed) {
        // A lagging list can still carry the old timestamp. This one recheck
        // must not reuse the previous response, even on a freshly opened tab.
        const target = slot ? folder + "/" + slot : path;
        const part = await bucket.download(target + "?cacheNonce=verify-" + randomId(8));
        if (part.error) {
          if (!await missing(part.error)) throw part.error;
          // A concurrent edit may allow an upload below. A listing alone
          // is never permission to replace an object we couldn't read.
          names.delete(slot);
        } else {
          if (!part.data || part.data.size > 256 * 1024) throw Error("oversized_marks");
          remote = merge(remote, decode(JSON.parse(await part.data.text()), book));
          if (slot) names.add(slot);
          found = true;
        }
        await check();
      }
      if ((!mounted && !dirty) || refreshOnReturn) return;
    }
    // Always merge into the latest local state, even for edits made during download.
    marks = applyFreshEdits(marks, remote, edits);
    // Viewing an earlier edition must never create a slot or re-upload old local data.
    if (archive) {
      publish("synced");
      return;
    }
    publish("syncing", true);
    const payload = encode(marks);
    const included = new Set(edits);
    const matchesRemote = payload === encode(remote);
    if (!matchesRemote) {
      if (verifying && !dirty) {
        // Other fields may have advanced on another device. Retain their
        // union locally and wait for confirmation, without a blind rewrite.
        acknowledged = {...verifying, payload};
        publish("synced", false, {awaitingRead:true});
        return;
      }
      // Do not send a timestamp that our own reader would reject.
      validateTime(Math.max(marks.current[0], ...Object.values(marks.results).map(m => m[0]),
        ...Object.values(marks.saved).map(m => m[0])));
      // Preserve the original path for first creation and for reading all older
      // saves. A subsequent write can only replace our own successfully read slot.
      const first = !!response.error && !names.size;
      const writer = first ? undefined : takeWriterSlot(path, locked);
      const slot = writer ? writer.id + ".json" : "";
      const upsert = !first && names.has(slot);
      const result = await bucket.upload(first ? path : folder + "/" + slot, payload, {
        contentType: "application/json", cacheControl: "0", upsert, headers,
      });
      if (result.error) {
        // Two clean profiles can observe "not found" before either first upload completes.
        // Confirm the session, re-read and merge once. Never turn an error into a blind upsert.
        const e = result.error as {status?: number; statusCode?: string; error?: string};
        if (!upsert && retryCreate && (e.status === 409 || String(e.statusCode) === "409" || e.error === "Duplicate")) {
          await check();
          return exchange(locked, false, false);
        }
        throw result.error;
      }
      await check();
      writer?.confirm();
      acknowledged = {slot, payload};
    }
    for (const tag of included) edits.delete(tag);
    dirty = encode(marks) !== payload;
    // A write acknowledgement is not an independent read of the saved marks.
    publish(dirty || refreshOnReturn ? "syncing" : "synced", false, {
      readBack: !dirty && !refreshOnReturn && matchesRemote && found,
    });
  }

  function flush(fresh = false): Promise<void> {
    clearTimeout(timer);
    if (!path) return Promise.resolve();
    if (running) return running;
    publish("syncing");
    onlineDuringFlight = false;
    const perform = async (locked: boolean) => {
      await exchange(locked, fresh);
      if (dirty || refreshOnReturn) await exchange(locked);
    };
    const request = async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (typeof navigator !== "undefined" && navigator.locks?.request)
            await navigator.locks.request("practice.sync:" + path, () => perform(true));
          else await perform(false);
          return;
        } catch (error) {
          if (!attempt && onlineDuringFlight && (mounted || dirty) && transientMaterialFailure(error)) continue;
          clearTimeout(timer);
          edits.clear();
          publish("offline", false, {clockError: error instanceof ClockError});
          return;
        }
      }
    };
    running = (pending.get(path) ?? Promise.resolve()).then(request).finally(() => {
      if (pending.get(path) === running) pending.delete(path);
      running = undefined;
      if (snapshot.status === "offline") return;
      if (refreshOnReturn && mounted) void flush();
      else if (dirty) schedule();
    });
    pending.set(path, running);
    return running;
  }
  function schedule() {
    if (!path) return;
    clearTimeout(timer);
    // A running exchange may have saved these edits before the timer fires.
    // Only the edit timer is conditional. Explicit refresh still reads clean state.
    timer = setTimeout(() => { if (dirty) void flush(); }, 1200);
  }
  const applyState = (action: SetStateAction<DrillState>, answered?: number, positioned = false, bookmark?: number) => {
    if (!mounted || archive) return;
    const prev = snapshot.state;
    const next = typeof action === "function" ? action(prev) : action;
    const stamp = Math.max(Date.now(), 1 + Math.max(marks.current[0],
      ...Object.values(marks.results).map(x => x[0]), ...Object.values(marks.saved).map(x => x[0])));
    const nonce = randomId(8);
    if (path && (typeof navigator === "undefined" || navigator.onLine !== false)) edits.add(nonce);
    if ((positioned || answered || next.current !== prev.current) && Number.isInteger(next.current) && book.cards[next.current - 1])
      marks.current = [stamp, nonce, next.current];
    for (const card of book.cards) {
      const n = card.number;
      if (isExercise(card) && typeof next.results[n] === "boolean" && (n === answered || prev.results[n] !== next.results[n]))
        marks.results[n] = [stamp, nonce, next.results[n]];
      if (bookmark===n || next.saved.includes(n) !== prev.saved.includes(n)) marks.saved[n] = [stamp, nonce, next.saved.includes(n)];
    }
    dirty = !!path;
    publish(path ? "syncing" : "local", true);
    schedule();
  };
  const setState: Dispatch<SetStateAction<DrillState>> = action => applyState(action);
  // Explicit navigation is newer than a pending restore, even for the same local slot.
  const recordPosition = (n: number) => {
    if (book.cards[n - 1]?.number !== n) return;
    applyState(prev => ({...prev, current: n}), undefined, true);
  };
  const recordResult = (n: number, correct: boolean) => {
    const card = book.cards[n-1];
    if (!card || card.number !== n || !isExercise(card)) return;
    // Repeating the same answer is still a new event, even if the local
    // boolean is unchanged and another device corrected it in the meantime.
    applyState(prev => ({...prev, current:n, results:{...prev.results,[n]:correct}}), n);
  };
  const recordBookmark = (n:number, again:boolean) => {
    if (book.kind !== "energy" || !validSlot(book,n)) return;
    // Reaffirming a mark is a fresh operation even when the visible value
    // is stale. Avoid creating removals for already confirmed unmarked cards.
    if (!again && !snapshot.state.saved.includes(n) && snapshot.status==="synced" && !snapshot.awaitingRead) return;
    applyState(prev=>({...prev, saved:again ? [...new Set([...prev.saved,n])] : prev.saved.filter(k=>k!==n)}),
      undefined, false, n);
  };
  const start = () => {
    mounted = true;
    publish(snapshot.status, true);
    if (path) void flush(true);
    const refresh = () => {
      if (!path || document.visibilityState === "hidden") return;
      refreshOnReturn = true;
      void flush();
    };
    const reconnect = () => {
      if (running) onlineDuringFlight = true;
      if (document.visibilityState === "hidden") {
        if (dirty) void flush();
      } else refresh();
    };
    // Do not retry a rejected write just because the modal closed.
    // The next mount, focus or online event reconciles the saved local changes.
    const leave = () => { if (dirty && snapshot.status !== "offline") void flush(); };
    const visibility = () => document.visibilityState === "hidden" ? leave() : refresh();
    const changed = (event: StorageEvent) => {
      if (!key || event.key !== key || !event.newValue) return;
      const next = merge(marks, load());
      if (encode(next) === encode(marks)) return;
      marks = next;
      if (archive) { publish(snapshot.status); return; }
      dirty = !!path;
      publish(path ? "syncing" : "local", true);
      schedule();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", reconnect);
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      mounted = false;
      window.removeEventListener("storage", changed);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", visibility);
      clearTimeout(timer);
      leave();
    };
  };
  return {
    start, setState, recordPosition, recordResult, recordBookmark, flush: () => flush(true), getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

/** Only pass a scope from the confirmed learning run, never an admin preview. */
export function usePracticeSync(book: Workbook, storageKey?: string, scope?: PracticeSyncScope, archive = false) {
  const {userId, organizationId, courseId, enrollmentId, epoch, sha256} = scope ?? {};
  const store = useMemo(() => createStore(book, storageKey, userId
    ? {userId, organizationId, courseId, enrollmentId, epoch, sha256} : undefined, archive),
  [book, storageKey, userId, organizationId, courseId, enrollmentId, epoch, sha256, archive]);
  const current = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(store.start, [store]);
  return {...current, setState: store.setState, recordPosition: store.recordPosition, recordResult: store.recordResult, flush: store.flush};
}


// Use positions in the verified, digest-bound sorted ID list. Printed question
// numbers recur across topics and the order in a particular review may vary.
export function useEnergyBookmarks(scope: EnergyScope | undefined, orderedIds: readonly string[]) {
  const {userId, organizationId, assignmentId, bankId, releaseId, attemptId, code, sha256} = scope ?? {};
  const total = orderedIds.length;
  const enabled = !!objectPath(scope) && total > 0;
  const store = useMemo(() => {
    const run = enabled ? {userId, organizationId, assignmentId, bankId, releaseId, attemptId, code, sha256} : undefined;
    const cards = Array.from({length:total}, (_,i)=>({number:i+1}));
    return createStore({kind:"energy", code:"energy", total, cards}, run ? "marks:"+objectPath(run) : undefined, run);
  }, [enabled, total, userId, organizationId, assignmentId, bankId, releaseId, attemptId, code, sha256]);
  const current = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(store.start, [store]);
  const saved = new Set(current.state.saved.map(n=>orderedIds[n-1]));
  function mark(questionId: string, again: boolean) {
    const n = orderedIds.indexOf(questionId)+1;
    if (enabled && n) store.recordBookmark(n,again);
  }
  return {...current, saved, mark, enabled, flush:store.flush};
}

