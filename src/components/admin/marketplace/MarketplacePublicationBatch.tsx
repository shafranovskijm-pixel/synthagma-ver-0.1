import { useLayoutEffect, useRef, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { platformCoursePublication } from "@/api/platformCoursePublication";
import { DOSSIER_SECTIONS, PASSPORT_FIELDS, PublicationError, PublicationIntents, isDossierFileReference,
  type PublicationTarget } from "@/lib/platformCoursePublication";
import { BatchError, batchSteps, parsePublicationBatch, runBatchItem,
  type BatchRow, type BatchStep } from "@/lib/platformPublicationBatch";
import { checkMarketplacePublicationStructure } from "./publicationStructuralCheck";
import type { ValidationRulesConfig } from "./validationHelpers";

interface Props { rules: ValidationRulesConfig; disabled: boolean; refresh: () => void }
const labels = {
  check: "Сверить с сервером", submit: "Сохранить предложения",
  review: "Подтвердить проверку", publish: "Подтвердить выпуск без активации",
};
const statuses = { check: "Сверено", submit: "Предложение сохранено", review: "Проверка принята", publish: "Выпуск подтверждён" };
const passport = {
  purpose: "Назначение", audience: "Аудитория", entry_requirements: "Входные требования", outcomes: "Результаты",
  teaching_plan: "Учебный план", workload: "Объём", assessment_criteria: "Критерии оценки", applicability: "Область применения",
};
const sections = {
  source_review: "Источники", subject_keys: "Проверка ключей", practices: "Практика", rights: "Права", document_links: "Документы",
};

async function listing(target: PublicationTarget) {
  const { data, error } = await supabase.from("marketplace_courses")
    .select("id, course_id, organization_id, is_active, is_validated, course:courses(id, organization_id, title)")
    .eq("id", target.marketplaceId).eq("course_id", target.courseId).single();
  if (error || !data) throw new PublicationError("unavailable");
  return data;
}

function DossierSummary({ row }: { row: BatchRow }) {
  const { item, title } = row;
  return <details className="rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">
    <summary className="cursor-pointer font-medium">{title} · {statuses[row.step]}</summary>
    <div className="mt-3 space-y-2 whitespace-pre-wrap">
      <p className="text-xs text-muted-foreground">Карточка {item.marketplaceId}<br />Курс {item.courseId}<br />SHA-256 {item.edition}</p>
      {PASSPORT_FIELDS.map(key => <p key={key}><b>{passport[key]}</b> · {item.dossier.passport[key]}</p>)}
      {DOSSIER_SECTIONS.map(key => {
        const section = item.dossier[key];
        return <div key={key} className="border-t pt-2">
          <b>{sections[key]}</b> · {section.state === "confirmed" ? "Подтверждено" : "Не применяется"}
          <p>{section.rationale}</p>
          {section.evidence.map((ref, i) => <p className="text-xs text-muted-foreground" key={i}>
            {ref.reference} · {ref.edition} · {ref.checked_at}
            {isDossierFileReference(ref) && <><br />{ref.reference_kind} · {ref.reference_id} · {ref.file_receipt_id} · {ref.captured_edition_id} · {ref.source_org_version_id} · {ref.file_bytes_sha256}</>}
          </p>)}
        </div>;
      })}
      <p><b>Основание решения</b> · {item.notes}</p>
      <p>Следующая проверка · {new Date(item.nextReviewAt).toLocaleString("ru-RU")}</p>
      {row.proposalId && <p>Предложение · {row.proposalId}</p>}
      {row.reviewId && <p>Решение · {row.reviewId}</p>}
      {row.receiptId && <p>Подтверждение выпуска · {row.receiptId}</p>}
    </div>
  </details>;
}

function message(error: unknown) {
  if (error instanceof BatchError) return error.message;
  if (error instanceof PublicationError && error.code === "forbidden") return "Проверьте права администратора.";
  if (error instanceof PublicationError && error.code === "stale") return "Редакция или состояние карточки изменились.";
  return "Не удалось подтвердить состояние на сервере.";
}

function BatchDialog({ actorId, rules, refresh, close }: Props & { actorId: string; close: () => void }) {
  const [input, setInput] = useState("");
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [progress, setProgress] = useState("");
  const [failure, setFailure] = useState("");
  const [signed, setSigned] = useState(false);
  const [intents] = useState(() => new PublicationIntents());
  const mounted = useRef(false), locked = useRef(false), refreshNeeded = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const next: BatchStep | undefined = rows.length
    ? batchSteps.find((_, i) => rows.some(row => batchSteps.indexOf(row.step) < i)) : "check";
  function replace(value: string) {
    setInput(value); setFailure(""); setRows([]); setSigned(false);
  }
  async function readFile(file?: File) {
    if (!file || locked.current) return;
    locked.current = true;
    replace(""); setProgress("Читаю файл…");
    try {
      const content = await file.text();
      if (mounted.current) replace(content);
    } catch { if (mounted.current) setFailure("Не удалось прочитать файл. Вставьте JSON в поле."); }
    finally { locked.current = false; if (mounted.current) setProgress(""); }
  }
  async function run(step: BatchStep) {
    if (locked.current || !mounted.current || step !== next || (step === "review" && !signed)) return;
    locked.current = true;
    setFailure(""); setSigned(false);
    let position = "";
    try {
      const items = step === "check" ? parsePublicationBatch(input) : rows.map(r => r.item);
      const result: BatchRow[] = [];
      // PCR acquires a nonblocking lock per moderator. Never run RPCs concurrently.
      for (const [index, item] of items.entries()) {
        if (!mounted.current) return;
        position = (index + 1) + " из " + items.length;
        setProgress(labels[step] + " · " + position);
        if (step === "publish") refreshNeeded.current = true;
        result.push(await runBatchItem({
          actorId, gateway: platformCoursePublication, intents, listing, isCurrent: () => mounted.current,
          structure: (target, edition) => checkMarketplacePublicationStructure(target, edition, rules, true),
        }, item, step, rows[index]));
      }
      if (mounted.current) setRows(result);
    } catch (error) {
      if (!mounted.current) return;
      setRows([]);
      setFailure((position ? "Остановлено на редакции " + position + ". " : "") + message(error) +
        (step !== "check" ? " Уже выполненные шаги сохранены. Повторите сверку с сервером." : ""));
    } finally {
      locked.current = false;
      if (mounted.current) setProgress("");
    }
  }
  return <Dialog open onOpenChange={open => {
    if (!open && !locked.current) { close(); if (refreshNeeded.current) refresh(); }
  }}>
    <DialogContent className="w-[95vw] max-w-3xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Проверить пакет редакций</DialogTitle>
        <DialogDescription>Только новые скрытые карточки СИНТАГМЫ. Действующие курсы остаются в магазине. Каждый шаг подтверждается отдельно.</DialogDescription>
      </DialogHeader>
      {rows.length === 0 ? <div className="grid min-w-0 gap-3">
        <label className="text-sm">Файл JSON
          <Input type="file" accept=".json,application/json" disabled={!!progress} onChange={e => {
            const file = e.target.files?.[0]; e.target.value = ""; void readFile(file);
          }} />
        </label>
        <label className="text-sm">Или вставьте JSON
          <Textarea className="mt-1 font-mono text-xs" rows={6} value={input} spellCheck={false}
            disabled={!!progress} onChange={e => replace(e.target.value)} />
        </label>
      </div> : <>
        <div className="min-w-0 space-y-2 overflow-y-auto max-h-[42vh]">
          {rows.map(row => <DossierSummary key={row.item.marketplaceId} row={row} />)}
        </div>
        {next === "review" && <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={signed} disabled={!!progress} onChange={e => setSigned(e.target.checked)} />
          Я проверил досье и основания решений для этих редакций.
        </label>}
      </>}
      {failure && <div role="alert" className="text-sm text-destructive">{failure}</div>}
      <div role="status" className="text-sm text-muted-foreground">
        {progress || (!next ? "Выпуск подтверждён. Карточки остаются скрытыми." :
          next === "check" ? "Сверка не меняет данные." : "Раскройте название курса, чтобы посмотреть досье.")}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {!!rows.length && <Button variant="outline" disabled={!!progress} onClick={() => replace(input)}>К пакету</Button>}
        {next && <Button className="h-auto whitespace-normal" disabled={!!progress || !input.trim() || (next === "review" && !signed)}
          onClick={() => void run(next)}>{labels[next]}{rows.length ? " · " + rows.filter(r => batchSteps.indexOf(r.step) < batchSteps.indexOf(next)).length : ""}</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}

export function MarketplacePublicationBatch(props: Props) {
  const auth = useAuth();
  const [openedBy, setOpenedBy] = useState<string | null>(null);
  if (auth.loading || auth.authError || auth.userRole !== "admin" || !auth.user?.id) return null;
  const actorId = auth.user.id;
  return <>
    <Button variant="outline" size="sm" className="rounded-xl" disabled={props.disabled} onClick={() => setOpenedBy(actorId)}>
      <ClipboardCheck className="mr-1.5 h-4 w-4" />Проверить пакет редакций
    </Button>
    {openedBy === actorId && <BatchDialog key={actorId} actorId={actorId} {...props} close={() => setOpenedBy(null)} />}
  </>;
}
