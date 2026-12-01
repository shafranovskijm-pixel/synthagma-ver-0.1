import { describe, expect, it, vi } from 'vitest';
import { CONTRACT_SIGNATURE_B64, CONTRACT_STAMP_B64 } from '../contractAssets';
import { DEFAULT_OPERATOR_REQUISITES } from '../operatorDetails';
vi.mock('@/hooks/useOperatorRequisites', () => ({ loadOperatorRequisites: () => { throw new Error('This synthetic test requires an explicit seller snapshot'); } }));
import { generateInvoiceHtml } from '../invoiceTemplate';
import { preparePrintHtml } from '@/utils/printHtmlSafety';

const draft = { invoiceNumber: 'QA-ASSETS-1', invoiceDate: '01.12.2026', buyerName: 'Синтетическая QA организация', planName: 'Старт', periodMonths: 1, amount: 0 };
const generate = () => generateInvoiceHtml(draft, DEFAULT_OPERATOR_REQUISITES);

describe('real invoice design uses self-contained built-in assets', () => {
  it.each(['signature', 'stamp'])('preserves the decoded real PNG while removing inline ASCII whitespace: %s', async kind => {
    const index = kind === 'signature' ? 0 : 1;
    const original = index === 0 ? CONTRACT_SIGNATURE_B64 : CONTRACT_STAMP_B64;
    const doc = new DOMParser().parseFromString(await generate(), 'text/html');
    const images = Array.from(doc.querySelectorAll('img'));
    expect(images).toHaveLength(2);
    const source = images[index].getAttribute('src')!;
    expect(source.startsWith('data:image/png;base64,')).toBe(true);
    expect(/[\t\n\f\r ]/.test(source)).toBe(false);
    // Boolean comparison keeps actual signature/stamp bytes out of failure logs.
    expect(atob(source.slice('data:image/png;base64,'.length)) === atob(original)).toBe(true);
  });

  it('passes the unchanged real print-resource boundary with both original images and invoice text retained', async () => {
    const prepared = preparePrintHtml(await generate(), 'Счёт QA-ASSETS-1', 'qa-invoice-assets');
    const doc = new DOMParser().parseFromString(prepared, 'text/html');
    expect(doc.querySelectorAll('img')).toHaveLength(2);
    expect(Array.from(doc.querySelectorAll('img')).every(image => image.getAttribute('src')?.startsWith('data:image/png;base64,'))).toBe(true);
    expect(doc.body.textContent).toContain('QA-ASSETS-1');
    expect(doc.body.textContent).toContain('Синтетическая QA организация');
    expect(doc.querySelector('meta[name="sintagma-print-document"]')?.getAttribute('content')).toBe('qa-invoice-assets');
    expect(prepared).toContain('Times New Roman');
  });
});
