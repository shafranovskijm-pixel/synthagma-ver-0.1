import { assertDocumentMagic, sha256 } from './official-source.ts';
import { PRIVATE_NORMALIZATION_PARSER, PRIVATE_NORMALIZATION_VERSION, PRIVATE_STAGE_BYTES } from './private-normalization-plan.ts';
import type { CompiledChunk, CompiledPlan } from './private-normalization-compiled.ts';

export type PrivateNormalizationWork = {
  service: { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
    storage: { from(bucket: string): { download(path: string): { asStream(): PromiseLike<{ data: ReadableStream<Uint8Array> | null; error: unknown }> } } } };
  user(authorization: string): { auth: { getUser(): PromiseLike<{ data: { user: { id: string; role?: string } | null }; error: unknown }> } };
  plan(sourceSha256: string, bankIds: Map<string, string>): CompiledPlan;
  readChunk(chunk: CompiledChunk): Promise<string>;
};
type Dependencies = { createWork(deadlineAt: number, signal: AbortSignal): PrivateNormalizationWork; now?: () => number };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
const record = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
const integer = (x: unknown, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(x) && Number(x) >= 0 && Number(x) <= max;
const iso = (x: unknown) => typeof x === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(x) && Number.isFinite(Date.parse(x));
const safeReason = (x: unknown): string | null => x === null || x === undefined ? null : typeof x === 'string' && /^[a-z][a-z0-9_]{0,119}$/.test(x) ? x : 'rtn_private_normalization_unavailable';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
class PrivateError extends Error { constructor(readonly status: number, readonly code: string) { super(code); } }
const fail = (status = 503, code = 'RTN_PRIVATE_NORMALIZATION_UNAVAILABLE'): never => { throw new PrivateError(status, code); };
type Body = { action: 'status' | 'prepare' | 'resume'; sourceRevisionId: string; requestId?: string; stageId?: string; expectedSourceGeneration?: number; expectedOriginalSha256?: string };
type Internal = { capability: Record<string, unknown>; descriptor: Record<string, unknown>; stage: Record<string, unknown> | null; replayed: boolean; error_code: string | null };

async function within<T>(promise: PromiseLike<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return fail(503);
  return new Promise((resolve, reject) => {
    let done = false;
    const abort = () => { if (!done) { done = true; signal.removeEventListener('abort', abort); reject(new PrivateError(503, 'RTN_PRIVATE_NORMALIZATION_TIMEOUT')); } };
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise).then(value => { if (!done) { done = true; signal.removeEventListener('abort', abort); resolve(value); } }, error => {
      if (!done) { done = true; signal.removeEventListener('abort', abort); reject(error); }
    });
  });
}
async function readBody(request: Request, signal: AbortSignal): Promise<Body> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return fail(400, 'RTN_PRIVATE_NORMALIZATION_INVALID_REQUEST');
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > 4096) || !request.body) return fail(413, 'RTN_PRIVATE_NORMALIZATION_INVALID_REQUEST');
  const reader = request.body.getReader(); const parts: Uint8Array[] = []; let size = 0;
  try {
    while (true) { const part = await within(reader.read(), signal); if (part.done) break; size += part.value.byteLength; if (size > 4096) return fail(413, 'RTN_PRIVATE_NORMALIZATION_INVALID_REQUEST'); parts.push(part.value); }
  } finally { try { void reader.cancel().catch(() => undefined); } catch { /* Aborted request. */ } try { reader.releaseLock(); } catch { /* Settles after abort. */ } }
  const bytes = new Uint8Array(size); let cursor = 0; for (const part of parts) { bytes.set(part, cursor); cursor += part.length; }
  let value: unknown; try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { return fail(400, 'RTN_PRIVATE_NORMALIZATION_INVALID_REQUEST'); }
  if (!record(value) || Object.keys(value).some(k => !['action', 'sourceRevisionId', 'requestId', 'stageId', 'expectedSourceGeneration', 'expectedOriginalSha256'].includes(k))
    || !['status', 'prepare', 'resume'].includes(String(value.action)) || typeof value.sourceRevisionId !== 'string' || !UUID.test(value.sourceRevisionId)) return fail(400, 'RTN_PRIVATE_NORMALIZATION_INVALID_REQUEST');
  for (const key of ['requestId', 'stageId']) if (value[key] !== undefined && (typeof value[key] !== 'string' || !UUID.test(value[key]))) return fail(400, 'RTN_PRIVATE_NORMALIZATION_INVALID_REQUEST');
  if (value.action !== 'status' && (!integer(value.expectedSourceGeneration, 2147483647) || typeof value.expectedOriginalSha256 !== 'string' || !HASH.test(value.expectedOriginalSha256)
    || value.action === 'prepare' && typeof value.requestId !== 'string')) return fail(400, 'RTN_PRIVATE_NORMALIZATION_INVALID_REQUEST');
  return value as Body;
}

