import { supabase } from '@/integrations/supabase/client';
import { captureDocumentOutputFence } from '@/lib/documents/outputFence';

export type InvoiceOutputKind = 'docx_handoff' | 'print_requested';
const INVOICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Output already happened. A failed notice must never prevent access to the invoice.
 * A browser handoff/print request does not prove a saved file, delivery, or payment.
 * The server derives organization/invoice details and suppresses admin previews/duplicates.
 */
export async function notifyInvoiceOutput(
  invoiceId: string,
  kind: InvoiceOutputKind,
  assertCurrent: () => void = captureDocumentOutputFence(),
): Promise<boolean> {
  try {
    assertCurrent();
    if (!INVOICE_ID.test(invoiceId) || !['docx_handoff', 'print_requested'].includes(kind)) return false;
    const { data, error } = await supabase.rpc('record_subscription_invoice_output' as any, {
      p_invoice_id: invoiceId,
      p_output_kind: kind,
    });
    assertCurrent();
    if (error || !data || typeof data !== 'object' || Array.isArray(data)) return false;
    const result = data as Record<string, unknown>;
    return result.invoice_id === invoiceId
      && ['recorded', 'already_recorded', 'ignored_admin'].includes(String(result.outcome));
  } catch {
    return false;
  }
}

/** Only this known notification type can link to an existing invoice route. */
export function invoiceOutputNotificationHref(notification: unknown): string | null {
  if (!notification || typeof notification !== 'object' || Array.isArray(notification)) return null;
  const item = notification as Record<string, unknown>;
  if (item.type !== 'invoice_output' || !item.metadata || typeof item.metadata !== 'object' || Array.isArray(item.metadata)) return null;
  const id = (item.metadata as Record<string, unknown>).invoice_id;
  return typeof id === 'string' && INVOICE_ID.test(id) ? `/invoice/${id}` : null;
}
