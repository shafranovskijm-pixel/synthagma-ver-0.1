import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
const m = vi.hoisted(() => ({
  print: vi.fn(), notify: vi.fn(), invoice: vi.fn(), html: vi.fn(), fence: vi.fn(), capture: vi.fn(),
  auth: { user: { id: 'synthetic-owner' } as { id: string } | null, loading: false, userRole: 'organization' as string | null },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => m.auth }));
vi.mock('@/lib/invoices/invoiceOutput', () => ({ notifyInvoiceOutput: m.notify }));
vi.mock('@/lib/documents/outputFence', () => ({ captureDocumentOutputFence: m.capture }));
vi.mock('@/constants/invoiceTemplate', () => ({ generateInvoiceHtml: m.html }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  const chain: any = { select: () => chain, eq: () => chain, maybeSingle: () => table === 'subscription_invoices'
    ? m.invoice() : Promise.resolve({ data: { name: 'Синтетическая QA организация' }, error: null }) };
  return chain;
} } }));
import InvoiceView from '../InvoiceView';
const id = '11111111-2222-4333-8444-555555555555';
const invoice = { id, organization_id: '22222222-2222-4333-8444-555555555555', invoice_number: 'QA-1', invoice_date: '2026-12-01', plan: 'start', period_months: 1, amount: 4490 };
const html = '<!doctype html><html><head><title>QA-1</title></head><body><main>Синтетический счёт QA-1<img src="data:image/png;base64,synthetic-only"></main></body></html>';
const element = () => <MemoryRouter initialEntries={['/invoice/' + id]}><Routes><Route path="/invoice/:id" element={<InvoiceView />} /></Routes></MemoryRouter>;
const show = () => render(element());
const getFrame = () => screen.getByTitle('Счёт на оплату') as HTMLIFrameElement;
async function readyFrame() {
  await screen.findByRole('button', { name: 'Скачать PDF' });
  const frame = getFrame(), doc = frame.contentDocument!;
  // jsdom does not parse srcDoc: explicitly model this own document's genuine load event.
  Object.defineProperty(doc, 'URL', { configurable: true, value: 'about:srcdoc' });
  Object.defineProperty(doc, 'readyState', { configurable: true, value: 'complete' });
  doc.body.innerHTML = '<main>Синтетический счёт QA-1</main>';
  Object.defineProperty(frame.contentWindow!, 'focus', { configurable: true, value: vi.fn() });
  Object.defineProperty(frame.contentWindow!, 'print', { configurable: true, value: m.print });
  fireEvent.load(frame);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Скачать PDF' })).not.toBeDisabled());
  return frame;
}
beforeEach(() => {
  vi.clearAllMocks();
  m.auth = { user: { id: 'synthetic-owner' }, loading: false, userRole: 'organization' };
  m.fence.mockReset();
  m.capture.mockReset().mockImplementation(() => m.fence);
  m.print.mockReset();
  m.invoice.mockReset().mockResolvedValue({ data: invoice, error: null });
  m.html.mockReset().mockResolvedValue(html);
});
afterEach(cleanup);

