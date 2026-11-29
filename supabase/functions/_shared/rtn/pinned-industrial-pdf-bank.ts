import a1Questions from './data/a1-69349ffd5013.json' with { type: 'json' };
import b11Questions from './data/b11-3958886072a2.json' with { type: 'json' };
import b11Extraction from './data/b11-3958886072a2.manifest.json' with { type: 'json' };
import { B11_EXTRACTION_REVISION, B11_ORIGINAL_SHA256, B11_SOURCE_RULE } from './b11-source-descriptor.ts';
import type { SourceDescriptor } from './official-source.ts';

export const A1_ORIGINAL_SHA256 = '69349ffd501308449e68a7f46caf416808faec2795ae72f8f424f7eea9d49bcc';

/** The hash is computed from the verified original by the existing worker or
 * private-upload path. This closed registry never parses a PDF or fetches it.
 * Unknown future bytes are captured first and await another reviewed extraction. */
export function pinnedIndustrialPdfBanks(hash: string, source: Pick<SourceDescriptor, 'parser' | 'trusted_anchor_rule'>): unknown[] {
  if (source.parser !== 'industrial-pdf') return [];
  if (source.trusted_anchor_rule === 'a1' && hash === A1_ORIGINAL_SHA256) {
    return [{ code: 'A.1', title: 'Основы промышленной безопасности', domain: 'industrial-safety', questions: a1Questions }];
  }
  if (source.trusted_anchor_rule !== B11_SOURCE_RULE || hash !== B11_ORIGINAL_SHA256) return [];
  if (b11Extraction.schema !== 'rtn-pinned-industrial-pdf-extraction-v1'
    || b11Extraction.extraction_revision !== B11_EXTRACTION_REVISION
    || b11Extraction.source_rule !== B11_SOURCE_RULE || b11Extraction.original_sha256 !== hash
    || b11Extraction.bank_code !== 'B.1.1' || b11Extraction.question_count !== 176
    || b11Extraction.original_bytes !== 639167 || b11Questions.length !== 176) {
    throw new Error('RTN_B11_EXTRACTION_PIN_MISMATCH');
  }
  return [{ code: 'B.1.1', title: b11Extraction.bank_title, domain: 'industrial-safety', questions: b11Questions }];
}