function internal(value: unknown, revisionId: string): Internal {
  if (!record(value) || !record(value.capability) || !record(value.descriptor) || typeof value.replayed !== 'boolean') return fail();
  const c = value.capability, d = value.descriptor;
  for (const [key, expected] of Object.entries({ version: PRIVATE_NORMALIZATION_VERSION, max_stage_bytes: PRIVATE_STAGE_BYTES, max_chunks: 32,
    chunk_bytes: 1000000, chunk_jsonb_bytes: 1500000, manifest_bytes: 65536, expiry_seconds: 28800 })) if (c[key] !== expected) return fail();
  if (d.source_revision_id !== revisionId || typeof d.source_id !== 'string' || !UUID.test(d.source_id)
    || !integer(d.source_generation, 2147483647) || typeof d.sha256 !== 'string' || !HASH.test(d.sha256)
    || !integer(d.byte_size, 16 * 1024 * 1024) || Number(d.byte_size) < 1 || d.media_type !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    || d.parser !== 'energy-xlsx' || d.source_sheet !== null || d.bucket !== 'rtn-sources'
    || d.original_path !== `${d.source_id}/${d.sha256}.xlsx` || !iso(d.original_captured_at)
    || !['active', 'currentness', 'private_original_available', 'source_busy', 'normalization_required'].every(k => typeof d[k] === 'boolean')
    || !Array.isArray(d.registered_banks) || d.registered_banks.length !== 7 || !Array.isArray(d.existing_normalizations)) return fail();
  const ids = new Set<string>(), codes = new Set<string>();
  for (const b of d.registered_banks) {
    if (!record(b) || typeof b.bank_id !== 'string' || !UUID.test(b.bank_id) || ids.has(b.bank_id)
      || typeof b.code !== 'string' || b.code !== `ENERGY-${b.sheet}` || codes.has(b.code) || typeof b.title !== 'string'
      || b.domain !== 'energy_supervision_knowledge_check') return fail(); ids.add(b.bank_id); codes.add(b.code);
  }
  let stage: Record<string, unknown> | null = null;
  if (value.stage !== null) {
    if (!record(value.stage)) return fail(); stage = value.stage;
    for (const k of ['stage_id', 'request_id', 'source_id', 'source_revision_id']) if (typeof stage[k] !== 'string' || !UUID.test(stage[k])) return fail();
    if (stage.source_id !== d.source_id || stage.source_revision_id !== revisionId || typeof stage.sha256 !== 'string' || !HASH.test(stage.sha256)
      || !integer(stage.expected_generation) || typeof stage.parser_revision !== 'string' || typeof stage.manifest_sha256 !== 'string' || !HASH.test(stage.manifest_sha256)
      || !['building', 'ready', 'committed', 'stale', 'aborted'].includes(String(stage.status)) || typeof stage.still_current !== 'boolean'
      || !['created_at', 'updated_at', 'expires_at'].every(k => iso(stage![k])) || !record(stage.counts) || !Array.isArray(stage.accepted_chunks)) return fail();
    for (const k of ['expected_chunks', 'received_chunks', 'expected_questions', 'received_questions', 'expected_options', 'received_options', 'jsonb_bytes']) if (!integer(stage.counts[k])) return fail();
    if (Number(stage.counts.expected_chunks) > 32 || Number(stage.counts.received_chunks) > Number(stage.counts.expected_chunks) || Number(stage.counts.jsonb_bytes) > PRIVATE_STAGE_BYTES) return fail();
    const seen = new Set<string>();
    for (const chunk of stage.accepted_chunks) {
      if (!record(chunk) || typeof chunk.bank_code !== 'string' || !codes.has(chunk.bank_code) || !integer(chunk.ordinal, 31)
        || typeof chunk.sha256 !== 'string' || !HASH.test(chunk.sha256) || !integer(chunk.raw_bytes, 1000000) || !integer(chunk.jsonb_bytes, 1500000)
        || !integer(chunk.question_count) || !integer(chunk.option_count) || seen.has(`${chunk.bank_code}:${chunk.ordinal}`)) return fail();
      seen.add(`${chunk.bank_code}:${chunk.ordinal}`);
    }
    if (stage.status === 'committed') {
      const receipt = stage.final_receipt;
      if (!record(receipt) || receipt.source_id !== d.source_id || receipt.source_revision_id !== revisionId
        || receipt.source_sha256 !== stage.sha256 || receipt.source_generation !== stage.expected_generation
        || receipt.parser_revision !== stage.parser_revision || receipt.manifest_sha256 !== stage.manifest_sha256
        || receipt.normalization_required !== false || receipt.automatic_verification_advanced !== false || !iso(receipt.normalized_at)
        || !integer(receipt.question_count) || !integer(receipt.option_count) || !Array.isArray(receipt.bank_revisions) || receipt.bank_revisions.length !== 7) return fail();
      const seenBanks = new Set<string>();
      for (const bank of receipt.bank_revisions) {
        if (!record(bank) || typeof bank.bank_id !== 'string' || !ids.has(bank.bank_id) || seenBanks.has(bank.bank_id)
          || typeof bank.bank_revision_id !== 'string' || !UUID.test(bank.bank_revision_id) || typeof bank.code !== 'string' || !codes.has(bank.code)
          || typeof bank.normalized_sha256 !== 'string' || !HASH.test(bank.normalized_sha256) || !integer(bank.question_count)
          || !integer(bank.normalization_version)) return fail(); seenBanks.add(bank.bank_id);
      }
    } else if (stage.final_receipt !== null) return fail();
  }
  return { capability: c, descriptor: d, stage, replayed: value.replayed, error_code: safeReason(value.error_code) };
}

