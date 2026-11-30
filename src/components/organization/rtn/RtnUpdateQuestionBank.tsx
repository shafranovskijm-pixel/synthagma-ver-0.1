import { Database } from "lucide-react";
import type { RtnBank } from "@/types/rostechnadzor";
import type { RtnUpdateEvent } from "@/types/rtn-updates";
import { rtnQuestionBankIdentity } from "@/lib/rtnQuestionBankIdentity";

type BankReference = Pick<RtnBank, "id" | "source_id" | "code">;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const knownSources = new Set([
  "c8b8b3b6-39d7-430b-b198-b5073b0741b2",
  "b13b7a50-ed1b-41bd-aab7-a017e1869e6d",
  "69bb9b88-ac67-408f-9977-53a92afed950",
]);

/** An event's immutable original is independent of today's course release. */
export function RtnUpdateQuestionBank({ event, bank }: {
  event: RtnUpdateEvent;
  bank?: BankReference;
}) {
  if (event.kind !== "source_change" && event.kind !== "bank_release") return null;
  const matched = bank && UUID.test(bank.id) && bank.id === event.bank_id
    && knownSources.has(bank.source_id) && typeof bank.code === "string"
    && typeof event.source_revision_id === "string" && UUID.test(event.source_revision_id);
  const identity = matched ? rtnQuestionBankIdentity({
    code: bank.code,
    source_id: bank.source_id,
    source_revision_id: event.source_revision_id!,
    approved_on: null,
  }) : null;
  return <div role="group" aria-label="Банк вопросов изменения" className="min-w-0 space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3 sm:p-4">
    <div className="flex min-w-0 items-start gap-2">
      <Database aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-semibold text-primary">Банк вопросов Ростехнадзора</p>
        {identity?.code && <p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{identity.code} · {identity.title}</p>}
      </div>
    </div>
    <p className="break-words font-semibold [overflow-wrap:anywhere]">{identity?.editionLabel ?? "Дата официальной редакции не подтверждена"}</p>
    {identity?.approvalLabel && <p className="text-xs text-muted-foreground">{identity.approvalLabel}</p>}
  </div>;
}
