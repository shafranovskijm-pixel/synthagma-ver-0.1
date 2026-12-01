import { captureDocumentOutputFence } from '@/lib/documents/outputFence';
import { notifyInvoiceOutput } from '@/lib/invoices/invoiceOutput';
import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { generateInvoiceHtml, type InvoiceData, type PostpaidInvoiceCalculation } from "@/constants/invoiceTemplate";
import { SUBSCRIPTION_PLANS } from "@/constants/subscriptionPlans";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Printer} from "lucide-react";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { useAuth } from '@/hooks/useAuth';

function invoiceFrameIsReady(frame: HTMLIFrameElement): boolean {
  try {
    const doc = frame.contentDocument;
    return doc?.URL === 'about:srcdoc' && doc.readyState === 'complete'
      && !!doc.body?.childElementCount && !!frame.contentWindow;
  } catch { return false; }
}

export default function InvoiceView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, userRole, loading: authLoading } = useAuth();
  const actorId = user?.id ?? null;
  const authIdentity = useRef({ actorId, loading: authLoading });
  authIdentity.current = { actorId, loading: authLoading };
  const [html, setHtml] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [outputInvoiceId, setOutputInvoiceId] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printFrameReady, setPrintFrameReady] = useState(false);
  const loadRevision = useRef(0);
  const invoiceFrame = useRef<HTMLIFrameElement | null>(null);
  const preparedOutput = useRef<{
    actorId: string; invoiceId: string; revision: number; html: string; assertCurrent: () => void;
  } | null>(null);

  useEffect(() => {
    if (authLoading || !actorId || !id) {
      loadRevision.current += 1;
      preparedOutput.current = null;
      setOutputInvoiceId(null);
      setHtml(null);
      setPrintFrameReady(false);
      setPrintError(null);
      setLoading(authLoading);
      setError(!authLoading && !actorId ? "Войдите в систему, чтобы открыть счёт" : null);
      return;
    }
    void loadInvoice(actorId);
    return () => { loadRevision.current += 1; };
  }, [id, actorId, authLoading, userRole]);

  const loadInvoice = async (loadedActorId: string) => {
    const revision = ++loadRevision.current;
    const current = captureDocumentOutputFence();
    const isCurrent = () => revision === loadRevision.current
      && !authIdentity.current.loading && authIdentity.current.actorId === loadedActorId;
    preparedOutput.current = null;
    setOutputInvoiceId(null);
    setHtml(null);
    setPrintFrameReady(false);
    setPrintError(null);
    setLoading(true);
    setError(null);
    try {
      const { data: invoice, error: err } = await supabase
        .from("subscription_invoices")
        .select("*")
        .eq("id", id!)
        .maybeSingle();

      current();
      if (!isCurrent()) return;
      if (err) throw err;
      if (!invoice) { setError("Счёт не найден"); return; }

      // Load org info
      const { data: org } = await supabase
        .from("organizations")
        .select("name, inn, kpp, legal_address")
        .eq("id", invoice.organization_id)
        .maybeSingle();

      const planInfo = SUBSCRIPTION_PLANS[invoice.plan as keyof typeof SUBSCRIPTION_PLANS];
      let postpaid: PostpaidInvoiceCalculation | undefined;
      if ((invoice as any).billing_kind === 'postpaid') {
        const { data: calculation, error: calculationError } = await supabase.rpc('get_postpaid_invoice_calculation' as any, { p_invoice_id: invoice.id });
        if (calculationError) throw calculationError;
        if (!calculation || (calculation as any).invoice_id !== invoice.id || (calculation as any).organization_id !== invoice.organization_id) {
          throw new Error('Не удалось подтвердить расчёт постоплаты для этого счёта');
        }
        postpaid = calculation as unknown as PostpaidInvoiceCalculation;
      }

      const invoiceData: InvoiceData = {
        invoiceNumber: invoice.invoice_number,
        invoiceDate: new Date(invoice.invoice_date).toLocaleDateString("ru-RU"),
        buyerName: (invoice as any).buyer_name || org?.name || "Организация",
        buyerInn: (invoice as any).buyer_inn || org?.inn,
        buyerKpp: (invoice as any).buyer_kpp || org?.kpp,
        buyerAddress: org?.legal_address,
        planName: planInfo?.name || invoice.plan,
        periodMonths: invoice.period_months,
        amount: Number(invoice.amount), postpaid };

      const rendered = await generateInvoiceHtml(invoiceData);
      current();
      if (!isCurrent()) return;
      preparedOutput.current = { actorId: loadedActorId, invoiceId: invoice.id, revision, html: rendered, assertCurrent: current };
      setHtml(rendered);
      setOutputInvoiceId(invoice.id);
    } catch (e: any) {
      if (isCurrent()) setError(e.message || "Ошибка загрузки");
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  const handlePrint = () => {
    const prepared = preparedOutput.current;
    const frame = invoiceFrame.current;
    const isCurrent = () => !!prepared && prepared === preparedOutput.current
      && prepared.invoiceId === id && prepared.invoiceId === outputInvoiceId
      && prepared.revision === loadRevision.current
      && !authIdentity.current.loading && authIdentity.current.actorId === prepared.actorId
      && !!frame && frame === invoiceFrame.current && frame.isConnected
      && frame.getAttribute('srcdoc') === prepared.html && invoiceFrameIsReady(frame);
    if (!prepared || !frame || !printFrameReady || !isCurrent() || printing) return;
    setPrintError(null);
    setPrinting(true);
    try {
      prepared.assertCurrent();
      const target = frame.contentWindow;
      if (!target || typeof target.print !== 'function') throw new Error("Печать счёта недоступна");
      target.focus();
      prepared.assertCurrent();
      if (!isCurrent()) return;
      // Print the already displayed, server-authorized invoice; do not reparse its design.
      target.print();
      prepared.assertCurrent();
      if (isCurrent()) void notifyInvoiceOutput(prepared.invoiceId, "print_requested", prepared.assertCurrent);
    } catch (e: any) {
      if (isCurrent()) setPrintError(e.message || "Не удалось открыть печать счёта");
    } finally {
      setPrinting(false);
    }
  };

  const outputBelongsToActor = preparedOutput.current?.actorId === actorId;
  if (loading || authLoading || (!!outputInvoiceId && !outputBelongsToActor)) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <SigmaSpinner size="lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-4">
        <p className="text-destructive">{error}</p>
        <Button variant="outline" onClick={() => navigate(-1)}>
          <ArrowLeft className="w-4 h-4 mr-2" /> Назад
        </Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30">
      <div className="max-w-4xl mx-auto py-6 px-4">
        <div className="flex items-center gap-3 mb-4">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <h1 className="text-xl font-bold">Счёт на оплату</h1>
          <div className="flex-1" />
          <Button onClick={handlePrint} disabled={printing || !printFrameReady || !html || outputInvoiceId !== id || !outputBelongsToActor}>
            <Printer className="w-4 h-4 mr-2" /> Скачать PDF
          </Button>
        </div>
        {printError && <p role="alert" className="text-destructive mb-4">{printError}</p>}
        <div className="bg-white rounded-lg shadow-lg overflow-hidden">
          <iframe
            key={`${outputInvoiceId}:${preparedOutput.current?.revision}`}
            ref={invoiceFrame}
            id="invoice-frame"
            srcDoc={html || ""}
            onLoad={(event) => {
              const frame = event.currentTarget;
              const prepared = preparedOutput.current;
              if (!prepared || frame !== invoiceFrame.current || !frame.isConnected
                || prepared.invoiceId !== id || prepared.revision !== loadRevision.current
                || prepared.actorId !== authIdentity.current.actorId || authIdentity.current.loading
                || frame.getAttribute('srcdoc') !== prepared.html) return;
              try {
                prepared.assertCurrent();
                // Initial about:blank and an old/unloaded document are never printable.
                if (invoiceFrameIsReady(frame)) setPrintFrameReady(true);
              } catch { /* An access change keeps this document unavailable for output. */ }
            }}
            className="w-full border-0"
            style={{ minHeight: "800px" }}
            title="Счёт на оплату"
          />
        </div>
      </div>
    </div>
  );
}
