// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { executeCheck, type CheckClaim, type WorkerClient } from './check-worker.ts';
import { createRtnSourceUploadHandler, RTN_UPLOAD_FILE_BYTES, type SourceUploadWork } from './source-upload-handler.ts';
import { B93_SOURCE_DESCRIPTOR } from './b93-source-descriptor.ts';
import { pinnedIndustrialPdfBanks } from './pinned-industrial-pdf-bank.ts';
import { sha256 } from './official-source.ts';

const actor = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const sid = '11111111-1111-4111-8111-111111111111';
const requestId = '22222222-2222-4222-8222-222222222222';
const source = { id: sid, page_url: B93_SOURCE_DESCRIPTOR.page_url, document_url: B93_SOURCE_DESCRIPTOR.document_url, parser: 'industrial-pdf', trusted_anchor_rule: 'b9-3', last_sha256: null } as const;
const metadata = { sourceId: sid, intakeRequestId: requestId, expectedSourceGeneration: 0, publicationPageUrl: source.page_url, documentUrl: source.document_url, attestationVersion: 'official-current-location-v1' };
const futurePDF = new TextEncoder().encode('%PDF-new-B1-original-awaiting-reviewed-extraction');

function uploadRig(descriptor: Record<string, unknown> = source, revokeAt = Infinity) {
  let checks = 0, uploads = 0, finals = 0; let stored = new Uint8Array(); let finalArgs: Record<string, unknown> | null = null;
  const work: SourceUploadWork = {
    user: () => ({
      auth: { getUser: async () => ({ data: { user: { id: actor } }, error: null }) },
      rpc: async () => {
        checks++;
        return checks >= revokeAt ? { data: null, error: { code: '42501', message: 'denied' } }
          : { data: { sources: [descriptor], manual_source_import_capability: { version: 'rtn-manual-intake-v1', attestation_version: 'official-current-location-v1', max_file_bytes: RTN_UPLOAD_FILE_BYTES } }, error: null };
      },
    }),
    normalize: async (_bytes, hash, claimed) => pinnedIndustrialPdfBanks(hash, claimed),
    service: {
      storage: { from: () => ({
        upload: async (_path, bytes, options) => { expect(options.upsert).toBe(false); uploads++; stored = bytes.slice(); return { error: null }; },
        download: () => ({ asStream: async () => ({ data: new ReadableStream({ start(c) { c.enqueue(stored); c.close(); } }), error: null }) }),
      }) },
      rpc: async (name, args = {}) => {
        expect(name).toBe('finalize_rtn_manual_source_import'); finals++; finalArgs = args;
        const f = args.p_file as { sha256: string; byte_size: number };
        return { data: { intake_id: '33333333-3333-4333-8333-333333333333', request_id: requestId, source_id: sid, revision_id: '44444444-4444-4444-8444-444444444444', sha256: f.sha256, byte_size: f.byte_size, received_at: '2026-11-29T20:00:00Z', acquisition_method: 'admin_upload', replayed: false, normalization_required: true, accepted_generation: 1, still_current: true, automatic_verification_advanced: false }, error: null };
      },
    },
  };
  return { handler: createRtnSourceUploadHandler({ createWork: () => work }), stats: () => ({ checks, uploads, finals, finalArgs }) };
}
function uploadRequest(extra: Record<string, unknown> = {}, authorization = 'Bearer test-genuine-session') {
  const body = new FormData(); body.append('file', new File([futurePDF], 'future-b93.pdf', { type: 'application/pdf' })); body.append('metadata', JSON.stringify({ ...metadata, ...extra }));
  return new Request('https://local.test/rtn-source-upload', { method: 'POST', headers: { authorization }, body });
}

