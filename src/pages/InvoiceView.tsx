import { captureDocumentOutputFence } from '@/lib/documents/outputFence';
import { notifyInvoiceOutput } from '@/lib/invoices/invoiceOutput';
import { printHtmlContent } from '@/utils/printHtmlToPdf';
import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { generateInvoiceHtml, type InvoiceData, type PostpaidInvoiceCalculation } from "@/constants/invoiceTemplate";
import { SUBSCRIPTION_PLANS } from "@/constants/subscriptionPlans";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Printer} from "lucide-react";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";

export default function InvoiceView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [html, setHtml] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [outputInvoiceId, setOutputInvoiceId] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const loadRevision = useRef(0);

  useEffect(() => {
    if (!id) return;
    void loadInvoice();
    return () => { loadRevision.current += 1; };
  }, [id]);

  const loadInvoice = async () => {
    const revision = ++loadRevision.current;
    const current = captureDocumentOutputFence();
    const isCurrent = () => revision === loadRevision.current;
    setOutputInvoiceId(null);
    setHtml(null);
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
      setHtml(rendered);
      setOutputInvoiceId(invoice.id);
    } catch (e: any) {
      if (isCurrent()) setError(e.message || "Ошибка загрузки");
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  const handlePrint = async () => {
    if (!html || !outputInvoiceId || outputInvoiceId !== id || printing) return;
    const current = captureDocumentOutputFence();
    setPrinting(true);
    try {
      await printHtmlContent(html, "Счёт на оплату", { assertCurrent: current });
      void notifyInvoiceOutput(outputInvoiceId, "print_requested", current);
    } catch (e: any) {
      setError(e.message || "Не удалось открыть печать счёта");
    } finally {
      setPrinting(false);
    }
  };

  if (loading) {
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
          <Button onClick={handlePrint} disabled={printing || !html || outputInvoiceId !== id}>
            <Printer className="w-4 h-4 mr-2" /> Скачать PDF
          </Button>
        </div>
        <div className="bg-white rounded-lg shadow-lg overflow-hidden">
          <iframe
            id="invoice-frame"
            srcDoc={html || ""}
            className="w-full border-0"
            style={{ minHeight: "800px" }}
            title="Счёт на оплату"
          />
        </div>
      </div>
    </div>
  );
}