/** Explicit public projection: no private object path, bucket, actor, raw chunk or question. */
export function publicNormalizationStatus(value: Internal) {
  const d = value.descriptor, s = value.stage;
  const pick = (x: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map(k => [k, x[k]]));
  const stage = s ? { ...pick(s, ['stage_id', 'request_id', 'source_id', 'source_revision_id', 'expected_generation', 'sha256', 'parser_revision', 'manifest_sha256', 'status', 'created_at', 'updated_at', 'expires_at']),
    still_current: s.still_current === true && s.parser_revision === PRIVATE_NORMALIZATION_PARSER,
    counts: pick(s.counts as Record<string, unknown>, ['expected_chunks', 'received_chunks', 'expected_questions', 'received_questions', 'expected_options', 'received_options', 'jsonb_bytes']),
    final_receipt: s.status === 'committed' ? { ...pick(s.final_receipt as Record<string, unknown>, ['source_id', 'source_revision_id', 'source_sha256', 'source_generation', 'parser_revision', 'manifest_sha256', 'normalized_at', 'question_count', 'option_count', 'normalization_required', 'automatic_verification_advanced']),
      bank_revisions: ((s.final_receipt as Record<string, unknown>).bank_revisions as Record<string, unknown>[]).map(b => pick(b, ['bank_id', 'bank_revision_id', 'code', 'normalization_version', 'normalized_sha256', 'question_count'])) } : null,
    error_code: safeReason(s.error_code) } : null;
  return { capability: pick(value.capability, ['version', 'max_stage_bytes', 'max_chunks', 'chunk_bytes', 'chunk_jsonb_bytes', 'manifest_bytes', 'expiry_seconds']),
    source: { ...pick(d, ['source_id', 'source_revision_id', 'source_generation', 'sha256', 'byte_size', 'parser', 'original_captured_at', 'active', 'currentness', 'private_original_available', 'source_busy', 'normalization_required']),
      banks: (d.registered_banks as Record<string, unknown>[]).map(b => pick(b, ['bank_id', 'code', 'sheet', 'title', 'domain'])) },
    stage, replayed: value.replayed, error_code: value.error_code };
}

