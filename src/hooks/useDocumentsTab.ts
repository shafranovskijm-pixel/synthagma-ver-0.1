import { notifyInvoiceOutput } from '@/lib/invoices/invoiceOutput';
import { captureDocumentOutputFence } from "@/lib/documents/outputFence";
import { downloadHtmlWord } from "@/lib/documents/downloadHtmlWord";
import { printHtmlContent } from "@/utils/printHtmlToPdf";
import { useState, useRef, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useOrgDashboard } from "@/contexts/OrgDashboardContext";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { getSignedStorageUrl } from "@/utils/storageHelpers";
import { generateActHtml, saveActDocument, type GeneratedAct } from "@/utils/generateAct";
import { generateInvoiceHtml, type InvoiceData } from "@/constants/invoiceTemplate";
import { getSubscriptionInvoiceMonthlyAmount, SUBSCRIPTION_PLANS } from "@/constants/subscriptionPlans";
import { type OrgRequisites } from "@/hooks/useCompanyLinksAndGenerators";
import { toast } from "sonner";
import { getErrorMessage } from "@/utils/handleSupabaseError";
import { usePostpaidAccessProfile } from "@/hooks/usePostpaidAccessProfile";
import { fetchPostpaidAccessProfile } from "@/lib/postpaidAccess";

export type DocumentSubTab = "kpi" | "constructor" | "programs" | "org" | "orders" | "protocols" | "certificates" | "diplomas" | "testimonials" | "journals" | "frdo" | "counterparties" | "incoming" | "signatures" | "pd_requests" | "archive_cases" | "recycle_bin" | "proposals" | "sales_contracts";
export type CounterpartySubTab = "contracts" | "invoices" | "closing" | "history";
export type CounterpartyType = "platform" | "company" | "payer";

interface DocumentsTabNavigationController {
  activeTab: DocumentSubTab;
  onActiveTabChange: (tab: DocumentSubTab) => void;
  counterpartySubTab: CounterpartySubTab;
  onCounterpartySubTabChange: (tab: CounterpartySubTab) => void;
}

export interface CounterpartyOption {
  id: string;
  name: string;
  type: CounterpartyType;
}

export interface BillingDoc {
  id: string;
  name: string;
  doc_type: string;
  file_url: string;
  created_at: string;
}

export interface InvoiceRow {
  id: string;
  invoice_number: string;
  amount: number;
  status: string;
  plan: string;
  period_months: number;
  invoice_date: string;
  created_at: string | null;
}

export interface CounterpartyDoc {
  id: string;
  name: string;
  type: string;
  file_url: string | null;
  amount: number | null;
  is_paid: boolean | null;
  uploaded_at: string;
  contract_number: string | null;
  contract_date: string | null;
  company_name?: string;
}

