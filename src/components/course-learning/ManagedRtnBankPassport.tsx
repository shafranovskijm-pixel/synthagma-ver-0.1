import { ExternalLink } from "lucide-react";
import type { ManagedReleasePassport } from "@/types/rtn-course-bridge";
import { managedRtnCoverage, managedRtnDateRows, managedRtnSourceCheckNotice } from "@/lib/managedRtnCoursePassport";
import { rtnQuestionBankOfficialUrl } from "@/lib/rtnQuestionBankIdentity";

export function ManagedRtnBankPassport({ passport, compact = false }: { passport: ManagedReleasePassport; compact?: boolean }) {
  const officialUrl = rtnQuestionBankOfficialUrl(passport.source.document_url) ?? rtnQuestionBankOfficialUrl(passport.source.page_url);
  const checkNotice = managedRtnSourceCheckNotice(passport.source);
  return <section className="min-w-0 space-y-3" aria-label="Паспорт банка вопросов Ростехнадзора">
    <div className="min-w-0 space-y-1">
      <p className="break-words text-sm font-medium">{managedRtnCoverage(passport.scope)}</p>
      <p className="break-words text-xs text-muted-foreground">{passport.scope.label}</p>
    </div>
    <dl className={`grid min-w-0 grid-cols-1 gap-x-5 gap-y-2 text-xs ${compact ? "sm:grid-cols-2" : "md:grid-cols-2"}`}>
      {managedRtnDateRows(passport).map(item => <div key={item.label} className="min-w-0"><dt className="text-muted-foreground">{item.label}</dt><dd className="break-words">{item.value}</dd></div>)}
    </dl>
    {checkNotice && <p className="text-xs text-muted-foreground">{checkNotice}</p>}
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
      {officialUrl ? <a href={officialUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary underline underline-offset-4">Официальный источник банка<ExternalLink className="h-3 w-3" /></a> : <span className="text-muted-foreground">Ссылка на официальный источник не подтверждена</span>}
      <span className="text-muted-foreground">Вопросы источника · учебные ответы СИНТАГМЫ</span>
    </div>
  </section>;
}
