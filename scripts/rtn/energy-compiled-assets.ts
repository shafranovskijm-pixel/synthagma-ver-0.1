import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Plugin } from 'vite';
import * as XLSX from 'xlsx';
import index from '../../supabase/functions/_shared/rtn/data/energy-d7ff-private-plan.json';
import { normalizeEnergy, type EnergyWorkbook } from '../../supabase/functions/_shared/rtn/energy-bank';
import { buildPrivateNormalizationPlan } from '../../supabase/functions/_shared/rtn/private-normalization-plan';

const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

/** Build-time only, on the normal Node builder. Unknown/drifted source/parser
 * output fails the build, rather than emitting invented official questions. */
export async function createRtnEnergyCompiledAssets(root: string) {
  if (XLSX.version !== '0.18.5') throw new Error('RTN_COMPILED_XLSX_VERSION_DRIFT');
  const bytes = await readFile(path.join(root, 'tests/energy-private/fixtures/energy-d7ff.xlsx'));
  if (bytes.byteLength !== index.source_bytes || digest(bytes) !== index.source_sha256) throw new Error('RTN_COMPILED_ORIGINAL_DRIFT');
  // The exact original hash above is the one already bounded/CRC-validated by
  // the accepted parser fixture. No unsupported Node deflate-raw API is needed.
  const workbook = XLSX.read(bytes, { type: 'array', cellNF: true, cellText: true, cellDates: false, bookVBA: false, WTF: true });
  const banks = await normalizeEnergy(workbook as unknown as EnergyWorkbook, index.source_sha256);
  if (digest(JSON.stringify(banks)) !== index.canonical_sha256) throw new Error('RTN_COMPILED_CANONICAL_DRIFT');
  const ids = new Map(banks.map((b, i) => [b.code, `${String(i+1).padStart(8,'0')}-1111-4111-8111-111111111111`]));
  const plan = await buildPrivateNormalizationPlan(banks, index.source_sha256, ids);
  const actualTemplate = { ...plan.manifest, banks: plan.manifest.banks.map(({bank_id: _id, ...b}) => b) };
  if (JSON.stringify(actualTemplate) !== JSON.stringify(index.manifest) || plan.chunks.length !== index.chunks.length) throw new Error('RTN_COMPILED_MANIFEST_DRIFT');
  return plan.chunks.map((chunk, i) => {
    const expected = index.chunks[i];
    if (chunk.bankCode !== expected.bankCode || chunk.ordinal !== expected.ordinal || chunk.sha256 !== expected.sha256
      || chunk.rawBytes !== expected.rawBytes || digest(chunk.text) !== expected.sha256) throw new Error('RTN_COMPILED_CHUNK_DRIFT');
    return { fileName: index.asset_prefix.slice(1) + expected.asset, source: chunk.text };
  });
}

export function rtnEnergyCompiledAssets(root: string, capacitorBuild = false): Plugin {
  return {
    name: 'sintagma-reviewed-energy-source-assets', apply: 'build',
    async generateBundle() {
      // Only the public web host serves these assets to the server worker.
      if (capacitorBuild) return;
      const assets = await createRtnEnergyCompiledAssets(root);
      // All17 hashes are checked before the first emission.
      for (const asset of assets) this.emitFile({ type: 'asset', ...asset });
    },
  };
}
