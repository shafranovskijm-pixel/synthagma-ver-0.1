// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createRtnHandler } from './http-handler.ts';
import { B93_SOURCE_DESCRIPTOR } from './b93-source-descriptor.ts';
import type { WorkerClient } from './check-worker.ts';

const receipt = { source_id: '11111111-1111-4111-8111-111111111111', bank_ids: [{ id: '22222222-2222-4222-8222-222222222222', code: 'B.9.3' }] };
function request(body: Record<string, unknown> = { operation: 'register-b93' }, authorization: string | null = 'Bearer genuine-test-session') {
  return new Request('https://local.test/rtn-source-check', { method: 'POST', headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) }, body: JSON.stringify(body) });
}
function rig({ authDenied = false, adminDenied = false, failFirst = false } = {}) {
  const events: string[] = [];
  const storage = vi.fn(() => { throw new Error('Registration must not access storage'); });
  const fetcher = vi.fn(async () => { throw new Error('Registration must not fetch'); });
  const normalize = vi.fn(async () => { throw new Error('Registration must not parse'); });
  const serviceRpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    events.push(`service:${name}`);
    expect(name).toBe('register_rtn_source');
    expect(args).toEqual({ p_source: B93_SOURCE_DESCRIPTOR });
    if (failFirst) { failFirst = false; return { data: null, error: { code: '40001', message: 'conflict-private-detail' } }; }
    return { data: receipt, error: null };
  });
  const userRpc = vi.fn(async (name: string) => {
    events.push(`user:${name}`); expect(name).toBe('get_rtn_editorial_workspace');
    return adminDenied ? { data: null, error: { code: '42501' } } : { data: { sources: [] }, error: null };
  });
  const getUser = vi.fn(async () => {
    events.push('genuine-getUser');
    return authDenied ? { data: { user: null }, error: new Error('expired') } : { data: { user: { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' } }, error: null };
  });
  const service: WorkerClient = { rpc: serviceRpc, storage: { from: storage } };
  const handler = createRtnHandler({ service, user: () => ({ auth: { getUser }, rpc: userRpc }), normalize, fetcher });
  return { handler, serviceRpc, userRpc, getUser, storage, fetcher, normalize, events };
}

describe('explicit B9.3 registration is closed, genuine-admin and queue-free', () => {
  it('registers only the immutable B9.3 descriptor after the genuine user/admin guard', async () => {
    const r = rig(), response = await r.handler(request());
    expect(response.status).toBe(200); expect(await response.json()).toEqual(receipt);
    expect(r.events).toEqual(['genuine-getUser', 'user:get_rtn_editorial_workspace', 'service:register_rtn_source']);
    expect(r.serviceRpc).toHaveBeenCalledTimes(1);
    expect(r.storage).not.toHaveBeenCalled(); expect(r.fetcher).not.toHaveBeenCalled(); expect(r.normalize).not.toHaveBeenCalled();
  });
  it.each([null, 'Basic test'])('rejects a missing/non-Bearer session before all RPCs (%s)', async authorization => {
    const r = rig(), response = await r.handler(request(undefined, authorization));
    expect(response.status).toBe(401); expect(r.getUser).not.toHaveBeenCalled(); expect(r.userRpc).not.toHaveBeenCalled(); expect(r.serviceRpc).not.toHaveBeenCalled();
  });
  it('rejects an expired genuine session before the admin/service RPCs', async () => {
    const r = rig({ authDenied: true }), response = await r.handler(request());
    expect(response.status).toBe(401); expect(r.getUser).toHaveBeenCalledTimes(1); expect(r.userRpc).not.toHaveBeenCalled(); expect(r.serviceRpc).not.toHaveBeenCalled();
  });
  it('rejects revoked/non-admin users through the existing actual-user editorial guard', async () => {
    const r = rig({ adminDenied: true }), response = await r.handler(request());
    expect(response.status).toBe(403); expect(r.userRpc).toHaveBeenCalledTimes(1); expect(r.serviceRpc).not.toHaveBeenCalled();
  });
  it.each([
    { sourceId: receipt.source_id }, { source: B93_SOURCE_DESCRIPTOR }, { p_source: B93_SOURCE_DESCRIPTOR },
    { document_url: 'https://untrusted.test/x.pdf' }, { trusted_anchor_rule: 'a1' }, { organizationId: receipt.source_id },
  ])('rejects caller descriptor/identity overrides rather than broadening registration (%j)', async extra => {
    const r = rig(), response = await r.handler(request({ operation: 'register-b93', ...extra }));
    expect(response.status).toBe(400); expect(r.serviceRpc).not.toHaveBeenCalled(); expect(r.fetcher).not.toHaveBeenCalled();
  });
  it('does not retry a failed registration or leak service details, and forwards stable receipts on explicit calls (DB replay semantics are separate)', async () => {
    const r = rig({ failFirst: true }), first = await r.handler(request());
    expect(first.status).toBe(503); expect(await first.json()).toEqual({ error: 'RTN_CHECK_UNAVAILABLE' }); expect(r.serviceRpc).toHaveBeenCalledTimes(1);
    const replay = await r.handler(request()); expect(replay.status).toBe(200); expect(await replay.json()).toEqual(receipt);
    const again = await r.handler(request()); expect(await again.json()).toEqual(receipt); expect(r.serviceRpc).toHaveBeenCalledTimes(3);
    expect(r.serviceRpc.mock.calls.map(call => call[0])).toEqual(['register_rtn_source', 'register_rtn_source', 'register_rtn_source']);
  });
});
