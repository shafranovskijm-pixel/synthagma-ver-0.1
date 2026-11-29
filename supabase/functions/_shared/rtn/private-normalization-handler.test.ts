// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createPrivateNormalizationHandler } from './private-normalization-handler';
import { buildPrivateNormalizationPlan, PRIVATE_NORMALIZATION_PARSER, PRIVATE_NORMALIZATION_VERSION } from './private-normalization-plan';
import { sha256 } from './official-source';

const actor = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', sid = '11111111-1111-4111-8111-111111111111', revision = '22222222-2222-4222-8222-222222222222';
const requestId = '33333333-3333-4333-8333-333333333333', stageId = '44444444-4444-4444-8444-444444444444';
const cap = { version: PRIVATE_NORMALIZATION_VERSION, max_stage_bytes: 16777216, max_chunks: 32, chunk_bytes: 1000000, chunk_jsonb_bytes: 1500000, manifest_bytes: 65536, expiry_seconds: 28800 };
const codes = ['I', 'II', 'III', 'IV', 'V', 'V (непром. потребители)', 'VI'];
async function fixture() {
  const bytes = new Uint8Array([0x50, 0x4b, 3, 4, 5]), hash = await sha256(bytes);
  let clock = 0, deny = false, changeActor = false, wrongBytes = false, yieldAfter = 0;
  const banks = await Promise.all(codes.map(async sheet => ({ code: `ENERGY-${sheet}`, title: `Title ${sheet}`, domain: 'energy_supervision_knowledge_check', questions: [{
    id: await sha256(new TextEncoder().encode(JSON.stringify([hash, sheet, 4, 'question']))), number: 1, text: 'Официальный исходный вопрос?',
    source: { sheet, row: 4, cell: 'B4', workbook_sha256: hash }, section: null, applicability: [],
    options: await Promise.all([5, 6].map(async row => ({ id: await sha256(new TextEncoder().encode(JSON.stringify([hash, sheet, row, 'option']))), text: `Вариант ${row}`,
      source: { sheet, row, cell: `B${row}`, workbook_sha256: hash }, source_value: `Вариант ${row}`, applicability: [] }))),
  }] })));
  const descriptor: any = { source_id: sid, source_revision_id: revision, source_generation: 1, sha256: hash, byte_size: bytes.length,
    media_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', original_path: `${sid}/${hash}.xlsx`, bucket: 'rtn-sources', parser: 'energy-xlsx', source_sheet: null,
    original_captured_at: '2026-11-29T13:00:00Z', active: true, currentness: true, private_original_available: true, source_busy: false, registered_bank_set_sha256: 'a'.repeat(64),
    registered_banks: banks.map((b, i) => ({ bank_id: `${String(i + 1).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, code: b.code, sheet: codes[i], title: b.title, domain: b.domain })),
    existing_normalizations: [], normalization_required: true, future_private_secret: 'NEVER_PUBLIC' };
  let stage: any = null;
  const status = () => ({ capability: cap, descriptor: structuredClone(descriptor), stage: structuredClone(stage), replayed: false, error_code: null });
  const serviceRpc = vi.fn(async (name: string, args: any) => {
    expect(args.p_actor_uid).toBe(actor);
    if (deny) return { data: null, error: { code: '42501' } };
    if (name === 'get_rtn_private_normalization_status') {
      if (args.p_request_id && stage?.request_id !== args.p_request_id || args.p_stage_id && stage?.stage_id !== args.p_stage_id) return { data: null, error: { code: '42501' } };
      return { data: status(), error: null };
    }
    if (name === 'begin_rtn_private_normalization') {
      if (!stage || ['aborted', 'stale'].includes(stage.status) && args.p_request_id !== stage.request_id) stage = { stage_id: stageId, request_id: args.p_request_id, source_id: sid, source_revision_id: revision, expected_generation: 1,
        sha256: hash, parser_revision: PRIVATE_NORMALIZATION_PARSER, manifest_sha256: 'b'.repeat(64), status: 'building', created_at: '2026-11-29T13:00:00Z', updated_at: '2026-11-29T13:00:00Z', expires_at: '2026-11-29T21:00:00Z', still_current: true,
        counts: { expected_chunks: args.p_manifest.chunk_count, received_chunks: 0, expected_questions: args.p_manifest.question_count, received_questions: 0, expected_options: args.p_manifest.option_count, received_options: 0, jsonb_bytes: 100 }, accepted_chunks: [], final_receipt: null, error_code: null, raw_questions: 'NEVER_PUBLIC' };
      return { data: status(), error: null };
    }
    if (name === 'stage_rtn_private_normalization_chunk') {
      expect(args.p_manifest_sha256).toBe('b'.repeat(64));
      const qs = JSON.parse(args.p_chunk_json);
      stage.accepted_chunks.push({ bank_code: args.p_bank_code, ordinal: args.p_chunk_ordinal, sha256: args.p_chunk_sha256, raw_bytes: Buffer.byteLength(args.p_chunk_json), jsonb_bytes: 1000, question_count: qs.length, option_count: 2,
        first_source_row: 4, last_source_row: 4 }); stage.counts.received_chunks++; stage.counts.received_questions++; stage.counts.received_options += 2;
      if (stage.counts.received_chunks === stage.counts.expected_chunks) stage.status = 'ready';
      if (yieldAfter === stage.counts.received_chunks) clock = 83001;
      return { data: status(), error: null };
    }
    if (name === 'finalize_rtn_private_normalization') {
      stage.status = 'committed'; descriptor.normalization_required = false;
      stage.final_receipt = { source_id: sid, source_revision_id: revision, source_sha256: hash, source_generation: 1, parser_revision: stage.parser_revision,
        manifest_sha256: stage.manifest_sha256, normalized_at: '2026-11-29T13:01:00Z', question_count: 7, option_count: 14, normalization_required: false, automatic_verification_advanced: false,
        bank_revisions: descriptor.registered_banks.map((b: any) => ({ bank_id: b.bank_id, code: b.code, bank_revision_id: b.bank_id, normalization_version: 1, normalized_sha256: 'c'.repeat(64), question_count: 1 })) };
      return { data: status(), error: null };
    }
    throw new Error('Unexpected RPC');
  });
  const userRpc = vi.fn(async () => ({ data: { sources: [{ id: sid, parser: 'energy-xlsx', trusted_anchor_rule: 'energy-xlsx', page_url: 'https://www.gosnadzor.ru/energy/', document_url: 'https://www.gosnadzor.ru/file.xlsx' }] }, error: deny ? { code: '42501' } : null }));
  const getUser = vi.fn(async () => ({ data: { user: { id: changeActor ? sid : actor, role: 'authenticated' as string | undefined } }, error: null }));
  const download = vi.fn((path: string) => { expect(path).toBe(descriptor.original_path); return { asStream: async () => ({ error: null, data: new ReadableStream({ start(c) { c.enqueue(wrongBytes ? new Uint8Array([0]) : bytes); c.close(); } }) }) }; });
  const prepared = await buildPrivateNormalizationPlan(banks, hash, new Map(descriptor.registered_banks.map((b: any) => [b.code, b.bank_id])));
  const normalize = vi.fn(() => ({ manifest: prepared.manifest, chunks: prepared.chunks.map((c,i) => ({ ...c, asset: `${i}.json` })) }));
  const readChunk = vi.fn(async (chunk: {bankCode:string;ordinal:number}) => prepared.chunks.find(c => c.bankCode === chunk.bankCode && c.ordinal === chunk.ordinal)!.text);
  const work = { service: { rpc: serviceRpc, storage: { from: (bucket: string) => { expect(bucket).toBe('rtn-sources'); return { download }; } } }, user: () => ({ auth: { getUser }, rpc: userRpc }), plan: normalize, readChunk };
  const handler = createPrivateNormalizationHandler({ createWork: () => work as never, now: () => clock });
  const call = (body: any = { action: 'prepare', sourceRevisionId: revision, requestId, expectedSourceGeneration: 1, expectedOriginalSha256: hash }, authorization = 'Bearer real-session') => handler(new Request('https://api.example.test/rtn-normalize-private', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) }, body: JSON.stringify(body) }));
  async function finish(body?: any) {
    let response = await call(body);
    for (let i=0; response.status === 202 && i<8; i++) {
      const current = await response.json();
      response = await call({action:'resume',sourceRevisionId:revision,requestId:current.stage.request_id,stageId:current.stage.stage_id,expectedSourceGeneration:1,expectedOriginalSha256:hash});
    }
    return response;
  }
  return { call, finish, handler, hash, banks, descriptor, serviceRpc, userRpc, getUser, normalize, readChunk, download, getStage: () => stage,
    change: (v: { deny?: boolean; actor?: boolean; bytes?: boolean; yieldAfter?: number }) => { if (v.deny !== undefined) deny = v.deny; if (v.actor !== undefined) changeActor = v.actor; if (v.bytes !== undefined) wrongBytes = v.bytes; if (v.yieldAfter !== undefined) yieldAfter = v.yieldAfter; } };
}
describe('genuine-admin private normalization boundary', () => {
  it('denies anonymous requests before any private work', async () => {
    const f = await fixture(); expect((await f.call({}, '')).status).toBe(401); expect(f.serviceRpc).not.toHaveBeenCalled(); expect(f.download).not.toHaveBeenCalled();
  });
  it('rejects non-user or missing roles from the verified user response before the service guard', async () => {
    for (const role of [undefined, 'anon', 'service_role']) {
      const f = await fixture(); f.getUser.mockResolvedValue({ data: { user: { id: actor, role } }, error: null });
      expect((await f.call()).status).toBe(401); expect(f.serviceRpc).not.toHaveBeenCalled(); expect(f.download).not.toHaveBeenCalled();
    }
  });
  it('rejects a client actor/path injection instead of trusting it', async () => {
    const f = await fixture(); const r = await f.call({ action: 'status', sourceRevisionId: revision, p_actor_uid: sid, original_path: 'elsewhere' });
    expect(r.status).toBe(400); expect(f.serviceRpc).not.toHaveBeenCalled();
  });
  it('stages all seven banks, finalizes once and exposes only safe status/receipt fields', async () => {
    const f = await fixture(); const r = await f.finish(); expect(r.status).toBe(200); const data = await r.json();
    expect(data.stage.status).toBe('committed'); expect(data.stage.final_receipt.bank_revisions).toHaveLength(7);
    expect(f.serviceRpc.mock.calls.filter(([n]) => n === 'stage_rtn_private_normalization_chunk')).toHaveLength(7);
    expect(f.serviceRpc.mock.calls.filter(([n]) => n === 'finalize_rtn_private_normalization')).toHaveLength(1);
    expect(JSON.stringify(data)).not.toMatch(/original_path|bucket|NEVER_PUBLIC|raw_questions|Официальный исходный/);
    expect(data.stage.final_receipt.automatic_verification_advanced).toBe(false);
    expect(f.userRpc).not.toHaveBeenCalled();
    expect(f.serviceRpc.mock.calls[0][1]).toMatchObject({ p_request_id: null, p_stage_id: null });
  });
  it('yields bounded progress and resumes only the missing chunks under the same request', async () => {
    const f = await fixture(); f.change({ yieldAfter: 1 }); const first = await f.call(); expect(first.status).toBe(202);
    expect((await first.json()).stage.counts.received_chunks).toBe(1);
    f.change({ yieldAfter: 0 }); const second = await f.finish({ action: 'resume', sourceRevisionId: revision, requestId, stageId, expectedSourceGeneration: 1, expectedOriginalSha256: f.hash });
    expect(second.status).toBe(200); expect((await second.json()).stage.status).toBe('committed');
    const staged = f.serviceRpc.mock.calls.filter(([n]) => n === 'stage_rtn_private_normalization_chunk'); expect(staged).toHaveLength(7);
    expect(new Set(staged.map(([, a]) => a.p_bank_code)).size).toBe(7);
  });
  it('replays a committed receipt without downloading or parsing again', async () => {
    const f = await fixture(); await f.finish(); f.download.mockClear(); f.normalize.mockClear(); f.serviceRpc.mockClear();
    const r = await f.call(); expect(r.status).toBe(200); expect((await r.json()).stage.status).toBe('committed');
    expect(f.download).not.toHaveBeenCalled(); expect(f.normalize).not.toHaveBeenCalled(); expect(f.serviceRpc).toHaveBeenCalledTimes(1);
  });
  it('rejects a changed parser even before returning a committed result', async () => {
    const f = await fixture(); await f.finish(); f.getStage().parser_revision = 'other-parser'; f.getStage().final_receipt.parser_revision = 'other-parser';
    expect((await f.call()).status).toBe(409);
  });
  it('projects a readonly old-parser committed receipt as historical without changing its stored fields', async () => {
    const f = await fixture(); await f.finish(); const old = f.getStage(); old.parser_revision = 'energy-xlsx-v0:old-parser'; old.final_receipt.parser_revision = old.parser_revision; const oldRow = structuredClone(old); f.download.mockClear();
    const r = await f.call({ action: 'status', sourceRevisionId: revision }); const data = await r.json();
    expect(r.status).toBe(200); expect(data.stage.still_current).toBe(false); expect(data.stage.final_receipt).toEqual(oldRow.final_receipt); expect(old).toEqual(oldRow); expect(old.still_current).toBe(true); expect(f.download).not.toHaveBeenCalled();
  });
  it('never starts stale-source or active-source-check work', async () => {
    const f = await fixture(); f.descriptor.currentness = false; expect((await f.call()).status).toBe(409); expect(f.download).not.toHaveBeenCalled();
    f.descriptor.currentness = true; f.descriptor.source_busy = true; expect((await f.call()).status).toBe(409); expect(f.normalize).not.toHaveBeenCalled();
  });
  it('validates the trusted private-object descriptor and hash before parsing', async () => {
    const f = await fixture(); f.descriptor.original_path = 'foreign/file.xlsx'; expect((await f.call()).status).toBe(503); expect(f.download).not.toHaveBeenCalled();
    f.descriptor.original_path = `${sid}/${f.hash}.xlsx`; f.change({ bytes: true }); expect((await f.call()).status).toBe(409); expect(f.normalize).not.toHaveBeenCalled();
  });
  it('uses the locked status admin guard before private bytes and every mutation', async () => {
    const f = await fixture(); f.change({ deny: true });
    expect((await f.call()).status).toBe(403); expect(f.download).not.toHaveBeenCalled(); expect(f.userRpc).not.toHaveBeenCalled();
    f.change({ deny: false }); const plan = f.normalize(); f.normalize.mockImplementationOnce(() => { f.change({ deny: true }); return plan; });
    expect((await f.call()).status).toBe(403); expect(f.getStage()).toBeNull(); expect(f.serviceRpc.mock.calls.some(([n]) => n === 'stage_rtn_private_normalization_chunk')).toBe(false);
  });
  it('rejects an A.1 parser descriptor without downloading or selecting its normalizer', async () => {
    const f = await fixture(); f.descriptor.parser = 'industrial-pdf'; expect((await f.call()).status).toBe(503);
    expect(f.download).not.toHaveBeenCalled(); expect(f.normalize).not.toHaveBeenCalled();
  });
  it('starts a new explicit request after an expired own stage, without reviving that request', async () => {
    const f = await fixture(); f.change({ yieldAfter: 1 }); await f.call(); const old = f.getStage(); old.status = 'aborted'; old.error_code = 'rtn_private_normalization_expired'; f.change({ yieldAfter: 0 });
    const r = await f.finish({ action: 'prepare', sourceRevisionId: revision, requestId: sid, expectedSourceGeneration: 1, expectedOriginalSha256: f.hash });
    expect(r.status).toBe(200); expect((await r.json()).stage.request_id).toBe(sid); expect(old.request_id).toBe(requestId); expect(old.status).toBe('aborted');
  });
  it('allows only a new explicit prepare after an old-parser terminal stage', async () => {
    const f = await fixture(); f.change({ yieldAfter: 1 }); await f.call(); const old = f.getStage(); old.status = 'aborted'; old.error_code = 'rtn_private_normalization_expired'; old.parser_revision = 'energy-xlsx-v0:old-parser'; const oldRow = structuredClone(old); f.change({ yieldAfter: 0 });
    const r = await f.finish({ action: 'prepare', sourceRevisionId: revision, requestId: sid, expectedSourceGeneration: 1, expectedOriginalSha256: f.hash });
    expect(r.status).toBe(200); const data = await r.json(); expect(data.stage.request_id).toBe(sid); expect(data.stage.parser_revision).toBe(PRIVATE_NORMALIZATION_PARSER); expect(old).toEqual(oldRow);
    expect(f.serviceRpc.mock.calls.filter(([n]) => n === 'begin_rtn_private_normalization').at(-1)![1].p_manifest.parser_revision).toBe(PRIVATE_NORMALIZATION_PARSER);
  });
  it('does not resume or revive an old-parser active or terminal request', async () => {
    for (const mode of ['active', 'resume_terminal', 'same_prepare_terminal']) {
      const f = await fixture(); f.change({ yieldAfter: 1 }); await f.call(); const old = f.getStage(); old.parser_revision = 'energy-xlsx-v0:old-parser';
      if (mode !== 'active') { old.status = 'aborted'; old.error_code = 'rtn_private_normalization_expired'; }
      const oldRow = structuredClone(old); f.download.mockClear(); f.normalize.mockClear();
      const r = await f.call({ action: mode === 'same_prepare_terminal' ? 'prepare' : 'resume', sourceRevisionId: revision, requestId, stageId, expectedSourceGeneration: 1, expectedOriginalSha256: f.hash });
      expect(r.status).toBe(409); expect(f.download).not.toHaveBeenCalled(); expect(f.normalize).not.toHaveBeenCalled(); expect(old).toEqual(oldRow);
    }
  });
  it('does not turn a different request id into a second active stage', async () => {
    const f = await fixture(); f.change({ yieldAfter: 1 }); await f.call(); f.normalize.mockClear();
    const r = await f.call({ action: 'prepare', sourceRevisionId: revision, requestId: sid, expectedSourceGeneration: 1, expectedOriginalSha256: f.hash });
    expect(r.status).toBe(409); expect(f.normalize).not.toHaveBeenCalled();
  });
  it('fails closed on capability drift without private-object access', async () => {
    const f = await fixture(); f.serviceRpc.mockResolvedValueOnce({ data: { capability: { ...cap, max_stage_bytes: 67108864 }, descriptor: f.descriptor, stage: null, replayed: false, error_code: null }, error: null });
    expect((await f.call()).status).toBe(503); expect(f.download).not.toHaveBeenCalled();
  });
  it('hard-stops after one actual chunk per invocation and finalizes separately without refetching accepted chunks', async () => {
    const f = await fixture();
    for (let i=1;i<=7;i++) {
      const response = i===1 ? await f.call() : await f.call({action:'resume',sourceRevisionId:revision,requestId,stageId,expectedSourceGeneration:1,expectedOriginalSha256:f.hash});
      expect(response.status).toBe(202); expect((await response.json()).stage.counts.received_chunks).toBe(i);
      expect(f.readChunk).toHaveBeenCalledTimes(i);
      expect(f.serviceRpc.mock.calls.filter(([name]) => name==='finalize_rtn_private_normalization')).toHaveLength(0);
    }
    const final = await f.call({action:'resume',sourceRevisionId:revision,requestId,stageId,expectedSourceGeneration:1,expectedOriginalSha256:f.hash});
    expect(final.status).toBe(200); expect((await final.json()).stage.status).toBe('committed'); expect(f.readChunk).toHaveBeenCalledTimes(7);
  });
  it('fails closed for an uncompiled future original after source binding, without stage or asset work', async () => {
    const f = await fixture(); f.normalize.mockImplementationOnce(() => {throw new Error('RTN_PRIVATE_NORMALIZATION_SOURCE_PLAN_REQUIRED');});
    const response=await f.call(); expect(response.status).toBe(409); expect((await response.json()).error).toBe('RTN_PRIVATE_NORMALIZATION_SOURCE_PLAN_REQUIRED');
    expect(f.getStage()).toBeNull(); expect(f.readChunk).not.toHaveBeenCalled(); expect(f.download).toHaveBeenCalledTimes(1);
  });
});
