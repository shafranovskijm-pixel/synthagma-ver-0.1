// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeCheck, type CheckClaim, type WorkerClient } from './check-worker';
import { sha256 } from './official-source';

// Transport fixture only: the capture path checks the signature, while the
// separate bounded extraction must still validate the complete ZIP/XML.
const workbook = new Uint8Array([0x50, 0x4b, 3, 4, 10, 20, 30, 40]);
const title = new TextEncoder().encode('%PDF-1.7\nsynthetic title');
const pageUrl = 'https://www.gosnadzor.ru/energy/energy/current/index.php';
const documentUrl = 'https://www.gosnadzor.ru/energy/energy/current/questions.xlsx';
const claim: CheckClaim = { run_id: 'capture-run', lease_token: 'private-lease', kind: 'daily', source: {
  id: 'energy-source', page_url: pageUrl, document_url: documentUrl,
  trusted_anchor_rule: 'energy-xlsx', parser: 'energy-xlsx', last_sha256: null,
} };
function fixture() {
  const upload = vi.fn().mockResolvedValue({ error: null });
  const download = vi.fn().mockResolvedValue({ data: new Blob([workbook]), error: null });
  const events: string[] = [];
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    events.push(name);
    return { data: { run_id: claim.run_id, status: (args.p_result as { status: string }).status }, error: null };
  });
  upload.mockImplementation(async () => { events.push('store'); return { error: null }; });
  const client = { rpc, storage: { from: vi.fn(() => ({ upload, download })) } } as unknown as WorkerClient;
  const fetcher = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('.xlsx')) return new Response(workbook, { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } });
    if (url.endsWith('.pdf')) return new Response(title, { headers: { 'content-type': 'application/pdf' } });
    return new Response('<a href="questions.xlsx">Перечень вопросов XLSX</a><a href="title.pdf">Титульный лист</a>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  return { client, rpc, upload, download, fetcher, events };
}
afterEach(() => vi.restoreAllMocks());

describe('energy HTTP capture is independent of bounded extraction', () => {
  it('commits the exact new original without invoking the full XLSX normalizer', async () => {
    const f = fixture(), normalize = vi.fn(async () => { throw new Error('PARSER_MUST_NOT_RUN'); });
    await executeCheck(f.client, claim, normalize, f.fetcher);
    const hash = await sha256(workbook);
    expect(normalize).not.toHaveBeenCalled();
    expect(f.events).toEqual(['store', 'complete_rtn_check']);
    expect(f.upload).toHaveBeenCalledWith(`energy-source/${hash}.xlsx`, workbook, { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', upsert: false });
    expect(f.rpc).toHaveBeenCalledTimes(1);
    expect(f.rpc.mock.calls[0][1]).toMatchObject({ p_run_id: claim.run_id, p_lease_token: claim.lease_token, p_result: {
      status: 'changed', sha256: hash, original_path: `energy-source/${hash}.xlsx`, byte_size: workbook.length,
      document_url: documentUrl, normalized_banks: [], http_status: 200,
      metadata: { normalization_required: true, official_answer_keys_supplied: false, dates_require_review: true },
    } });
    const result = f.rpc.mock.calls[0][1].p_result as any;
    expect(result.metadata.normalization_error).toBeUndefined();
    expect(result.metadata.effective_from).toBeUndefined();
    expect(result.metadata.approved_on).toBeUndefined();
  });
  it('keeps the real unchanged-HTTP path cheap and does not claim a new bank', async () => {
    const f = fixture(), normalize = vi.fn();
    await executeCheck(f.client, { ...claim, source: { ...claim.source, last_sha256: await sha256(workbook) } }, normalize, f.fetcher);
    expect(f.fetcher).toHaveBeenCalledTimes(2);
    expect(f.upload).not.toHaveBeenCalled(); expect(normalize).not.toHaveBeenCalled();
    const result = f.rpc.mock.calls[0][1].p_result as any;
    expect(result).toMatchObject({ status: 'unchanged', http_status: 200 });
    expect(result).not.toHaveProperty('normalized_banks');
    expect(result).not.toHaveProperty('original_path');
  });
  it('handles a stale SHA claim by verifying an existing original, without full expansion', async () => {
    const f = fixture(), normalize = vi.fn();
    f.upload.mockResolvedValue({ error: { statusCode: '409', message: 'The resource already exists' } } as never);
    await executeCheck(f.client, { ...claim, source: { ...claim.source, last_sha256: 'previous-sha' } }, normalize, f.fetcher);
    expect(f.download).toHaveBeenCalledTimes(1); expect(normalize).not.toHaveBeenCalled();
    expect(f.rpc.mock.calls[0][1].p_result).toMatchObject({ status: 'changed', normalized_banks: [], metadata: { normalization_required: true } });
  });
  it('does not claim a successful capture when immutable storage verification fails', async () => {
    const f = fixture(), normalize = vi.fn(); vi.spyOn(console, 'error').mockImplementation(() => {});
    f.upload.mockResolvedValue({ error: { statusCode: '409', message: 'The resource already exists' } } as never);
    f.download.mockResolvedValue({ data: new Blob(['different']), error: null });
    await executeCheck(f.client, claim, normalize, f.fetcher);
    expect(normalize).not.toHaveBeenCalled();
    expect(f.rpc.mock.calls[0][1].p_result).toEqual({ status: 'error', error: 'RTN_ORIGINAL_HASH_CONFLICT' });
  });
  it('preserves weekly approval-title provenance before the separately pending workbook', async () => {
    const f = fixture(), normalize = vi.fn();
    await executeCheck(f.client, { ...claim, kind: 'weekly' }, normalize, f.fetcher);
    expect(f.fetcher).toHaveBeenCalledTimes(3); expect(f.upload).toHaveBeenCalledTimes(2);
    expect(f.upload.mock.calls[0][0]).toBe(`energy-source/${await sha256(title)}.pdf`);
    expect(f.rpc.mock.calls[0][1].p_result).toMatchObject({ status: 'changed', normalized_banks: [], metadata: {
      observations: expect.arrayContaining([expect.objectContaining({ kind: 'approval_title', sha256: await sha256(title) })]),
    } });
    expect(normalize).not.toHaveBeenCalled();
  });
  it('records an official 403 once without alternate requests, upload, or invented HTTP200', async () => {
    const f = fixture(), normalize = vi.fn(); vi.spyOn(console, 'error').mockImplementation(() => {});
    f.fetcher.mockResolvedValue(new Response('Forbidden', { status: 403 }));
    await executeCheck(f.client, claim, normalize, f.fetcher);
    expect(f.fetcher).toHaveBeenCalledTimes(1); expect(f.upload).not.toHaveBeenCalled(); expect(normalize).not.toHaveBeenCalled();
    expect(f.rpc).toHaveBeenCalledTimes(1);
    expect(f.rpc.mock.calls[0][1].p_result).toEqual({ status: 'error', error: 'OFFICIAL_HTTP_403' });
  });
  it('propagates a lost completion lease after capture, without a second completion or parser retry', async () => {
    const f = fixture(), normalize = vi.fn();
    f.rpc.mockResolvedValue({ data: null, error: { code: '40001' } } as never);
    await expect(executeCheck(f.client, claim, normalize, f.fetcher)).rejects.toThrow('complete_rtn_check:40001');
    expect(f.upload).toHaveBeenCalledTimes(1); expect(f.rpc).toHaveBeenCalledTimes(1); expect(normalize).not.toHaveBeenCalled();
  });
});
