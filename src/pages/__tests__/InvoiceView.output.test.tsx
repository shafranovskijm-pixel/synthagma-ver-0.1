import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
const m = vi.hoisted(() => ({ print: vi.fn(), notify: vi.fn(), invoice: vi.fn(), html: vi.fn(), fence: vi.fn() }));
vi.mock('@/lib/invoices/invoiceOutput', () => ({ notifyInvoiceOutput: m.notify }));
vi.mock('@/utils/printHtmlToPdf', () => ({ printHtmlContent: m.print }));
vi.mock('@/lib/documents/outputFence', () => ({ captureDocumentOutputFence: () => m.fence }));
vi.mock('@/constants/invoiceTemplate', () => ({ generateInvoiceHtml: m.html }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  const chain: any = { select: () => chain, eq: () => chain, maybeSingle: () => table === 'subscription_invoices'
    ? m.invoice() : Promise.resolve({ data: { name: 'Синтетическая QA организация' }, error: null }) };
  return chain;
} } }));
import InvoiceView from '../InvoiceView';
const id = '11111111-2222-4333-8444-555555555555';
const invoice = { id, organization_id: '22222222-2222-4333-8444-555555555555', invoice_number: 'QA-1', invoice_date: '2026-12-01', plan: 'start', period_months: 1, amount: 4490 };
const show = () => render(<MemoryRouter initialEntries={['/invoice/' + id]}><Routes><Route path="/invoice/:id" element={<InvoiceView />} /></Routes></MemoryRouter>);
beforeEach(() => {
  vi.clearAllMocks();
  m.fence.mockReset();
  m.print.mockReset().mockResolvedValue(undefined);
  m.invoice.mockReset().mockResolvedValue({ data: invoice, error: null });
  m.html.mockReset().mockResolvedValue('<html><body>Синтетический счёт QA-1</body></html>');
});
afterEach(cleanup);
describe('existing invoice output without payment changes', () => {
  it('does not notify merely because an invoice was viewed', async () => {
    show();
    await screen.findByRole('button', { name: 'Скачать PDF' });
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.print).not.toHaveBeenCalled();
  });
  it('notifies only after the actual print call resolves with a valid current document', async () => {
    let done!: () => void;
    m.print.mockImplementation(() => new Promise<void>(resolve => { done = resolve; }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Скачать PDF' }));
    await waitFor(() => expect(m.print).toHaveBeenCalledOnce());
    expect(m.notify).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Скачать PDF' })).toBeDisabled();
    done();
    await waitFor(() => expect(m.notify).toHaveBeenCalledExactlyOnceWith(id, 'print_requested', expect.any(Function)));
    expect(m.print.mock.calls[0][0]).toContain('Синтетический счёт QA-1');
  });
  it('does not report a print that could not be opened', async () => {
    m.print.mockRejectedValue(new Error('Печать недоступна'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Скачать PDF' }));
    await screen.findByText('Печать недоступна');
    expect(m.notify).not.toHaveBeenCalled();
  });
  it('never outputs or notifies when the invoice read is forbidden', async () => {
    m.invoice.mockResolvedValue({ data: null, error: { message: 'forbidden' } });
    show();
    await screen.findByText('forbidden');
    expect(screen.queryByRole('button', { name: 'Скачать PDF' })).toBeNull();
    expect(m.print).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
  it('does not expose output from a document prepared before an observed actor change', async () => {
    m.fence.mockImplementation(() => { throw new Error('Доступ изменился'); });
    show();
    await screen.findByText('Доступ изменился');
    expect(m.html).not.toHaveBeenCalled();
    expect(m.print).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
});
