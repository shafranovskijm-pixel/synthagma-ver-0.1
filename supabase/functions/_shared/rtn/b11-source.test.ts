// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { B11_ORIGINAL_SHA256, B11_SOURCE_DESCRIPTOR } from './b11-source-descriptor.ts';
import { A1_ORIGINAL_SHA256, pinnedIndustrialPdfBanks } from './pinned-industrial-pdf-bank.ts';
import { discoverB11Section, discoverDocument, type SourceDescriptor } from './official-source.ts';
import { INITIAL_RTN_SOURCES } from './source-catalog.ts';
import questions from './data/b11-3958886072a2.json' with { type: 'json' };
import manifest from './data/b11-3958886072a2.manifest.json' with { type: 'json' };
import a1Questions from './data/a1-69349ffd5013.json' with { type: 'json' };

const category = B11_SOURCE_DESCRIPTOR.page_url;
const document = B11_SOURCE_DESCRIPTOR.document_url;
const label = 'Б.1.1. Эксплуатация химически опасных производственных объектов';
const categoryLabel = 'Требования промышленной безопасности в химической, нефтехимической и нефтегазоперерабатывающей промышленности';
const source = { parser: 'industrial-pdf', trusted_anchor_rule: 'b1-1' } as const;

describe('reviewed closed B1.1 source extraction', () => {
  it('binds all176 source-only records to the exact reviewed public-data manifest', async () => {
    const bytes = await readFile(new URL('./data/b11-3958886072a2.json', import.meta.url));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(manifest.public_questions_data_sha256);
    expect(bytes.byteLength).toBe(manifest.public_questions_data_bytes);
    expect(createHash('sha256').update(JSON.stringify(questions)).digest('hex')).toBe(manifest.public_questions_compact_sha256);
    expect(questions.map(q => q.number)).toEqual(Array.from({ length: 176 }, (_, i) => i + 1));
    expect(new Set(questions.map(q => q.id)).size).toBe(176);
    for (const q of questions) {
      expect(q.source_pdf_sha256).toBe(B11_ORIGINAL_SHA256);
      expect(q.options).toEqual([]); expect(q.answer_reviewed).toBe(false); expect(q.official_options_present).toBe(false);
      for (const key of ['correct_option_ids','correct_answer','answer','key','evidence','raw_ocr_lines','source_images','path']) expect(q).not.toHaveProperty(key);
    }
    const data = JSON.stringify({ questions, manifest });
    expect(data).not.toMatch(/C:\\|C:\/|raw_ocr_lines|source_images|transcription_notes|node_modules/);
  });
  it('keeps numeric unknowns unknown and all six explicit2 instructions intact', () => {
    expect(questions.filter(q => q.expected_correct_count === 2).map(q => q.number)).toEqual([11,54,61,112,145,162]);
    expect(questions.filter(q => q.expected_correct_count === null)).toHaveLength(170);
    for (const n of [35,124]) expect(questions[n - 1]).toMatchObject({ expected_correct_count: null, source_instruction: { kind: 'all_correct', explicit_count: null } });
    expect(questions.filter(q => q.source_instruction.kind === 'choose_correct_variant')).toHaveLength(168);
    expect(questions.some(q => q.expected_correct_count === 1)).toBe(false);
  });
  it('preserves the q48 page boundary and declares the sole q35 scanmark normalization', () => {
    expect(questions[47].source_pages).toEqual([5,6]);
    expect(questions[91].source_pages).toEqual([9]); expect(questions[92].source_pages).toEqual([10]);
    expect(questions[34].text).toContain('? Укажите все правильные ответы.');
    expect(questions[34].text).not.toContain('? . Укажите');
    expect(questions[34].source_text_normalization).toMatchObject({ kind: 'uninterpretable_scan_mark_omitted', physical_page: 4, source_pdf_sha256: B11_ORIGINAL_SHA256 });
    expect(questions.filter(q => q.source_text_normalization)).toHaveLength(1);
    expect(manifest).toMatchObject({ approved_on: '2024-08-01', acquired_on: '2026-11-29', acquisition_is_not_new_edition: true, no_grading_or_legal_currentness_admission: true });
  });
  it('resolves only the exact B1rule/hash tuple and leaves A1own211 exact', () => {
    const banks = pinnedIndustrialPdfBanks(B11_ORIGINAL_SHA256, source) as { code: string; questions: unknown[] }[];
    expect(banks).toHaveLength(1); expect(banks[0].code).toBe('B.1.1'); expect(banks[0].questions).toEqual(questions);
    const a1 = pinnedIndustrialPdfBanks(A1_ORIGINAL_SHA256, { parser: 'industrial-pdf', trusted_anchor_rule: 'a1' }) as { questions: unknown[] }[];
    expect(a1[0].questions).toHaveLength(211); expect(a1[0].questions).toEqual(a1Questions);
  });
  it.each([
    [A1_ORIGINAL_SHA256, source],
    [B11_ORIGINAL_SHA256, { parser: 'industrial-pdf', trusted_anchor_rule: 'a1' }],
    ['a'.repeat(64), source],
    [B11_ORIGINAL_SHA256, { parser: 'energy-xlsx', trusted_anchor_rule: 'energy-xlsx' }],
  ] as const)('rejects cross-source or future hash without an extraction fallback (%s)', (hash, descriptor) => {
    expect(pinnedIndustrialPdfBanks(hash, descriptor)).toEqual([]);
  });
  it('keeps the source payload below existing transport caps without private proof artifacts', () => {
    const banks = pinnedIndustrialPdfBanks(B11_ORIGINAL_SHA256, source);
    expect(new TextEncoder().encode(JSON.stringify(banks)).byteLength).toBe(manifest.normalized_banks_compact_bytes);
    expect(manifest.normalized_banks_compact_bytes).toBeLessThan(1_500_000);
    expect(manifest.normalized_banks_JSONB_bytes).toBeLessThan(2_000_000);
    expect(INITIAL_RTN_SOURCES.map(s => s.code)).toEqual(['rtn-industrial-a1-public','rtn-energy-supervision-public','rtn-industrial-b1-1-public']);
    expect(INITIAL_RTN_SOURCES[2]).toEqual(B11_SOURCE_DESCRIPTOR);
  });
});

