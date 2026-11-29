// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import * as XLSX from 'xlsx';
import { normalizeEnergy } from './energy-bank';
import { buildPrivateNormalizationPlan, normalizationJsonbBytes, PRIVATE_STAGE_BYTES } from './private-normalization-plan';
import { sha256 } from './official-source';

const codes = ['I', 'II', 'III', 'IV', 'V', 'V (непром. потребители)', 'VI'];
const bankIds = new Map(codes.map((s, i) => [`ENERGY-${s}`, `${String(i + 1).padStart(8, '0')}-1111-4111-8111-111111111111`]));
describe('bounded private-original normalization plan', () => {
  it('preserves all current official rows and metadata while splitting seven banks into bounded chunks', async () => {
    const bytes = await readFile(new URL('../../../../tests/energy-private/fixtures/energy-d7ff.xlsx', import.meta.url));
    const hash = await sha256(bytes); expect(hash).toBe('d7ff37b15a42d8d6a1b1a06542028871886d849c87d3be113871e247248a99db');
    const banks = await normalizeEnergy(XLSX.read(bytes, { type: 'buffer', cellNF: true, cellText: true, cellDates: false, bookVBA: false, WTF: true }), hash);
    const plan = await buildPrivateNormalizationPlan(banks, hash, bankIds);
    expect(plan.manifest).toMatchObject({ question_count: 3196, option_count: 11525, chunk_count: 17 });
    expect(plan.normalizedBytes + plan.manifestBytes).toBeLessThan(PRIVATE_STAGE_BYTES);
    for (const bank of banks) {
      const reconstructed = plan.chunks.filter(c => c.bankCode === bank.code).flatMap(c => JSON.parse(c.text));
      expect(reconstructed).toEqual(JSON.parse(JSON.stringify(bank.questions)));
    }
    for (const c of plan.chunks) {
      expect(c.rawBytes).toBeLessThanOrEqual(1000000);
      expect(normalizationJsonbBytes(JSON.parse(c.text))).toBeLessThanOrEqual(1500000);
      expect(Buffer.byteLength(JSON.stringify({ p_actor_uid: 'a'.repeat(36), p_stage_id: 'b'.repeat(36), p_parser_revision: 'p'.repeat(200), p_manifest_sha256: 'c'.repeat(64), p_bank_code: c.bankCode, p_chunk_ordinal: c.ordinal, p_chunk_json: c.text, p_chunk_sha256: c.sha256 }))).toBeLessThan(1750000);
    }
  }, 20000);
  it('budgets expanded JSONB numbers and rejects unrepresentable values', () => {
    expect(normalizationJsonbBytes(1e100)).toBe(101);
    expect(normalizationJsonbBytes({ a: 1e100 })).toBe(108);
    expect(() => normalizationJsonbBytes('\u0000')).toThrow();
    expect(() => normalizationJsonbBytes('\ud800')).toThrow();
    expect(() => normalizationJsonbBytes(Infinity)).toThrow();
  });
  it('rejects an incomplete bank set rather than staging a partial source', async () => {
    await expect(buildPrivateNormalizationPlan([], 'a'.repeat(64), bankIds)).rejects.toThrow();
    await expect(buildPrivateNormalizationPlan([], 'a'.repeat(64), new Map())).rejects.toThrow();
  });
});
