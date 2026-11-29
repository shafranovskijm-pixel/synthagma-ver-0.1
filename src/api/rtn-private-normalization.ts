import { supabase } from '@/integrations/supabase/client';

export type RtnPrivateNormalizationStatus = {
  capability: { version: 'rtn-private-normalization-v1'; max_stage_bytes: number; max_chunks: number; chunk_bytes: number; chunk_jsonb_bytes: number; manifest_bytes: number; expiry_seconds: number };
  source: { source_id: string; source_revision_id: string; source_generation: number; sha256: string; byte_size: number; parser: 'energy-xlsx'; original_captured_at: string;
    active: boolean; currentness: boolean; private_original_available: boolean; source_busy: boolean; normalization_required: boolean;
    banks: { bank_id: string; code: string; sheet: string; title: string; domain: string }[] };
  stage: null | { stage_id: string; request_id: string; source_id: string; source_revision_id: string; expected_generation: number; sha256: string;
    parser_revision: string; manifest_sha256: string; status: 'building' | 'ready' | 'committed' | 'stale' | 'aborted'; created_at: string; updated_at: string;
    expires_at: string; still_current: boolean; counts: { expected_chunks: number; received_chunks: number; expected_questions: number; received_questions: number; expected_options: number; received_options: number; jsonb_bytes: number };
    final_receipt: null | { source_id: string; source_revision_id: string; source_sha256: string; source_generation: number; parser_revision: string; manifest_sha256: string; normalized_at: string;
      question_count: number; option_count: number; normalization_required: false; automatic_verification_advanced: false;
      bank_revisions: { bank_id: string; bank_revision_id: string; code: string; normalization_version: number; normalized_sha256: string; question_count: number }[] };
    error_code: string | null };
  replayed: boolean; error_code: string | null; continue_required?: boolean; error?: string;
};
const object = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
const keys = (x: Record<string, unknown>, permitted: string[]) => Object.keys(x).every(k => permitted.includes(k));
const uuid = (x: unknown) => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const hash = (x: unknown) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const count = (x: unknown) => Number.isSafeInteger(x) && Number(x) >= 0;
const date = (x: unknown) => typeof x === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(x) && Number.isFinite(Date.parse(x));
const reason = (x: unknown) => x === null || typeof x === 'string' && /^[a-z][a-z0-9_]{0,119}$/.test(x);
const invalid = (): never => { throw new Error('Не удалось подтвердить состояние разбора. Обновите данные.'); };
export function validatePrivateNormalizationStatus(data: unknown): RtnPrivateNormalizationStatus {
  if (!object(data) || !keys(data, ['capability', 'source', 'stage', 'replayed', 'error_code', 'continue_required', 'error'])
    || !object(data.capability) || !object(data.source) || typeof data.replayed !== 'boolean' || !reason(data.error_code)) return invalid();
  const c = data.capability, s = data.source;
  const expected = { version: 'rtn-private-normalization-v1', max_stage_bytes: 16777216, max_chunks: 32, chunk_bytes: 1000000, chunk_jsonb_bytes: 1500000, manifest_bytes: 65536, expiry_seconds: 28800 };
  if (!keys(c, Object.keys(expected)) || !Object.entries(expected).every(([k, v]) => c[k] === v)
    || !keys(s, ['source_id', 'source_revision_id', 'source_generation', 'sha256', 'byte_size', 'parser', 'original_captured_at', 'active', 'currentness', 'private_original_available', 'source_busy', 'normalization_required', 'banks'])
    || !uuid(s.source_id) || !uuid(s.source_revision_id) || !count(s.source_generation) || !hash(s.sha256) || !count(s.byte_size) || Number(s.byte_size) > 16777216
    || s.parser !== 'energy-xlsx' || !date(s.original_captured_at) || !['active', 'currentness', 'private_original_available', 'source_busy', 'normalization_required'].every(k => typeof s[k] === 'boolean')
    || !Array.isArray(s.banks) || s.banks.length !== 7) return invalid();
  const bankIds = new Set<string>();
  for (const b of s.banks) {
    if (!object(b) || !keys(b, ['bank_id', 'code', 'sheet', 'title', 'domain']) || !uuid(b.bank_id) || bankIds.has(String(b.bank_id))
      || typeof b.code !== 'string' || b.code !== `ENERGY-${b.sheet}` || typeof b.title !== 'string' || b.domain !== 'energy_supervision_knowledge_check') return invalid();
    bankIds.add(String(b.bank_id));
  }
  if (data.stage !== null) {
    const t = data.stage;
    if (!object(t) || !keys(t, ['stage_id', 'request_id', 'source_id', 'source_revision_id', 'expected_generation', 'sha256', 'parser_revision', 'manifest_sha256', 'status', 'created_at', 'updated_at', 'expires_at', 'still_current', 'counts', 'final_receipt', 'error_code'])
      || !uuid(t.stage_id) || !uuid(t.request_id) || t.source_id !== s.source_id || t.source_revision_id !== s.source_revision_id
      || !count(t.expected_generation) || !hash(t.sha256) || !hash(t.manifest_sha256) || typeof t.parser_revision !== 'string'
      || !['building', 'ready', 'committed', 'stale', 'aborted'].includes(String(t.status)) || typeof t.still_current !== 'boolean'
      || !['created_at', 'updated_at', 'expires_at'].every(k => date(t[k])) || !object(t.counts) || !reason(t.error_code)) return invalid();
    const names = ['expected_chunks', 'received_chunks', 'expected_questions', 'received_questions', 'expected_options', 'received_options', 'jsonb_bytes'];
    if (!keys(t.counts, names) || !names.every(k => count((t.counts as Record<string, unknown>)[k])) || Number(t.counts.expected_chunks) > 32
      || Number(t.counts.received_chunks) > Number(t.counts.expected_chunks) || Number(t.counts.jsonb_bytes) > 16777216) return invalid();
    if (t.status === 'committed') {
      const r = t.final_receipt;
      if (!object(r) || !keys(r, ['source_id', 'source_revision_id', 'source_sha256', 'source_generation', 'parser_revision', 'manifest_sha256', 'normalized_at', 'question_count', 'option_count', 'normalization_required', 'automatic_verification_advanced', 'bank_revisions'])
        || r.source_id !== t.source_id || r.source_revision_id !== t.source_revision_id || r.source_sha256 !== t.sha256 || r.source_generation !== t.expected_generation
        || r.parser_revision !== t.parser_revision || r.manifest_sha256 !== t.manifest_sha256 || !date(r.normalized_at)
        || !count(r.question_count) || !count(r.option_count) || r.normalization_required !== false || r.automatic_verification_advanced !== false
        || !Array.isArray(r.bank_revisions) || r.bank_revisions.length !== 7) return invalid();
      const seen = new Set<string>();
      for (const b of r.bank_revisions) {
        if (!object(b) || !keys(b, ['bank_id', 'bank_revision_id', 'code', 'normalization_version', 'normalized_sha256', 'question_count'])
          || !bankIds.has(String(b.bank_id)) || seen.has(String(b.bank_id)) || !uuid(b.bank_revision_id) || !count(b.normalization_version)
          || !hash(b.normalized_sha256) || !count(b.question_count) || typeof b.code !== 'string') return invalid(); seen.add(String(b.bank_id));
      }
    } else if (t.final_receipt !== null) return invalid();
  }
  if (data.continue_required !== undefined && typeof data.continue_required !== 'boolean'
    || data.error !== undefined && (typeof data.error !== 'string' || !/^RTN_PRIVATE_NORMALIZATION_[A-Z_]{1,100}$/.test(data.error))) return invalid();
  return data as RtnPrivateNormalizationStatus;
}