describe('B1.1 official-link selection, using observed-link fragments and synthetic negatives only', () => {
  it('selects the exact observed B1.1 filename and label while ignoring neighbors and NPA', () => {
    const fragment = `<h1>${categoryLabel}оружений</h1><a href="${document}">${label}</a>`
      + `<a href="Б.1.10 other.pdf">Б.1.10. Эксплуатация химически опасных производственных объектов</a>`
      + `<a href="Б.1.11 other.pdf">Б.1.11. Эксплуатация химически опасных производственных объектов</a>`
      + '<a href="НПА.docx">Перечень нормативных правовых актов</a>';
    expect(discoverDocument(fragment, category, 'b1-1')).toBe(document);
  });
  it('requires both exact code/title label and a matching filename within this category', () => {
    for (const fragment of [
      `<a href="other.pdf">${label}</a>`,
      `<a href="${document}">Б.1.10. Эксплуатация химически опасных производственных объектов</a>`,
      `<a href="${document}">Б.1.11. Эксплуатация химически опасных производственных объектов</a>`,
      `<a href="${document}">Перечень НПА</a>`,
      `<a href="https://example.test/Б.1.1.pdf">${label}</a>`,
    ]) expect(() => discoverDocument(fragment, category, 'b1-1')).toThrow('OFFICIAL_DOCUMENT_LINK_MISSING');
  });
  it('fails closed on zero or multiple distinct matching PDFs', () => {
    expect(() => discoverDocument('', category, 'b1-1')).toThrow('OFFICIAL_DOCUMENT_LINK_MISSING');
    const second = new URL(`archive/${decodeURIComponent(new URL(document).pathname.split('/').at(-1)!)}`, category).href;
    expect(() => discoverDocument(`<a href="${document}">${label}</a><a href="${second}">${label}</a>`, category, 'b1-1')).toThrow('OFFICIAL_AMBIGUOUS_DOCUMENT');
  });
  it('discovers only the clean category anchor, not the publisher H1 or unrelated Bcategories', () => {
    const catalog = new URL('../index.php', category).href;
    const fragment = `<h1>${categoryLabel}оружений</h1><a href="${category}">${categoryLabel}</a>`;
    expect(discoverB11Section(fragment, catalog)).toBe(category);
    expect(() => discoverB11Section(`<h1>${categoryLabel}</h1>`, catalog)).toThrow('OFFICIAL_B11_SECTION_AMBIGUOUS');
    expect(() => discoverB11Section(`<a href="${category}">${categoryLabel}</a><a href="${new URL('second/index.php', category).href}">${categoryLabel}</a>`, catalog)).toThrow('OFFICIAL_B11_SECTION_AMBIGUOUS');
  });
});
