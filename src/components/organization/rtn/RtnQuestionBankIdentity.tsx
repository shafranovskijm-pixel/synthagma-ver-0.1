import { Database, ExternalLink } from "lucide-react";
import { rtnQuestionBankIdentity, rtnQuestionBankOfficialUrl, type RtnQuestionBankIdentityInput } from "@/lib/rtnQuestionBankIdentity";

export function RtnQuestionBankIdentity({ bank, officialUrl }: {
  bank: RtnQuestionBankIdentityInput;
  officialUrl?: string | null;
}) {
  const identity = rtnQuestionBankIdentity(bank);
  const url = rtnQuestionBankOfficialUrl(officialUrl);
  return <section aria-label="Банк вопросов курса" className="min-w-0 space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-3 sm:p-4">
    <div className="flex min-w-0 items-start gap-2">
      <Database className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Банк вопросов Ростехнадзора</p>
        <p className="break-words text-sm font-semibold [overflow-wrap:anywhere]">{identity.code ? `${identity.code} · ` : ""}{identity.title}</p>
      </div>
    </div>
    <div className="min-w-0 space-y-1">
      <p className="break-words font-semibold [overflow-wrap:anywhere]">{identity.editionLabel}</p>
      {identity.approvalLabel && <p className="text-xs text-muted-foreground">{identity.approvalLabel}</p>}
    </div>
    <dl className="min-w-0 space-y-2 text-sm">
      <div><dt className="text-xs text-muted-foreground">{identity.receivedLabel}</dt><dd className="break-words font-medium">{identity.receivedAt ? `${identity.receivedAt} МСК` : "Дата загрузки не подтверждена"}</dd></div>
      <div><dt className="text-xs text-muted-foreground">{identity.audienceLabel}</dt><dd className="break-words [overflow-wrap:anywhere]">{identity.audience}</dd></div>
    </dl>
    <p className="break-words text-xs text-muted-foreground">{identity.coverageLabel}</p>
    {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm text-primary underline underline-offset-4">Официальный источник банка<ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /></a>}
  </section>;
}