export function useDocumentsTab(
  organizationId: string | null,
  organizationName?: string,
  navigation?: DocumentsTabNavigationController,
) {
  const pendingSaveBusy = useRef(false);
  const d = useOrgDashboard();
  const { plan } = useSubscriptionLimits(organizationId);
  const postpaid = usePostpaidAccessProfile(organizationId);
  const isPostpaid = postpaid.data?.active === true && !postpaid.error;
  const isFreePlan = plan === 'free' && !isPostpaid;
  const allowPrepaidInvoices = !!organizationId && !postpaid.isLoading && !postpaid.error && postpaid.data?.active === false;
  const confirmPrepaidInvoiceAccess = async () => {
    if (!allowPrepaidInvoices || !organizationId) {
      toast.error(isPostpaid ? "Счёт по постоплате формируется после окончания месяца и проверки использования." : "Не удалось подтвердить условия оплаты организации. Повторите проверку.");
      return false;
    }
    // Recheck before producing a printable document, including a cached draft.
    if ((await fetchPostpaidAccessProfile(organizationId)).active) {
      toast.error("Счёт по постоплате формируется после окончания месяца и проверки использования.");
      return false;
    }
    return true;
  };

  const [localActiveTab, setActiveTabRaw] = useState<DocumentSubTab>("counterparties");
  const activeTab = navigation?.activeTab ?? localActiveTab;
  // Prefilters allow KPI cards (or other shortcuts) to deep-link into a tab with a status/type filter applied
  const [tabPrefilters, setTabPrefilters] = useState<Partial<Record<DocumentSubTab, Record<string, string>>>>({});
  const setActiveTab = (tab: DocumentSubTab, prefilter?: Record<string, string>) => {
    if (prefilter) setTabPrefilters((prev) => ({ ...prev, [tab]: prefilter }));
    else setTabPrefilters((prev) => { const n = { ...prev }; delete n[tab]; return n; });
    if (navigation) navigation.onActiveTabChange(tab);
    else setActiveTabRaw(tab);
  };
  const [constructorTab, setConstructorTab] = useState("requisites");
  const [stampUrl, setStampUrl] = useState<string | null>(null);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const [billingDocs, setBillingDocs] = useState<BillingDoc[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [localCounterpartySubTab, setLocalCounterpartySubTab] = useState<CounterpartySubTab>("contracts");
  const counterpartySubTab = navigation?.counterpartySubTab ?? localCounterpartySubTab;
  const setCounterpartySubTab = (tab: CounterpartySubTab) => {
    if (navigation) navigation.onCounterpartySubTabChange(tab);
    else setLocalCounterpartySubTab(tab);
  };
  const [counterpartyDocs, setCounterpartyDocs] = useState<CounterpartyDoc[]>([]);
  const [counterpartyLoading, setCounterpartyLoading] = useState(false);

  // Act dialog state
  const [showActDialog, setShowActDialog] = useState(false);
  const [actDate, setActDate] = useState<Date>(new Date());
  const [actBasis, setActBasis] = useState("");
  const [actAmount, setActAmount] = useState("");
  const [actSubmitting, setActSubmitting] = useState(false);
  const [actOtherCustomer, setActOtherCustomer] = useState(false);
  const [actCustomerName, setActCustomerName] = useState("");
  const [actCustomerInn, setActCustomerInn] = useState("");
  const [actCustomerKpp, setActCustomerKpp] = useState("");
  const [actCustomerDirector, setActCustomerDirector] = useState("");
  const [actCustomerPosition, setActCustomerPosition] = useState("");
  const [actInnSearching, setActInnSearching] = useState(false);
  const [pendingAct, setPendingAct] = useState<GeneratedAct | null>(null);
  const [actSourceInvoiceId, setActSourceInvoiceId] = useState<string | null>(null);

  // Invoice dialog state
  const [generatingInvoice, setGeneratingInvoice] = useState(false);
  const [showInvoiceDialog, setShowInvoiceDialog] = useState(false);
  const [invoiceOtherPayer, setInvoiceOtherPayer] = useState(false);
  const [invoiceBuyerName, setInvoiceBuyerName] = useState("");
  const [invoiceBuyerInn, setInvoiceBuyerInn] = useState("");
  const [invoiceBuyerKpp, setInvoiceBuyerKpp] = useState("");
  const [innSearching, setInnSearching] = useState(false);
  const [orgDetails, setOrgDetails] = useState<{ inn?: string; director_name?: string; director_position?: string; custom_price?: number; custom_discount?: number; subscription_plan?: string }>({});
  const [pendingInvoice, setPendingInvoice] = useState<{ html: string; insertData: any; invoiceNum: string; amount: number } | null>(null);

  // Contract Generator
  const [showContractGenerator, setShowContractGenerator] = useState(false);
  const [orgRequisites, setOrgRequisites] = useState<OrgRequisites | null>(null);

  useEffect(() => {
    if (!organizationId) return;
    supabase
      .from("organizations")
      .select("*")
      .eq("id", organizationId)
      .single()
      .then(({ data }) => {
        if (data) {
          setOrgRequisites({
            name: data.name || "",
            inn: data.inn || "",
            kpp: data.kpp || "",
            ogrn: data.ogrn || "",
            legal_address: data.legal_address || "",
            actual_address: data.actual_address || "",
            director_name: data.director_name || "",
            director_position: data.director_position || "",
            bank_name: data.bank_name || "",
            bank_bik: data.bank_bik || "",
            bank_account: data.bank_account || "",
            bank_corr_account: data.bank_corr_account || "",
            stamp_url: data.stamp_url,
            signature_url: data.signature_url,
          });
        }
      });
  }, [organizationId]);

  useEffect(() => {
    if (!organizationId) return;
    setCounterpartyLoading(true);

    // Параллельная загрузка всех независимых запросов вкладки документов
    Promise.all([
      supabase
        .from('organizations')
        .select('stamp_url, signature_url, inn, director_name, director_position, custom_price, custom_discount, subscription_plan')
        .eq('id', organizationId)
        .single(),
      supabase
        .from("org_billing_documents" as any)
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }),
      supabase
        .from("subscription_invoices")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }),
      supabase
        .from("companies")
        .select("id, name")
        .eq("organization_id", organizationId),
    ])
      .then(async ([orgRes, billingRes, invoicesRes, companiesRes]) => {
        // 1) Реквизиты
        if (orgRes.data) {
          setStampUrl(orgRes.data.stamp_url);
          setSignatureUrl(orgRes.data.signature_url);
          setOrgDetails({
            inn: orgRes.data.inn,
            director_name: orgRes.data.director_name,
            director_position: (orgRes.data as any).director_position,
            custom_price: (orgRes.data as any).custom_price,
            custom_discount: (orgRes.data as any).custom_discount,
            subscription_plan: orgRes.data.subscription_plan,
          });
        }
        // 2) Billing-документы
        if (billingRes.data) setBillingDocs(billingRes.data as any[]);
        // 3) Счета
        if (invoicesRes.data) setInvoices(invoicesRes.data as InvoiceRow[]);
        // 4) Контрагенты + их документы
        const companies = companiesRes.data || [];
        if (companies.length === 0) {
          setCounterpartyDocs([]);
          setCounterpartyLoading(false);
          return;
        }
        const companyIds = companies.map(c => c.id);
        const companyMap = Object.fromEntries(companies.map(c => [c.id, c.name]));
        const { data: docs } = await supabase
          .from("company_documents")
          .select("id, name, type, file_url, amount, is_paid, uploaded_at, contract_number, contract_date, company_id")
          .in("company_id", companyIds)
          .order("uploaded_at", { ascending: false });
        setCounterpartyDocs(
          (docs || []).map((d: any) => ({ ...d, company_name: companyMap[d.company_id] || "—" }))
        );
        setCounterpartyLoading(false);
      })
      .catch((e) => {
        console.error("Ошибка загрузки данных вкладки документов:", e);
        setCounterpartyLoading(false);
      });
  }, [organizationId]);

  const handleStampUpload = async (url: string) => {
    setStampUrl(url);
    await supabase.from('organizations').update({ stamp_url: url }).eq('id', organizationId);
  };
  const handleSignatureUpload = async (url: string) => {
    setSignatureUrl(url);
    await supabase.from('organizations').update({ signature_url: url }).eq('id', organizationId);
  };
  const handleStampRemove = async () => {
    setStampUrl(null);
    await supabase.from('organizations').update({ stamp_url: null }).eq('id', organizationId);
  };
  const handleSignatureRemove = async () => {
    setSignatureUrl(null);
    await supabase.from('organizations').update({ signature_url: null }).eq('id', organizationId);
  };

  const handleViewDoc = async (doc: BillingDoc) => {
    const url = await getSignedStorageUrl("billing-documents", doc.file_url);
    if (!url) {
      toast.error("Ошибка", { description: "Не удалось получить ссылку на файл" });
      return;
    }
    try {
      const res = await fetch(url);
      const text = await res.text();
      const blob = new Blob([text], { type: "text/html;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, "_blank");
    } catch (e) {
      console.error("Error opening document:", e);
      window.open(url, "_blank");
    }
  };

  const handleDownloadDoc = async (doc: BillingDoc) => {
    const url = await getSignedStorageUrl("billing-documents", doc.file_url);
    if (!url) {
      toast.error("Ошибка", { description: "Не удалось получить ссылку на файл" });
      return;
    }
    try {
      const { downloadHtmlFile } = await import("@/utils/downloadHtmlFile");
      await downloadHtmlFile(url, doc.name);
    } catch (e) {
      console.error("Error downloading document:", e);
      toast.error("Ошибка", { description: "Не удалось скачать файл" });
    }
  };

  const handleDeleteBillingDoc = async (doc: BillingDoc) => {
    if (!confirm("Переместить документ в корзину? Он будет храниться 30 дней и может быть восстановлен.")) return;
    try {
      const { data, error } = await supabase.rpc("soft_delete_document", {
        p_table: "org_billing_documents",
        p_id: doc.id,
      });
      if (error) throw error;
      if (!data) throw new Error("Документ не найден или уже удалён");
      setBillingDocs(prev => prev.filter(d => d.id !== doc.id));
      toast.success("Документ перемещён в корзину");
    } catch (e) {
      console.error("Error deleting document:", e);
      toast.error("Ошибка", { description: getErrorMessage(e, "Не удалось удалить документ") });
    }
  };

  const handleGenerateAct = async () => {
    if (!organizationId || !actBasis || !actAmount) return;
    setActSubmitting(true);
    const act = await generateActHtml({
      organizationId,
      orgName: actOtherCustomer && actCustomerName ? actCustomerName : (d.organizationName || organizationName || ""),
      orgInn: actOtherCustomer && actCustomerInn ? actCustomerInn : (orgDetails.inn || null),
      directorName: actOtherCustomer && actCustomerDirector ? actCustomerDirector : (orgDetails.director_name || null),
      directorPosition: actOtherCustomer && actCustomerPosition ? actCustomerPosition : (orgDetails.director_position || null),
      actDate,
      basis: actBasis,
      amount: parseFloat(actAmount),
      sourceInvoiceId: actSourceInvoiceId,
    });
    if (act) {
      setPendingAct(act);
      // No active same-origin preview window is created.
      toast.success("Акт сформирован", { description: "Скачайте или распечатайте для сохранения" });
      setShowActDialog(false);
      setActBasis(""); setActAmount(""); setActDate(new Date());
      setActOtherCustomer(false); setActCustomerName(""); setActCustomerInn("");
      setActCustomerKpp(""); setActCustomerDirector(""); setActCustomerPosition("");
      setActSourceInvoiceId(null);
    } else {
      toast.error("Ошибка", { description: "Не удалось сгенерировать акт" });
    }
    setActSubmitting(false);
  };

  /** Открыть диалог формирования акта с предзаполнением по конкретному счёту */
  const openActDialogForInvoice = (inv: InvoiceRow) => {
    const dateLabel = new Date(inv.invoice_date).toLocaleDateString("ru-RU");
    setActBasis(`Счёт № ${inv.invoice_number} от ${dateLabel}`);
    setActAmount(String(inv.amount));
    setActDate(new Date());
    setActSourceInvoiceId(inv.id);
    setShowActDialog(true);
  };

  const handleSavePendingAct = async (action: 'download' | 'print') => {
    if(!pendingAct || pendingSaveBusy.current) return;
    const draft=pendingAct;
    pendingSaveBusy.current=true;
    const current=captureDocumentOutputFence();
    let persisted=false;
    try {
      current();
      const savedAct=await saveActDocument(draft);
      if(!savedAct) {toast.error('Акт не сохранён в реестре. Повторите сохранение; выгрузка не начата.');return;}
      persisted=true;
      setPendingAct(value=>value===draft?null:value);
      current();
      const {data,error:refreshError}=await supabase.from('org_billing_documents' as any).select('*').eq('organization_id',organizationId).order('created_at',{ascending:false});
      current();
      if(refreshError) throw refreshError;
      if(data) setBillingDocs(data as any[]);
      if(action==='download') {
        if(await downloadHtmlWord(draft.html,draft.docName+'.docx')) toast.success('Акт сохранён, DOCX подготовлен');
        else toast.warning('Акт сохранён в реестре; повторите выгрузку существующего акта');
      } else {
        await printHtmlContent(draft.html,draft.docName);
        toast.success('Акт отправлен на печать и сохранён');
      }
    } catch(error) {
      if(persisted) toast.warning('Акт уже сохранён. Повторите выгрузку из реестра; создавать новый акт не нужно.',{description:getErrorMessage(error)});
      else toast.error('Акт не сохранён в реестре',{description:getErrorMessage(error)});
    } finally {pendingSaveBusy.current=false;}
  };

  const handleActSearchByInn = async (inn: string) => {
    if (inn.length < 10) return;
    setActInnSearching(true);
    try {
      const { data } = await supabase.from("organizations").select("name, inn, kpp, director_name, director_position").eq("inn", inn).maybeSingle();
      if (data) {
        setActCustomerName(data.name || "");
        setActCustomerInn(data.inn || inn);
        setActCustomerKpp(data.kpp || "");
        setActCustomerDirector(data.director_name || "");
        setActCustomerPosition((data as any).director_position || "Руководитель");
        toast.success("Организация найдена", { description: data.name });
      } else {
        const { data: dadataResult } = await supabase.functions.invoke("dadata-company", { body: { inn, organizationId } });
        if (dadataResult?.success) {
          setActCustomerName(dadataResult.company.shortName || dadataResult.company.name || "");
          setActCustomerInn(dadataResult.company.inn || inn);
          setActCustomerKpp(dadataResult.company.kpp || "");
          setActCustomerDirector(dadataResult.company.management || "");
          setActCustomerPosition(dadataResult.company.managementPosition || "Руководитель");
          toast.success("Организация найдена (DaData)", { description: dadataResult.company.shortName || dadataResult.company.name });
        } else {
          toast.success("Не найдено", { description: "Введите реквизиты вручную" });
        }
      }
    } catch {
      toast.error("Ошибка поиска");
    } finally {
      setActInnSearching(false);
    }
  };

  const handleSearchByInn = async (inn: string) => {
    if (inn.length < 10) return;
    setInnSearching(true);
    try {
      const { data } = await supabase.from("organizations").select("name, inn, kpp").eq("inn", inn).maybeSingle();
      if (data) {
        setInvoiceBuyerName(data.name || "");
        setInvoiceBuyerInn(data.inn || inn);
        setInvoiceBuyerKpp(data.kpp || "");
        toast.success("Организация найдена", { description: data.name });
      } else {
        toast.success("Не найдено", { description: "Введите реквизиты вручную" });
      }
    } catch { /* ignore */ } finally {
      setInnSearching(false);
    }
  };

  const handleGenerateInvoiceFromDocs = async () => {
    const current=captureDocumentOutputFence();
    if (!organizationId) return;
    setGeneratingInvoice(true);
    try {
      if (!(await confirmPrepaidInvoiceAccess())) return;
      current();
      const currentPlan = orgDetails.subscription_plan || "start";
      const amount = getSubscriptionInvoiceMonthlyAmount({
        plan: currentPlan,
        customPrice: orgDetails.custom_price,
        customDiscount: orgDetails.custom_discount,
      });
      const year = new Date().getFullYear();
      const { count } = await supabase.from("subscription_invoices").select("*", { count: "exact", head: true }).eq("organization_id", organizationId);
      const invoiceNum = `СЧ-${year}/${String((count || 0) + 1).padStart(4, "0")}`;
      const insertData: any = { organization_id: organizationId, invoice_number: invoiceNum, plan: currentPlan, amount, period_months: 1 };
      if (invoiceOtherPayer && invoiceBuyerName) {
        insertData.buyer_name = invoiceBuyerName;
        insertData.buyer_inn = invoiceBuyerInn || null;
        insertData.buyer_kpp = invoiceBuyerKpp || null;
      }
      const planInfo = SUBSCRIPTION_PLANS[currentPlan as keyof typeof SUBSCRIPTION_PLANS];
      const invoiceData: InvoiceData = {
        invoiceNumber: invoiceNum,
        invoiceDate: new Date().toLocaleDateString("ru-RU"),
        buyerName: insertData.buyer_name || d.organizationName || organizationName || "Организация",
        buyerInn: insertData.buyer_inn || orgDetails.inn,
        buyerKpp: insertData.buyer_kpp,
        planName: planInfo?.name || currentPlan,
        periodMonths: 1,
        amount,
      };
      const html = await generateInvoiceHtml(invoiceData);
      // The pending document is previewed through the safe print boundary when requested.
      setPendingInvoice({ html, insertData, invoiceNum, amount });
      toast.success("Счёт сформирован", { description: "Скачайте или распечатайте для сохранения" });
      setShowInvoiceDialog(false);
      setInvoiceOtherPayer(false); setInvoiceBuyerName(""); setInvoiceBuyerInn(""); setInvoiceBuyerKpp("");
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setGeneratingInvoice(false);
    }
  };

  const handleSavePendingInvoice = async (action: 'download' | 'print') => {
    if(!pendingInvoice || pendingSaveBusy.current) return;
    const draft=pendingInvoice;
    pendingSaveBusy.current=true;
    const current=captureDocumentOutputFence();
    let persisted=false;
    try {
      current();
      if(!(await confirmPrepaidInvoiceAccess())) return;
      current();
      const {data:invoice,error}=await supabase.from('subscription_invoices').insert(draft.insertData).select('id').single();
      if(error) throw error;
      persisted=true;
      setPendingInvoice(value=>value===draft?null:value);
      current();
      if(!invoice?.id) throw new Error('Счёт сохранён, но ответ реестра неполон. Обновите список счетов.');
      const orgDisplayName=d.organizationName || organizationName || 'Организация';
      // Delivery telemetry must not block an already persisted invoice or its file.
      try {
      await supabase.from('admin_notifications').insert({type:'invoice',title:'Новый счёт: '+draft.invoiceNum,message:'Организация «'+orgDisplayName+'» сформировала счёт на '+draft.amount.toLocaleString('ru-RU')+' ₽ (план: '+draft.insertData.plan+')',related_entity_id:organizationId,metadata:{invoice_id:(invoice as any).id,organization_id:organizationId,amount:draft.amount,plan:draft.insertData.plan}} as any);
      } catch { /* The invoice remains available even if the notice is unavailable. */ }
      current();
      setInvoices(prev=>[{id:(invoice as any).id,invoice_number:draft.invoiceNum,amount:draft.amount,status:'pending',plan:draft.insertData.plan,period_months:1,invoice_date:new Date().toISOString(),created_at:new Date().toISOString()},...prev]);
      if(action==='download') {
        if(await downloadHtmlWord(draft.html,'Счёт_'+draft.invoiceNum+'.docx')) {
          void notifyInvoiceOutput(invoice.id, 'docx_handoff', current);
          toast.success('Счёт сохранён, DOCX подготовлен');
        }
        else toast.warning('Счёт сохранён в реестре; повторите выгрузку существующего счёта');
      } else {
        await printHtmlContent(draft.html,'Счёт '+draft.invoiceNum);
        void notifyInvoiceOutput(invoice.id, 'print_requested', current);
        toast.success('Счёт отправлен на печать и сохранён');
      }
    } catch(error) {
      if(persisted) toast.warning('Счёт уже сохранён. Повторите выгрузку из реестра; создавать новый счёт не нужно.',{description:getErrorMessage(error)});
      else toast.error('Счёт не сохранён',{description:getErrorMessage(error)});
    } finally {pendingSaveBusy.current=false;}
  };

  const refreshCounterpartyDocs = async () => {
    if (!organizationId) return;
    const { data: allCompanies } = await supabase.from("companies").select("id, name").eq("organization_id", organizationId);
    if (allCompanies) {
      const companyIds = allCompanies.map(c => c.id);
      const companyMap = Object.fromEntries(allCompanies.map(c => [c.id, c.name]));
      const { data: docs } = await supabase.from("company_documents")
        .select("id, name, type, file_url, amount, is_paid, uploaded_at, contract_number, contract_date, company_id")
        .in("company_id", companyIds).order("uploaded_at", { ascending: false });
      setCounterpartyDocs((docs || []).map((doc: any) => ({ ...doc, company_name: companyMap[doc.company_id] || "—" })));
    }
  };

  return {
    d, plan, isFreePlan, isPostpaid, allowPrepaidInvoices,
    activeTab, setActiveTab, tabPrefilters,
    constructorTab, setConstructorTab,
    stampUrl, signatureUrl,
    handleStampUpload, handleSignatureUpload, handleStampRemove, handleSignatureRemove,
    billingDocs, invoices,
    
    counterpartySubTab, setCounterpartySubTab,
    counterpartyDocs, counterpartyLoading,
    // Act
    showActDialog, setShowActDialog,
    actDate, setActDate, actBasis, setActBasis, actAmount, setActAmount,
    actSubmitting, actOtherCustomer, setActOtherCustomer,
    actCustomerName, setActCustomerName, actCustomerInn, setActCustomerInn,
    actCustomerKpp, setActCustomerKpp, actCustomerDirector, setActCustomerDirector,
    actCustomerPosition, setActCustomerPosition, actInnSearching,
    pendingAct, setPendingAct,
    handleGenerateAct, handleSavePendingAct, handleActSearchByInn,
    openActDialogForInvoice, actSourceInvoiceId, setActSourceInvoiceId,
    // Invoice
    generatingInvoice, showInvoiceDialog, setShowInvoiceDialog,
    invoiceOtherPayer, setInvoiceOtherPayer,
    invoiceBuyerName, setInvoiceBuyerName,
    invoiceBuyerInn, setInvoiceBuyerInn,
    invoiceBuyerKpp, setInvoiceBuyerKpp,
    innSearching, pendingInvoice, setPendingInvoice,
    handleSearchByInn, handleGenerateInvoiceFromDocs, handleSavePendingInvoice,
    // Billing docs
    handleViewDoc, handleDownloadDoc, handleDeleteBillingDoc,
    // Contract
    showContractGenerator, setShowContractGenerator,
    orgRequisites, orgDetails,
    refreshCounterpartyDocs,
  };
}
