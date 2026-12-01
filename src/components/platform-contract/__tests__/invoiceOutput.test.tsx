import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ print: vi.fn(), notify: vi.fn() }));
vi.mock('@/lib/invoices/invoiceOutput', () => ({ notifyInvoiceOutput: m.notify }));
vi.mock('@/utils/printHtmlToPdf', () => ({ printHtmlContent: m.print }));
vi.mock('@/constants/invoiceTemplate', () => ({ generateInvoiceHtml: async () => '<p>Синтетический счёт QA-1</p>' }));
import { CommercialSetCards } from '../CommercialSetCards';
const id = '11111111-2222-4333-8444-555555555555';
const show = () => render(<MemoryRouter><CommercialSetCards set={{ contract: null, invoice: { id, invoice_number: 'QA-1', invoice_date: '2026-12-01', plan: 'start', period_months: 1, amount: 4490 } as any, paidInvoice: null, act: null }} /></MemoryRouter>);
beforeEach(() => { vi.clearAllMocks(); m.print.mockReset().mockResolvedValue(undefined); });
afterEach(cleanup);
describe('commercial-set invoice print signal', () => {
  it('opening the set does not emit a customer output signal', () => {
    show();
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.print).not.toHaveBeenCalled();
  });
  it('uses the existing invoice id after successful print preparation', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Скачать счёт PDF' }));
    await waitFor(() => expect(m.notify).toHaveBeenCalledExactlyOnceWith(id, 'print_requested', expect.any(Function)));
    expect(m.print).toHaveBeenCalledExactlyOnceWith('<p>Синтетический счёт QA-1</p>', 'Счёт QA-1');
  });
  it('does not emit a false output event when print preparation fails', async () => {
    m.print.mockRejectedValue(new Error('Print failed'));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Скачать счёт PDF' }));
    await waitFor(() => expect(m.print).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Скачать счёт PDF' })).not.toBeDisabled());
    expect(m.notify).not.toHaveBeenCalled();
  });
});
