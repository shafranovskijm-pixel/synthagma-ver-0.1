import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ rpc: vi.fn(), fence: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: m.rpc } }));
vi.mock('@/lib/documents/outputFence', () => ({ captureDocumentOutputFence: () => m.fence }));
import { invoiceOutputNotificationHref, notifyInvoiceOutput } from '../invoiceOutput';
const id = '11111111-2222-4333-8444-555555555555';
beforeEach(() => {
  vi.clearAllMocks();
  m.fence.mockReset();
  m.rpc.mockReset().mockResolvedValue({ data: { invoice_id: id, outcome: 'recorded' }, error: null });
});

describe('invoice output is a best-effort server-derived signal', () => {
  it('sends only invoice id and honest handoff kind, never organization, paid status, tariff or amount', async () => {
    expect(await notifyInvoiceOutput(id, 'docx_handoff')).toBe(true);
    expect(m.rpc).toHaveBeenCalledExactlyOnceWith('record_subscription_invoice_output', { p_invoice_id: id, p_output_kind: 'docx_handoff' });
    expect(m.fence).toHaveBeenCalledTimes(2);
  });
  it('records a print request without claiming that the user saved a PDF', async () => {
    await notifyInvoiceOutput(id, 'print_requested');
    expect(m.rpc).toHaveBeenCalledWith(expect.anything(), { p_invoice_id: id, p_output_kind: 'print_requested' });
  });
  it.each(['already_recorded', 'ignored_admin'])('accepts server suppression: %s', async outcome => {
    m.rpc.mockResolvedValue({ data: { invoice_id: id, outcome }, error: null });
    expect(await notifyInvoiceOutput(id, 'docx_handoff')).toBe(true);
  });
  it('does not throw when server RLS/auth denies telemetry after the file handoff', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
    expect(await notifyInvoiceOutput(id, 'docx_handoff')).toBe(false);
  });
  it('does not turn a network outage into a failed invoice output', async () => {
    m.rpc.mockRejectedValue(new Error('Failed to fetch'));
    expect(await notifyInvoiceOutput(id, 'docx_handoff')).toBe(false);
  });
  it('prevents a delayed previous actor from emitting a notice', async () => {
    m.fence.mockImplementation(() => { throw new Error('actor changed'); });
    expect(await notifyInvoiceOutput(id, 'docx_handoff')).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it.each([null, [], { invoice_id: 'other', outcome: 'recorded' }, { invoice_id: id, outcome: 'paid' }])('does not accept an unrelated/incomplete server result %#', async data => {
    m.rpc.mockResolvedValue({ data, error: null });
    expect(await notifyInvoiceOutput(id, 'docx_handoff')).toBe(false);
  });
  it('does not send invalid invoice ids or unrecognized event kinds', async () => {
    expect(await notifyInvoiceOutput('javascript:alert(1)', 'docx_handoff')).toBe(false);
    expect(await notifyInvoiceOutput(id, 'paid' as any)).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe('admin bell opens only the referenced invoice', () => {
  it('builds the existing invoice route from the exact UUID', () => {
    expect(invoiceOutputNotificationHref({ type: 'invoice_output', metadata: { invoice_id: id, url: 'https://evil.invalid' } })).toBe(`/invoice/${id}`);
  });
  it.each([
    null,
    { type: 'invoice', metadata: { invoice_id: id } },
    { type: 'invoice_output', metadata: [] },
    { type: 'invoice_output', metadata: { invoice_id: '../admin' } },
    { type: 'invoice_output', metadata: { invoice_id: id + '?next=https://evil.invalid' } },
    { type: 'invoice_output', metadata: { invoice_id: 'https://evil.invalid' } },
  ])('does not reinterpret legacy/malformed notices as external navigation %#', value => {
    expect(invoiceOutputNotificationHref(value)).toBeNull();
  });
});