async function privateBytes(work: PrivateNormalizationWork, d: Record<string, unknown>, signal: AbortSignal) {
  const result = await within(work.service.storage.from('rtn-sources').download(d.original_path as string).asStream(), signal);
  if (result.error || !result.data) return fail();
  const reader = result.data.getReader(); const parts: Uint8Array[] = []; let size = 0;
  try {
    while (true) { const part = await within(reader.read(), signal); if (part.done) break; size += part.value.byteLength;
      if (size > Number(d.byte_size) || size > 16 * 1024 * 1024) return fail(409, 'RTN_PRIVATE_NORMALIZATION_ORIGINAL_MISMATCH'); parts.push(part.value); }
  } finally { try { void reader.cancel().catch(() => undefined); } catch { /* Best-effort resource cancellation only. */ } try { reader.releaseLock(); } catch { /* Pending read. */ } }
  if (size !== d.byte_size) return fail(409, 'RTN_PRIVATE_NORMALIZATION_ORIGINAL_MISMATCH');
  const bytes = new Uint8Array(size); let at = 0; for (const part of parts) { bytes.set(part, at); at += part.byteLength; }
  if (await within(sha256(bytes), signal) !== d.sha256) return fail(409, 'RTN_PRIVATE_NORMALIZATION_ORIGINAL_MISMATCH');
  assertDocumentMagic(bytes, 'energy-xlsx'); return bytes;
}

