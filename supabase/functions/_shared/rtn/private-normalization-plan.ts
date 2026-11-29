import { sha256 } from './official-source.ts';

export const PRIVATE_NORMALIZATION_VERSION = 'rtn-private-normalization-v1';
export const PRIVATE_NORMALIZATION_PARSER = 'energy-xlsx-v1:61acac598edeabf9f1368825517ed14ea231994e';
export const PRIVATE_STAGE_BYTES = 16 * 1024 * 1024;
export const PRIVATE_CHUNK_BYTES = 1_000_000;
export const PRIVATE_CHUNK_JSONB_BYTES = 1_500_000;
export const PRIVATE_MAX_CHUNKS = 32;
const encoder = new TextEncoder();
const record = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = (): never => { throw new Error('RTN_PRIVATE_NORMALIZATION_INVALID_PLAN'); };
export const utf8Bytes = (text: string) => encoder.encode(text).byteLength;

/** Same JSONB text expansion rules as the bounded manual-upload boundary.
 * This is a conservative client-side preflight; SQL independently measures it. */
export function normalizationJsonbBytes(value: unknown, depth = 0): number {
  if (depth > 32) return fail();
  if (value === null) return 4;
  if (typeof value === 'boolean') return value ? 4 : 5;
  if (typeof value === 'string') {
    if (/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)) return fail();
    return utf8Bytes(JSON.stringify(value));
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const text = JSON.stringify(value), m = /^(-?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(text);
    if (!m) return text.length;
    const digits = m[2].length + (m[3]?.length || 0), position = m[2].length + Number(m[4]);
    return m[1].length + (position <= 0 ? 2 - position + digits : position >= digits ? position : digits + 1);
  }
  if (Array.isArray(value)) return 2 + value.reduce((n, v, i) => n + (i ? 2 : 0) + normalizationJsonbBytes(v, depth + 1), 0);
  if (record(value)) return 2 + Object.entries(value).reduce((n, [k, v], i) => n + (i ? 2 : 0)
    + normalizationJsonbBytes(k, depth + 1) + 2 + normalizationJsonbBytes(v, depth + 1), 0);
  return fail();
}

export type NormalizationChunk = { bankCode: string; ordinal: number; text: string; sha256: string; rawBytes: number };
export type PrivateNormalizationManifest = {
  version: string; parser_revision: string; source_sha256: string;
  question_count: number; option_count: number; chunk_count: number;
  banks: { bank_id: string; code: string; title: string; domain: string; sheet: string;
    question_count: number; option_count: number; question_ids_sha256: string;
    chunks: { ordinal: number; sha256: string; raw_bytes: number; question_count: number;
      option_count: number; first_source_row: number; last_source_row: number }[] }[];
};
type OfficialQuestion = { id: string; number: number; text: string; options: { id: string; text: string; source: Record<string, unknown> }[]; source: Record<string, unknown> } & Record<string, unknown>;

function sourceQuestion(value: unknown, sourceSha: string, sheet: string): OfficialQuestion {
  if (!record(value) || typeof value.id !== 'string' || !/^[0-9a-f]{64}$/.test(value.id)
    || !Number.isInteger(value.number) || Number(value.number) < 1 || Number(value.number) > 9999999
    || typeof value.text !== 'string' || !value.text.trim() || value.text.length > 30000
    || !record(value.source) || value.source.workbook_sha256 !== sourceSha || value.source.sheet !== sheet
    || !Number.isInteger(value.source.row) || Number(value.source.row) < 1 || value.source.cell !== `B${value.source.row}`
    || !Array.isArray(value.options) || value.options.length < 2 || value.options.length > 30
    || ['correct_option_ids', 'correct_answer', 'answer', 'is_correct', 'key', 'evidence'].some(k => Object.hasOwn(value, k))) return fail();
  const ids = new Set<string>(); let lastRow = Number(value.source.row);
  for (const option of value.options) {
    if (!record(option) || typeof option.id !== 'string' || !/^[0-9a-f]{64}$/.test(option.id) || ids.has(option.id)
      || typeof option.text !== 'string' || !option.text.trim() || option.text.length > 10000
      || !record(option.source) || option.source.workbook_sha256 !== sourceSha || option.source.sheet !== sheet
      || !Number.isInteger(option.source.row) || Number(option.source.row) <= lastRow || option.source.cell !== `B${option.source.row}`
      || ['is_correct', 'correct', 'answer', 'key'].some(k => Object.hasOwn(option, k))) return fail();
    ids.add(option.id); lastRow = Number(option.source.row);
  }
  return value as OfficialQuestion;
}

