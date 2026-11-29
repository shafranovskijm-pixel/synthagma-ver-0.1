import extraction from './data/b11-3958886072a2.manifest.json' with { type: 'json' };

// One reviewed app-owned source; not a generic industrial PDF or caller input.
export const B11_SOURCE_RULE = 'b1-1' as const;
export const B11_ORIGINAL_SHA256 = '3958886072a2f6781c29e4a23cbd6c9bc4cb6d6aa5590912bf50ffb55635ef53';
export const B11_EXTRACTION_REVISION = 'rtn-industrial-b11-pdf-v1';

export const B11_SOURCE_DESCRIPTOR = {
  code: 'rtn-industrial-b1-1-public', title: 'Б.1.1 — опубликованный перечень Ростехнадзора',
  page_url: extraction.source_page_url, document_url: extraction.document_url,
  trusted_anchor_rule: B11_SOURCE_RULE, parser: 'industrial-pdf' as const,
  banks: [{ code: 'B.1.1', title: extraction.bank_title, domain: 'industrial-safety' }],
};
