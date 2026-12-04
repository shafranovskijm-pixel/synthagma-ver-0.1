// @vitest-environment node
// Public title/URL fragments plus synthetic negatives only. No bank questions or keys.
import { describe, expect, it, vi } from 'vitest';
import { B93_CATALOGUE_LABEL_DATE, B93_OFFICIAL_FILE_EDITION_DATE, B93_ORIGINAL_SHA256, B93_QUESTION_COUNT, B93_SOURCE_APPROVAL_ORDER, B93_SOURCE_DESCRIPTOR } from './b93-source-descriptor.ts';
import { discoverB93Section, discoverDocument, officialUrl } from './official-source.ts';
import { pinnedIndustrialPdfBanks } from './pinned-industrial-pdf-bank.ts';
import { INITIAL_RTN_SOURCES } from './source-catalog.ts';
import { executeCheck, type CheckClaim, type WorkerClient } from './check-worker.ts';

const page = B93_SOURCE_DESCRIPTOR.page_url, document = B93_SOURCE_DESCRIPTOR.document_url;
const label = 'Б.9.3. Эксплуатация опасных производственных объектов, на которых используются подъемные сооружения';
const section = 'Требования промышленной безопасности к подъемным сооружениям';
describe('closed B9.3 registration and discovery metadata', () => {
  it('keeps catalogue date separate from unknown edition/approval and adds no corpus to bootstrap or normalizer', () => {
    expect(B93_CATALOGUE_LABEL_DATE).toBe('2024-09-01');
    expect(B93_OFFICIAL_FILE_EDITION_DATE).toBeNull(); expect(B93_SOURCE_APPROVAL_ORDER).toBeNull();
    expect(B93_QUESTION_COUNT).toBe(226);
    expect(pinnedIndustrialPdfBanks(B93_ORIGINAL_SHA256, { parser: 'industrial-pdf', trusted_anchor_rule: 'b9-3' })).toEqual([]);
    expect(INITIAL_RTN_SOURCES.map(s => s.code)).toEqual(['rtn-industrial-a1-public','rtn-energy-supervision-public','rtn-industrial-b1-1-public']);
    expect(B93_SOURCE_DESCRIPTOR).not.toHaveProperty('questions'); expect(B93_SOURCE_DESCRIPTOR).not.toHaveProperty('approved_on');
  });
  it('selects the exact B9.3 title and filename while ignoring neighbors and an unrelated NPA file', () => {
    const html = `<a href="${document}">${label}</a><a href="other.pdf">Б.9.30. Other</a><a href="npa.docx">Перечень НПА</a>`;
    expect(discoverDocument(html, page, 'b9-3')).toBe(document);
  });
  it.each([
    `<a href="other.pdf">${label}</a>`,
    `<a href="${document}">${label.replace('9.3.', '9.30.')}</a>`,
    `<a href="${document}">Перечень НПА</a>`,
    `<a href="https://example.test/source.pdf">${label}</a>`,
    `<a href="${document.replace('trebovaniya-promyshlennoy-bezopasnosti-k-podemnym-sooruzheniyam', 'other-category')}">${label}</a>`,
  ])('rejects a near miss without selecting an unrelated source', html => {
    expect(() => discoverDocument(html, page, 'b9-3')).toThrow('OFFICIAL_DOCUMENT_LINK_MISSING');
  });
  it('fails closed on zero or two distinct matching documents', () => {
    expect(() => discoverDocument('', page, 'b9-3')).toThrow('OFFICIAL_DOCUMENT_LINK_MISSING');
    const archive = new URL(`archive/${decodeURIComponent(new URL(document).pathname.split('/').at(-1)!)}`, page).href;
    expect(() => discoverDocument(`<a href="${document}">${label}</a><a href="${archive}">${label}</a>`, page, 'b9-3')).toThrow('OFFICIAL_AMBIGUOUS_DOCUMENT');
  });
  it('accepts only one exact category anchor, not an H1 or another category', () => {
    expect(discoverB93Section(`<h1>Unrelated</h1><a href="${page}">${section}</a>`, page)).toBe(page);
    expect(() => discoverB93Section(`<h1>${section}</h1>`, page)).toThrow('OFFICIAL_B93_SECTION_AMBIGUOUS');
    expect(() => discoverB93Section(`<a href="${page}">${section}</a><a href="${new URL('other/index.php',page).href}">${section}</a>`, page)).toThrow('OFFICIAL_B93_SECTION_AMBIGUOUS');
  });
  it.each(['http://www.gosnadzor.ru/x', 'https://example.test/x', `${page}?override=1`, `${page}#fragment`, 'https://user:pass@www.gosnadzor.ru/service/list/Safety%20certification/x'])('retains the existing closed official URL guard (%s)', url => {
    expect(() => officialUrl(url)).toThrow();
  });
});

describe('B9.3 failed automatic HTTP check never becomes manual/HTTP success', () => {
  it('commits one error with no 200, metadata or source success when publisher denies access', async () => {
    const completions: Record<string, unknown>[] = [], stored: string[] = [];
    const client: WorkerClient = {
      storage: { from: () => ({ upload: async path => { stored.push(path); return { error: null }; }, download: async () => ({ data: null, error: null }) }) },
      rpc: async (name, args = {}) => { expect(name).toBe('complete_rtn_check'); completions.push(args.p_result as Record<string, unknown>); return { data: { status: 'error' }, error: null }; },
    };
    const source = { id: '11111111-1111-4111-8111-111111111111', ...B93_SOURCE_DESCRIPTOR, last_sha256: null };
    const claim: CheckClaim = { source, run_id: '22222222-2222-4222-8222-222222222222', lease_token: '33333333-3333-4333-8333-333333333333', kind: 'daily' };
    const normalize = vi.fn(async () => []), log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await executeCheck(client, claim, normalize, async () => new Response('synthetic denial', { status: 403 }));
      expect(completions).toEqual([{ status: 'error', error: 'OFFICIAL_HTTP_403' }]);
      expect(stored).toEqual([]); expect(normalize).not.toHaveBeenCalled();
      expect(JSON.stringify(completions)).not.toMatch(/http_status|200|admin_upload|approved_on|effective_from/);
    } finally { log.mockRestore(); }
  });
});