/** Runs only on the server's pinned private-original parser output, never user JSON. */
export async function buildPrivateNormalizationPlan(raw: unknown, sourceSha: string, bankIds: Map<string, string>) {
  if (!Array.isArray(raw) || raw.length !== 7 || bankIds.size !== 7 || !/^[0-9a-f]{64}$/.test(sourceSha)) return fail();
  const manifest: PrivateNormalizationManifest = { version: PRIVATE_NORMALIZATION_VERSION, parser_revision: PRIVATE_NORMALIZATION_PARSER,
    source_sha256: sourceSha, question_count: 0, option_count: 0, chunk_count: 0, banks: [] };
  const chunks: NormalizationChunk[] = [], bankCodes = new Set<string>(), allIds = new Set<string>(), allOptionIds = new Set<string>();
  let normalizedBytes = 2;
  for (const bank of raw) {
    if (!record(bank) || typeof bank.code !== 'string' || bankCodes.has(bank.code) || !bankIds.has(bank.code)
      || typeof bank.title !== 'string' || !bank.title.trim() || bank.title.length > 1000
      || bank.domain !== 'energy_supervision_knowledge_check' || !Array.isArray(bank.questions)
      || bank.questions.length < 1 || bank.questions.length > 10000) return fail();
    bankCodes.add(bank.code);
    const sheet = bank.code.slice('ENERGY-'.length);
    if (!bank.code.startsWith('ENERGY-') || !sheet) return fail();
    // JSON round-trip one question at a time matches the exact RPC representation.
    const questions = bank.questions.map(q => sourceQuestion(JSON.parse(JSON.stringify(q)), sourceSha, sheet));
    const bm: PrivateNormalizationManifest['banks'][number] = { bank_id: bankIds.get(bank.code)!, code: bank.code, title: bank.title,
      domain: bank.domain, sheet, question_count: questions.length, option_count: 0, question_ids_sha256: '', chunks: [] };
    let current: OfficialQuestion[] = [], rawSize = 2, jsonbSize = 2, wireSize = 4, previousRow = 0;
    async function commit() {
      if (!current.length) return;
      const text = JSON.stringify(current), hash = await sha256(encoder.encode(text)), ordinal = bm.chunks.length;
      const entry = { ordinal, sha256: hash, raw_bytes: utf8Bytes(text), question_count: current.length,
        option_count: current.reduce((n, q) => n + q.options.length, 0), first_source_row: Number(current[0].source.row), last_source_row: Number(current.at(-1)!.source.row) };
      if (entry.raw_bytes > PRIVATE_CHUNK_BYTES || normalizationJsonbBytes(current) > PRIVATE_CHUNK_JSONB_BYTES) return fail();
      bm.chunks.push(entry); chunks.push({ bankCode: bm.code, ordinal, text, sha256: hash, rawBytes: entry.raw_bytes });
      if (chunks.length > PRIVATE_MAX_CHUNKS) return fail();
      current = []; rawSize = 2; jsonbSize = 2; wireSize = 4;
    }
    for (const q of questions) {
      if (allIds.has(q.id) || Number(q.source.row) <= previousRow) return fail();
      allIds.add(q.id); previousRow = Number(q.source.row);
      for (const option of q.options) { if (allOptionIds.has(option.id)) return fail(); allOptionIds.add(option.id); }
      const questionText = JSON.stringify(q), n = utf8Bytes(questionText), j = normalizationJsonbBytes(q);
      const wire = utf8Bytes(JSON.stringify(questionText)) - 2;
      if (n + 2 > PRIVATE_CHUNK_BYTES || j + 2 > PRIVATE_CHUNK_JSONB_BYTES || wire + 4 > 1_741_808) return fail();
      if (current.length && (rawSize + 1 + n > PRIVATE_CHUNK_BYTES || jsonbSize + 2 + j > PRIVATE_CHUNK_JSONB_BYTES || wireSize + 1 + wire > 1_741_808)) await commit();
      wireSize += (current.length ? 1 : 0) + wire;
      rawSize += (current.length ? 1 : 0) + n; jsonbSize += (current.length ? 2 : 0) + j;
      current.push(q); bm.option_count += q.options.length;
    }
    await commit();
    bm.question_ids_sha256 = await sha256(encoder.encode(questions.map(q => q.id).join('\n')));
    manifest.banks.push(bm); manifest.question_count += bm.question_count; manifest.option_count += bm.option_count;
    normalizedBytes += (manifest.banks.length > 1 ? 2 : 0) + normalizationJsonbBytes({ code: bank.code, title: bank.title, domain: bank.domain, questions });
    if (normalizedBytes > PRIVATE_STAGE_BYTES) return fail();
  }
  manifest.chunk_count = chunks.length;
  const manifestBytes = normalizationJsonbBytes(manifest);
  if (manifestBytes > 65536 || normalizedBytes + manifestBytes > PRIVATE_STAGE_BYTES) return fail();
  return { manifest, chunks, normalizedBytes, manifestBytes };
}
