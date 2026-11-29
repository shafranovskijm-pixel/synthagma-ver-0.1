import index from './data/energy-d7ff-private-plan.json' with { type: 'json' };
import { sha256 } from './official-source.ts';
import { PRIVATE_NORMALIZATION_PARSER, type PrivateNormalizationManifest } from './private-normalization-plan.ts';

const ORIGIN = 'https://xn--80aaiswd0ak.xn--p1ai';
export type CompiledChunk = { bankCode: string; ordinal: number; sha256: string; rawBytes: number; asset: string };
export type CompiledPlan = { manifest: PrivateNormalizationManifest; chunks: CompiledChunk[] };
const invalid = (): never => { throw new Error('RTN_PRIVATE_NORMALIZATION_COMPILED_PLAN_INVALID'); };

/** A reviewed extraction of this one exact official original, not a live checker
 * or an answer key. Unknown originals fail closed and require another review. */
export function compiledPrivatePlan(sourceSha: string, bankIds: Map<string, string>): CompiledPlan {
  if (sourceSha !== index.source_sha256) throw new Error('RTN_PRIVATE_NORMALIZATION_SOURCE_PLAN_REQUIRED');
  if (index.manifest.parser_revision !== PRIVATE_NORMALIZATION_PARSER || index.manifest.source_sha256 !== sourceSha
    || bankIds.size !== 7 || index.manifest.banks.length !== 7 || index.chunks.length !== 17) return invalid();
  const banks = index.manifest.banks.map(b => {
    const id = bankIds.get(b.code);
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return invalid();
    return { ...b, bank_id: id };
  });
  return { manifest: { ...index.manifest, banks }, chunks: index.chunks.map(c => ({ ...c })) };
}

/** One immutable public source-only asset, never a caller URL/path or credentialed
 * request. No aggregate JSON parsing, XLSX dependency or official-publisher fetch. */
export async function readCompiledPrivateChunk(chunk: CompiledChunk, fetcher: typeof fetch, signal: AbortSignal): Promise<string> {
  const known = index.chunks.find(c => c.bankCode === chunk.bankCode && c.ordinal === chunk.ordinal);
  if (!known || Object.keys(known).some(k => known[k as keyof typeof known] !== chunk[k as keyof CompiledChunk])
    || !/^\d{2}-[0-9a-f]{64}\.json$/.test(known.asset) || known.rawBytes > 1_000_000) return invalid();
  const url = ORIGIN + index.asset_prefix + known.asset;
  const response = await fetcher(url, { method: 'GET', credentials: 'omit', redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
  if (response.status !== 200 || response.redirected || !response.body
    || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) return invalid();
  const declared = response.headers.get('content-length');
  // A compressed HTTP representation can have a different Content-Length.
  // The decoded stream below is independently capped, sized and SHA-verified.
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > 1_000_000)) return invalid();
  const reader = response.body.getReader(), parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      if (signal.aborted) return invalid();
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > known.rawBytes || size > 1_000_000) return invalid();
      parts.push(part.value);
    }
  } finally { try { await reader.cancel(); } catch { /* Preserve the original failure. */ } reader.releaseLock(); }
  if (size !== known.rawBytes) return invalid();
  const bytes = new Uint8Array(size); let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  if (await sha256(bytes) !== known.sha256) return invalid();
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