describe('invoice output uses its own current rendered frame', () => {
  it('does not notify on viewing or print an initial about:blank frame', async () => {
    show();
    const button = await screen.findByRole('button', { name: 'Скачать PDF' });
    fireEvent.load(getFrame());
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.print).not.toHaveBeenCalled();
  });
  it('prints that exact rendered invoice and notifies only after native print returns', async () => {
    show();
    const frame = await readyFrame();
    expect(frame.getAttribute('srcdoc')).toBe(html);
    m.print.mockImplementation(() => { expect(m.notify).not.toHaveBeenCalled(); });
    fireEvent.click(screen.getByRole('button', { name: 'Скачать PDF' }));
    expect(m.print).toHaveBeenCalledExactlyOnceWith();
    expect(m.notify).toHaveBeenCalledExactlyOnceWith(id, 'print_requested', m.fence);
    expect(m.capture).toHaveBeenCalledOnce();
    expect(frame.getAttribute('srcdoc')).toBe(html);
  });
  it('keeps the existing preview and permits retry when native print throws', async () => {
    show();
    const frame = await readyFrame();
    m.print.mockImplementation(() => { throw new Error('Печать недоступна'); });
    fireEvent.click(screen.getByRole('button', { name: 'Скачать PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Печать недоступна');
    expect(getFrame()).toBe(frame);
    expect(screen.getByRole('button', { name: 'Скачать PDF' })).not.toBeDisabled();
    expect(m.notify).not.toHaveBeenCalled();
  });
  it('does not output or notify if the invoice read is forbidden', async () => {
    m.invoice.mockResolvedValue({ data: null, error: { message: 'forbidden' } });
    show();
    await screen.findByText('forbidden');
    expect(screen.queryByRole('button', { name: 'Скачать PDF' })).toBeNull();
    expect(m.print).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
  it('does not expose a document prepared across an observed access change', async () => {
    m.fence.mockImplementation(() => { throw new Error('Доступ изменился'); });
    show();
    await screen.findByText('Доступ изменился');
    expect(m.html).not.toHaveBeenCalled();
    expect(m.print).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
  it('waits for auth hydration before reading or capturing an output fence', async () => {
    m.auth = { user: null, loading: true, userRole: null };
    const view = show();
    expect(m.invoice).not.toHaveBeenCalled();
    expect(m.capture).not.toHaveBeenCalled();
    m.auth = { user: { id: 'synthetic-owner' }, loading: false, userRole: 'organization' };
    view.rerender(element());
    await readyFrame();
    expect(m.invoice).toHaveBeenCalledOnce();
    expect(m.capture).toHaveBeenCalledOnce();
  });
  it('rechecks the original prepared-document fence before printing', async () => {
    show();
    await readyFrame();
    m.fence.mockImplementation(() => { throw new Error('Доступ изменился'); });
    fireEvent.click(screen.getByRole('button', { name: 'Скачать PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Доступ изменился');
    expect(m.print).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
  it.each(['changed srcdoc', 'detached frame', 'incomplete document'])('does not print an invalidated current frame: %s', async mode => {
    show();
    const frame = await readyFrame();
    if (mode === 'changed srcdoc') frame.setAttribute('srcdoc', '<html><body>Другой документ</body></html>');
    else if (mode === 'detached frame') frame.remove();
    else Object.defineProperty(frame.contentDocument!, 'readyState', { configurable: true, value: 'loading' });
    fireEvent.click(screen.getByRole('button', { name: 'Скачать PDF' }));
    expect(m.print).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
  it('does not emit a previous-access signal if access changes while native print is open', async () => {
    show();
    await readyFrame();
    m.print.mockImplementation(() => { m.fence.mockImplementation(() => { throw new Error('Доступ изменился'); }); });
    fireEvent.click(screen.getByRole('button', { name: 'Скачать PDF' }));
    expect(m.print).toHaveBeenCalledOnce();
    expect(m.notify).not.toHaveBeenCalled();
  });
  it('removes the previous owner document when a different owner cannot read that invoice', async () => {
    const view = show();
    const oldFrame = await readyFrame();
    const oldPrintButton = screen.getByRole('button', { name: 'Скачать PDF' });
    expect(oldFrame.isConnected).toBe(true);
    // The access fence mock intentionally remains valid: the real actor-id/ref
    // guards must independently prevent reuse of owner A's already ready iframe.
    m.invoice.mockResolvedValueOnce({ data: null, error: { message: 'new-owner-forbidden' } });
    m.auth = { user: { id: 'different-synthetic-owner' }, loading: false, userRole: 'organization' };
    view.rerender(element());
    expect(oldFrame.isConnected).toBe(false);
    fireEvent.load(oldFrame);
    fireEvent.click(oldPrintButton);
    await screen.findByText('new-owner-forbidden');
    expect(screen.queryByTitle('Счёт на оплату')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Скачать PDF' })).toBeNull();
    expect(m.invoice).toHaveBeenCalledTimes(2);
    expect(m.html).toHaveBeenCalledOnce();
    expect(m.print).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
  it('does not read invoices for a missing authenticated user', async () => {
    m.auth = { user: null, loading: false, userRole: null };
    show();
    await screen.findByText('Войдите в систему, чтобы открыть счёт');
    expect(m.invoice).not.toHaveBeenCalled();
    expect(m.capture).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
});