export type RtnPrivateRequest = { action: 'status' | 'prepare' | 'resume'; sourceRevisionId: string; requestId?: string; stageId?: string; expectedSourceGeneration?: number; expectedOriginalSha256?: string };
export async function prepareRtnPrivateQuestions(body: RtnPrivateRequest): Promise<RtnPrivateNormalizationStatus> {
  const result = await supabase.functions.invoke('rtn-normalize-private', { body });
  let data: unknown = result.data;
  if (!data && result.error && object(result.error) && result.error.context instanceof Response) {
    try { data = await result.error.context.clone().json(); } catch { /* Safe generic message below. */ }
  }
  if (data && object(data) && data.source && data.capability) return validatePrivateNormalizationStatus(data);
  if (object(data) && data.error === 'RTN_PRIVATE_NORMALIZATION_ADMIN_REQUIRED') throw new Error('Нужны действующие права администратора платформы.');
  throw new Error('Не удалось подготовить вопросы. Обновите состояние и повторите действие.');
}

export async function grantRtnScopedPilotAccess(input: { requestId: string; organizationId: string; parentBankId: string; expectedGranted: boolean; reason: string; evidence: Record<string, unknown> }) {
  const evidenceJson = JSON.stringify(input.evidence);
  if (new TextEncoder().encode(evidenceJson).byteLength > 16384) return invalid();
  const rpc = supabase.rpc.bind(supabase) as unknown as (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  const response = await rpc('grant_rtn_scoped_pilot_access', { p_request_id: input.requestId, p_organization_id: input.organizationId,
    p_parent_bank_id: input.parentBankId, p_expected_granted: input.expectedGranted, p_reason: input.reason, p_evidence_json: evidenceJson });
  if (response.error) throw new Error('Доступ не изменён. Обновите данные и проверьте состояние выбранного банка.');
  const r = response.data;
  if (!object(r) || !keys(r, ['request_id', 'organization_id', 'parent_bank_id', 'source_id', 'granted', 'previously_granted', 'grant_added', 'created_at', 'replayed'])
    || r.request_id !== input.requestId || r.organization_id !== input.organizationId || r.parent_bank_id !== input.parentBankId || !uuid(r.source_id)
    || r.granted !== true || typeof r.previously_granted !== 'boolean' || typeof r.grant_added !== 'boolean' || typeof r.replayed !== 'boolean' || !date(r.created_at)) return invalid();
  return r;
}
