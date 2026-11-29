import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: mocks.invoke }, rpc: mocks.rpc } }));
import { grantRtnScopedPilotAccess, prepareRtnPrivateQuestions, validatePrivateNormalizationStatus } from './rtn-private-normalization';
import { publicStatus, requestId, revisionId, sourceId, techOrg } from '../../tests/energy-private/public-status-fixture';
beforeEach(() => vi.clearAllMocks());
describe('private normalization public API contract', () => {
  it('accepts bounded progress, all-seven receipt and truthful historical status', () => {
    const progress = publicStatus('building'); progress.continue_required = true; expect(validatePrivateNormalizationStatus(progress)).toEqual(progress);
    const historic = publicStatus('committed'); historic.stage!.still_current = false; historic.source.currentness = false;
    expect(validatePrivateNormalizationStatus(historic).stage!.still_current).toBe(false);
  });
  it('rejects private or unknown properties instead of passing them to the browser', () => {
    const source = publicStatus(); (source.source as any).original_path = 'private/object'; expect(() => validatePrivateNormalizationStatus(source)).toThrow();
    const stage = publicStatus('building'); (stage.stage as any).accepted_chunks = [{ raw_questions: 'private' }]; expect(() => validatePrivateNormalizationStatus(stage)).toThrow();
  });
  it('rejects partial or mismatched committed receipts', () => {
    const r = publicStatus('committed'); r.stage!.final_receipt!.bank_revisions.pop(); expect(() => validatePrivateNormalizationStatus(r)).toThrow();
    const wrong = publicStatus('committed'); wrong.stage!.final_receipt!.source_sha256 = '0'.repeat(64); expect(() => validatePrivateNormalizationStatus(wrong)).toThrow();
  });
  it('preserves safe conflict progress from the normal function transport', async () => {
    const state = publicStatus('building'); state.error = 'RTN_PRIVATE_NORMALIZATION_UNAVAILABLE';
    mocks.invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify(state), { status: 409 }) } });
    expect((await prepareRtnPrivateQuestions({ action: 'status', sourceRevisionId: revisionId })).stage!.request_id).toBe(requestId);
    expect(mocks.invoke).toHaveBeenCalledWith('rtn-normalize-private', { body: { action: 'status', sourceRevisionId: revisionId } });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('uses only the actor-authenticated selected-parent pilot RPC', async () => {
    const parent = publicStatus().source.banks[5].bank_id;
    mocks.rpc.mockResolvedValue({ data: { request_id: requestId, organization_id: techOrg, parent_bank_id: parent, source_id: sourceId, granted: true, previously_granted: false, grant_added: true, created_at: '2026-11-29T14:07:00Z', replayed: false }, error: null });
    await grantRtnScopedPilotAccess({ requestId, organizationId: techOrg, parentBankId: parent, expectedGranted: false, reason: 'Проверка пилота', evidence: { acceptance: 'test' } });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('grant_rtn_scoped_pilot_access', { p_request_id: requestId, p_organization_id: techOrg, p_parent_bank_id: parent, p_expected_granted: false, p_reason: 'Проверка пилота', p_evidence_json: '{"acceptance":"test"}' });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('rejects wrong-target or overprivileged pilot receipts', async () => {
    mocks.rpc.mockResolvedValue({ data: { request_id: requestId, organization_id: sourceId, parent_bank_id: sourceId, source_id: sourceId, granted: true, previously_granted: false, grant_added: true, created_at: '2026-11-29T14:07:00Z', replayed: false, actor_uid: sourceId }, error: null });
    await expect(grantRtnScopedPilotAccess({ requestId, organizationId: techOrg, parentBankId: sourceId, expectedGranted: false, reason: 'Проверка пилота', evidence: {} })).rejects.toThrow();
  });
  it('does not send oversized pilot evidence to the authenticated endpoint', async () => {
    await expect(grantRtnScopedPilotAccess({ requestId, organizationId: techOrg, parentBankId: sourceId, expectedGranted: false, reason: 'Проверка пилота', evidence: { raw: 'я'.repeat(16384) } })).rejects.toThrow();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