export function createPrivateNormalizationHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return json({ error: 'RTN_PRIVATE_NORMALIZATION_USE_POST' }, 405);
    const now = deps.now || Date.now, deadline = now() + 90_000, controller = new AbortController(), timer = setTimeout(() => controller.abort(), 90_000);
    const signal = AbortSignal.any([controller.signal, request.signal]); let last: Internal | null = null;
    try {
      const authorization = request.headers.get('authorization');
      if (!authorization || !/^Bearer [^\s,]+$/.test(authorization)) return fail(401, 'RTN_PRIVATE_NORMALIZATION_AUTH_REQUIRED');
      const work = deps.createWork(deadline, signal), user = work.user(authorization);
      let actor: string | undefined;
      async function identity() {
        const auth = await within(user.auth.getUser(), signal);
        if (auth.error || !auth.data.user || !UUID.test(auth.data.user.id) || auth.data.user.role !== 'authenticated') return fail(401, 'RTN_PRIVATE_NORMALIZATION_AUTH_REQUIRED');
        if (actor && actor !== auth.data.user.id.toLowerCase()) return fail(403, 'RTN_PRIVATE_NORMALIZATION_ADMIN_REQUIRED');
        actor = auth.data.user.id.toLowerCase();
      }
      await identity(); const body = await readBody(request, signal);
      async function rpc(name: string, args: Record<string, unknown>, mutation = false) {
        // Every service RPC rechecks the existing admin/revocation/privacy guard
        // under the source lock. Do not download the full editorial workspace.
        if (mutation) await identity();
        const rpcArgs = { p_actor_uid: actor, ...args };
        if (encoder.encode(JSON.stringify(rpcArgs)).byteLength > 1_750_000) return fail(413, 'RTN_PRIVATE_NORMALIZATION_INVALID_REQUEST');
        const response = await within(work.service.rpc(name, rpcArgs), signal);
        if (response.error) return fail(response.error.code === '42501' ? 403 : response.error.code === '40001' || response.error.code === '55P03' ? 409 : 503,
          response.error.code === '42501' ? 'RTN_PRIVATE_NORMALIZATION_ADMIN_REQUIRED' : 'RTN_PRIVATE_NORMALIZATION_UNAVAILABLE');
        return last = internal(response.data, body.sourceRevisionId);
      }
      let state = await rpc('get_rtn_private_normalization_status', { p_source_revision_id: body.sourceRevisionId,
        p_request_id: body.action === 'prepare' ? null : body.requestId || null, p_stage_id: body.action === 'prepare' ? null : body.stageId || null });
      if (body.action === 'status') return json(publicNormalizationStatus(state));
      const previousTerminal = state.stage && ['stale', 'aborted'].includes(String(state.stage.status));
      const newAfterTerminal = body.action === 'prepare' && previousTerminal && body.requestId !== state.stage!.request_id;
      if (state.stage && state.stage.parser_revision !== PRIVATE_NORMALIZATION_PARSER && !newAfterTerminal) return fail(409, 'RTN_PRIVATE_NORMALIZATION_PARSER_CHANGED');
      if (state.stage?.status === 'committed') return json(publicNormalizationStatus(state));
      const d = state.descriptor;
      if (!d.active || !d.currentness || !d.private_original_available || d.source_busy || !d.normalization_required
        || d.source_generation !== body.expectedSourceGeneration || d.sha256 !== body.expectedOriginalSha256
        || state.error_code && !newAfterTerminal || previousTerminal && !newAfterTerminal) return json(publicNormalizationStatus(state), 409);
      if (body.action === 'resume' && !state.stage) return fail(409, 'RTN_PRIVATE_NORMALIZATION_STAGE_NOT_FOUND');
      if (state.stage && !previousTerminal && body.requestId && body.requestId !== state.stage.request_id) return json(publicNormalizationStatus(state), 409);
      const ids = new Map((d.registered_banks as Record<string, unknown>[]).map(b => [b.code as string, b.bank_id as string]));
      // Validate the current private original before using its reviewed compiled
      // extraction. The public assets cannot substitute for this source binding.
      await privateBytes(work, d, signal);
      const plan = work.plan(d.sha256 as string, ids);
      state = await rpc('begin_rtn_private_normalization', { p_request_id: body.action === 'prepare' ? body.requestId : state.stage?.request_id, p_source_revision_id: body.sourceRevisionId,
        p_expected_generation: body.expectedSourceGeneration, p_expected_sha256: body.expectedOriginalSha256, p_manifest: plan.manifest }, true);
      if (!state.stage || state.error_code || !['building', 'ready', 'committed'].includes(String(state.stage.status))) return json(publicNormalizationStatus(state), 409);
      if (state.stage.status === 'committed') return json(publicNormalizationStatus(state));
      for (const chunk of plan.chunks) {
        const accepted = (state.stage!.accepted_chunks as Record<string, unknown>[]).find(c => c.bank_code === chunk.bankCode && c.ordinal === chunk.ordinal);
        if (accepted) { if (accepted.sha256 !== chunk.sha256 || accepted.raw_bytes !== chunk.rawBytes) return fail(409, 'RTN_PRIVATE_NORMALIZATION_CHUNK_CONFLICT'); continue; }
        if (now() >= deadline - 8_000) return json({ ...publicNormalizationStatus(state), continue_required: true }, 202);
        const text = await within(work.readChunk(chunk), signal);
        state = await rpc('stage_rtn_private_normalization_chunk', { p_stage_id: state.stage!.stage_id, p_parser_revision: PRIVATE_NORMALIZATION_PARSER,
          p_manifest_sha256: state.stage!.manifest_sha256, p_bank_code: chunk.bankCode, p_chunk_ordinal: chunk.ordinal, p_chunk_json: text, p_chunk_sha256: chunk.sha256 }, true);
        if (!state.stage || state.error_code || !['building', 'ready'].includes(String(state.stage.status))) return json(publicNormalizationStatus(state), 409);
        // A hard per-invocation CPU/memory bound: one <=1MB source chunk, then
        // continue the SAME actor-bound stage. Finalization is a separate call.
        return json({ ...publicNormalizationStatus(state), continue_required: true }, 202);
      }
      if (now() >= deadline - 8_000) return json({ ...publicNormalizationStatus(state), continue_required: true }, 202);
      state = await rpc('finalize_rtn_private_normalization', { p_stage_id: state.stage!.stage_id, p_parser_revision: PRIVATE_NORMALIZATION_PARSER, p_manifest_sha256: state.stage!.manifest_sha256 }, true);
      return json(publicNormalizationStatus(state), state.stage?.status === 'committed' && !state.error_code ? 200 : 409);
    } catch (error) {
      if (error instanceof PrivateError) return json({ ...(last ? publicNormalizationStatus(last) : {}), error: error.code }, error.status);
      if (error instanceof Error && error.message === 'RTN_PRIVATE_NORMALIZATION_SOURCE_PLAN_REQUIRED') return json({ ...(last ? publicNormalizationStatus(last) : {}), error: error.message }, 409);
      return json({ error: 'RTN_PRIVATE_NORMALIZATION_UNAVAILABLE' }, 503);
    } finally { clearTimeout(timer); controller.abort(); }
  };
}
