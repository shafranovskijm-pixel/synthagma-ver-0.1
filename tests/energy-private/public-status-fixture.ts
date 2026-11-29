import type { EditorialWorkspace } from '@/api/rtn-editorial';
import type { RtnPrivateNormalizationStatus } from '@/api/rtn-private-normalization';
export const sourceId = '11111111-1111-4111-8111-111111111111';
export const revisionId = '22222222-2222-4222-8222-222222222222';
export const requestId = '33333333-3333-4333-8333-333333333333';
export const stageId = '44444444-4444-4444-8444-444444444444';
export const techOrg = 'cdd87239-1b04-47c9-8cd6-7ad57af4c54b';
export function publicStatus(state: 'empty' | 'building' | 'committed' = 'empty'): RtnPrivateNormalizationStatus {
  const banks = ['I', 'II', 'III', 'IV', 'V', 'V (непром. потребители)', 'VI'].map((sheet, i) => ({ bank_id: `${String(i + 1).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, code: `ENERGY-${sheet}`, sheet, title: `Банк ${sheet}`, domain: 'energy_supervision_knowledge_check' }));
  const r: RtnPrivateNormalizationStatus = { capability: { version: 'rtn-private-normalization-v1', max_stage_bytes: 16777216, max_chunks: 32, chunk_bytes: 1000000, chunk_jsonb_bytes: 1500000, manifest_bytes: 65536, expiry_seconds: 28800 },
    source: { source_id: sourceId, source_revision_id: revisionId, source_generation: 1, sha256: 'd'.repeat(64), byte_size: 717439, parser: 'energy-xlsx', original_captured_at: '2026-11-30T00:05:00+10:00', active: true, currentness: true, private_original_available: true, source_busy: false, normalization_required: state !== 'committed', banks }, stage: null, replayed: false, error_code: null };
  if (state !== 'empty') r.stage = { stage_id: stageId, request_id: requestId, source_id: sourceId, source_revision_id: revisionId, expected_generation: 1, sha256: r.source.sha256,
    parser_revision: 'energy-xlsx-v1:61acac598edeabf9f1368825517ed14ea231994e', manifest_sha256: 'e'.repeat(64), status: state, created_at: '2026-11-29T14:06:00Z', updated_at: '2026-11-29T14:07:00Z', expires_at: '2026-11-29T22:06:00Z', still_current: true,
    counts: { expected_chunks: 17, received_chunks: state === 'committed' ? 17 : 1, expected_questions: 3196, received_questions: state === 'committed' ? 3196 : 100, expected_options: 11525, received_options: state === 'committed' ? 11525 : 400, jsonb_bytes: 1000000 }, error_code: null,
    final_receipt: state === 'committed' ? { source_id: sourceId, source_revision_id: revisionId, source_sha256: r.source.sha256, source_generation: 1, parser_revision: 'energy-xlsx-v1:61acac598edeabf9f1368825517ed14ea231994e', manifest_sha256: 'e'.repeat(64), normalized_at: '2026-11-29T14:07:00Z', question_count: 3196, option_count: 11525, normalization_required: false, automatic_verification_advanced: false,
      bank_revisions: banks.map(b => ({ bank_id: b.bank_id, bank_revision_id: b.bank_id, code: b.code, normalization_version: 1, normalized_sha256: 'f'.repeat(64), question_count: b.sheet === 'II' ? 841 : b.sheet === 'V (непром. потребители)' ? 81 : 276 })) } : null };
  return r;
}
export function workspace(): EditorialWorkspace {
  const s = publicStatus(); return { rollout: { stage: 'pilot', revision: 1, quota_integration_ready: true, privacy_integration_ready: true }, sources: [{ id: sourceId, code: 'rtn-energy-supervision-public', title: 'Официальный перечень' }],
    source_revisions: [{ id: revisionId, source_id: sourceId, sha256: s.source.sha256, captured_at: s.source.original_captured_at, normalization_required: true }], banks: s.source.banks.map(b => ({ id: b.bank_id, source_id: sourceId, code: b.code, title: b.title, parent_bank_id: null })), bank_revisions: [], key_sets: [], releases: [] };
}