describe('B93manual intake uses the existing private-original protocol', () => {
  it('accepts a new B1descriptor but honestly captures an unknown future original without normalizing it', async () => {
    const rig = uploadRig(); const response = await rig.handler(uploadRequest());
    expect(response.status).toBe(200);
    const receipt = await response.json(); expect(receipt).toMatchObject({ normalization_required: true, automatic_verification_advanced: false, acquisition_method: 'admin_upload' });
    const stats = rig.stats(); expect(stats.uploads).toBe(1); expect(stats.finals).toBe(1); expect(stats.checks).toBe(5);
    expect(stats.finalArgs).toMatchObject({ p_actor_uid: actor, p_source_id: sid, p_request_id: requestId, p_normalized_banks: [], p_file: { sha256: await sha256(futurePDF), original_verified: true } });
    expect(JSON.stringify(receipt)).not.toMatch(/original_path|p_actor_uid|test-genuine-session/);
  });
  it.each([
    { ...source, trusted_anchor_rule: 'energy-xlsx' },
    { ...source, parser: 'energy-xlsx', trusted_anchor_rule: 'b9-3' },
    { ...source, trusted_anchor_rule: 'b9-30' },
  ])('rejects unreviewed parser/rule pairs before storage (%j)', async bad => {
    const rig = uploadRig(bad); const response = await rig.handler(uploadRequest());
    expect(response.status).toBe(503); expect(rig.stats().uploads).toBe(0); expect(rig.stats().finals).toBe(0);
  });
  it('does not accept caller metadata overriding the source rule or normalized bank', async () => {
    const rig = uploadRig(); const response = await rig.handler(uploadRequest({ trusted_anchor_rule: 'a1', normalizedBanks: [] }));
    expect(response.status).toBe(400); expect(rig.stats().uploads).toBe(0);
  });
  it.each([{ http_status: 200 }, { automatic_verification_advanced: true }, { acquisition_method: 'automatic_http' }, { approved_on: '2026-12-04' }])('rejects caller claims of HTTP or official-date success (%j)', async extra => {
    const rig = uploadRig(); const response = await rig.handler(uploadRequest(extra));
    expect(response.status).toBe(400); expect(rig.stats().uploads).toBe(0); expect(rig.stats().finals).toBe(0);
  });
  it('keeps genuine-session and fresh actor/admin rechecks before the new descriptor can finalize', async () => {
    const unauth = uploadRig(); expect((await unauth.handler(uploadRequest({}, ''))).status).toBe(401); expect(unauth.stats().uploads).toBe(0);
    const revoked = uploadRig(source, 3); expect((await revoked.handler(uploadRequest())).status).toBe(403); expect(revoked.stats().uploads).toBe(0); expect(revoked.stats().finals).toBe(0);
  });
});

describe('B93weekly discovery and capture preserve the existing completion protocol', () => {
  it('reconciles the current catalogue and captures a new hash as pending extraction, without PDF/OCR work', async () => {
    const parent = 'https://www.gosnadzor.ru/service/list/Safety%20certification/';
    const catalog = new URL('voprosy-testirovaniya-s-1-sentyabrya-2024-g-/index.php', parent).href;
    const calls: string[] = [], completions: Record<string, unknown>[] = [], objects: string[] = [];
    const fetcher: typeof fetch = async input => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; calls.push(url);
      if (url === parent) return new Response(`<a href="${catalog}">Вопросы тестирования с 1 сентября 2024 г.</a>`, { status: 200 });
      if (url === catalog) return new Response(`<a href="${source.page_url}">Требования промышленной безопасности к подъемным сооружениям</a>`, { status: 200 });
      if (url === source.page_url) return new Response(`<h1>Требования промышленностиоружений</h1><a href="${source.document_url}">Б.9.3. Эксплуатация опасных производственных объектов, на которых используются подъемные сооружения</a>`, { status: 200 });
      if (url === source.document_url) return new Response(futurePDF, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
      throw new Error('UNEXPECTED_TEST_URL');
    };
    const client: WorkerClient = {
      storage: { from: () => ({ upload: async (path, _bytes, options) => { expect(options.upsert).toBe(false); objects.push(path); return { error: null }; }, download: async () => ({ data: null, error: null }) }) },
      rpc: async (name, args = {}) => { expect(name).toBe('complete_rtn_check'); completions.push(args.p_result as Record<string, unknown>); return { data: { run_id: requestId, status: 'changed' }, error: null }; },
    };
    const claim: CheckClaim = { run_id: requestId, lease_token: '55555555-5555-4555-8555-555555555555', kind: 'weekly', source };
    await executeCheck(client, claim, async (_b, hash, s) => pinnedIndustrialPdfBanks(hash, s), fetcher);
    expect(calls).toEqual([parent,catalog,source.page_url,source.document_url]);
    expect(objects).toEqual([`${sid}/${await sha256(futurePDF)}.pdf`]);
    expect(completions).toHaveLength(1); expect(completions[0]).toMatchObject({ status: 'changed', http_status: 200, normalized_banks: [], metadata: { source_rule: 'b9-3', normalization_required: true, official_answer_keys_supplied: false, dates_require_review: true } });
    expect(JSON.stringify(completions[0])).not.toContain('approved_on');
  });
});
