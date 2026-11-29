import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { EditorialWorkspace } from '@/api/rtn-editorial';
import { grantRtnScopedPilotAccess, prepareRtnPrivateQuestions, type RtnPrivateNormalizationStatus, type RtnPrivateRequest } from '@/api/rtn-private-normalization';

const field = 'min-h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm';
const pilotOrganizations = new Set(['cdd87239-1b04-47c9-8cd6-7ad57af4c54b', '0e29e728-bcc5-46e6-a339-066fb1e9c726', 'f7701297-2c10-4f8e-8123-4016cee9984f']);
const time = (value: string) => `${new Date(value).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
const needsSourcePlan = (value: RtnPrivateNormalizationStatus | null) => value?.error === 'RTN_PRIVATE_NORMALIZATION_SOURCE_PLAN_REQUIRED'
  || value?.error_code === 'rtn_private_normalization_source_plan_required' || value?.stage?.error_code === 'rtn_private_normalization_source_plan_required';
export function RtnPrivateSourcePreparation({ workspace, organizationId, onChanged }: { workspace: EditorialWorkspace; organizationId: string; onChanged(): Promise<void> }) {
  const sourceIds = new Set(workspace.sources.filter(s => s.code === 'rtn-energy-supervision-public').map(s => s.id));
  const revisions = workspace.source_revisions.filter(r => sourceIds.has(r.source_id)).sort((a, b) => b.captured_at.localeCompare(a.captured_at));
  const parents = workspace.banks.filter(b => sourceIds.has(b.source_id) && !b.parent_bank_id);
  const [selected, setSelected] = useState(''), [status, setStatus] = useState<RtnPrivateNormalizationStatus | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [parentId, setParentId] = useState('');
  const running = useRef(false), request = useRef<RtnPrivateRequest | null>(null), grantRequest = useRef<{ requestId: string; organizationId: string; parentId: string } | null>(null);
  const refreshedReceipts = useRef(new Set<string>());
  const revisionId = selected || revisions[0]?.id || '';
  const stage = status?.stage;
  const current = !!status?.source.active && status.source.currentness && status.source.private_original_available;
  const complete = stage?.status === 'committed' && stage.still_current && current;
  const planRequired = current && !complete && needsSourcePlan(status);
  async function run(prepare: boolean) {
    if (running.current || !revisionId) return;
    running.current = true; setBusy(true); setError(''); setNotice('');
    try {
      let next = await prepareRtnPrivateQuestions({ action: 'status', sourceRevisionId: revisionId }); setStatus(next);
      if (prepare && !needsSourcePlan(next) && next.source.active && next.source.currentness && next.source.private_original_available && !next.source.source_busy && next.source.normalization_required && next.stage?.status !== 'committed') {
        const resumable = next.stage && ['building', 'ready'].includes(next.stage.status);
        if (resumable) request.current = { action: 'resume', sourceRevisionId: revisionId, requestId: next.stage!.request_id, stageId: next.stage!.stage_id,
          expectedSourceGeneration: next.source.source_generation, expectedOriginalSha256: next.source.sha256 };
        else if (!request.current || request.current.sourceRevisionId !== revisionId || request.current.expectedSourceGeneration !== next.source.source_generation
          || request.current.expectedOriginalSha256 !== next.source.sha256 || next.stage?.status === 'aborted' || next.stage?.status === 'stale') request.current = {
          action: 'prepare', sourceRevisionId: revisionId, requestId: crypto.randomUUID(), expectedSourceGeneration: next.source.source_generation, expectedOriginalSha256: next.source.sha256 };
        next = await prepareRtnPrivateQuestions(request.current!); setStatus(next);
      }
      if (needsSourcePlan(next)) request.current = null;
      else if (next.error || next.error_code || next.stage?.error_code) setError('Сервер не завершил действие. Проверьте состояние перед продолжением.');
      if (next.stage?.status === 'committed' && next.stage.still_current && next.source.active && next.source.currentness && next.source.private_original_available) {
        const receipt = next.stage.final_receipt!, ids = receipt.bank_revisions.map(b => b.bank_revision_id).sort();
        const fingerprint = `${next.stage.stage_id}:${receipt.manifest_sha256}:${ids.join(',')}`;
        const alreadyVisible = ids.every(id => workspace.bank_revisions.some(b => b.id === id));
        if (!alreadyVisible && !refreshedReceipts.current.has(fingerprint)) { await onChanged(); refreshedReceipts.current.add(fingerprint); }
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось проверить состояние.'); }
    finally { running.current = false; setBusy(false); }
  }
  async function grant() {
    if (running.current || !parentId || !pilotOrganizations.has(organizationId) || workspace.rollout?.stage !== 'pilot') return;
    running.current = true; setBusy(true); setError(''); setNotice('');
    try {
      if (!grantRequest.current || grantRequest.current.organizationId !== organizationId || grantRequest.current.parentId !== parentId) grantRequest.current = { requestId: crypto.randomUUID(), organizationId, parentId };
      await grantRtnScopedPilotAccess({ requestId: grantRequest.current.requestId, organizationId, parentBankId: parentId, expectedGranted: false,
        reason: 'Пилот проверенного учебного раздела Ростехнадзора в выбранной организации.', evidence: { purpose: 'reviewed_energy_pilot', bank_code: parents.find(b => b.id === parentId)?.code } });
      setNotice('Доступ к выбранному банку открыт.'); await onChanged();
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось изменить доступ.'); }
    finally { running.current = false; setBusy(false); }
  }
  return <details className="min-w-0 rounded-xl border border-border p-3">
    <summary className="cursor-pointer text-sm font-medium">Вопросы энергонадзора из сохранённого оригинала</summary>
    <div className="mt-3 min-w-0 space-y-3">
      <p className="text-xs text-muted-foreground">Разбор сохраняет формулировки и варианты. Учебные ответы утверждаются отдельно.</p>
      {!revisions.length ? <p className="text-sm">Сначала сохраните официальный XLSX через загрузку оригинала.</p> : <>
        <label className="block min-w-0 space-y-1 text-sm">Сохранённый оригинал<select className={field} value={revisionId} disabled={busy} onChange={e => { setSelected(e.target.value); setStatus(null); setError(''); request.current = null; }}>
          {revisions.map(r => <option key={r.id} value={r.id}>{r.captured_at.slice(0, 10)} · {r.sha256.slice(0, 12)}</option>)}
        </select></label>
        <div className="flex flex-wrap gap-2"><Button className="h-auto min-h-10 max-w-full whitespace-normal" disabled={busy || complete || planRequired || !!status && (!current || status.source.source_busy || !status.source.normalization_required)} onClick={() => void run(true)}>{busy ? 'Проверяем и сохраняем…' : stage && ['building', 'ready'].includes(stage.status) ? 'Продолжить разбор' : 'Подготовить вопросы из сохранённого файла'}</Button>
          <Button variant="outline" disabled={busy} onClick={() => void run(false)}>Обновить состояние</Button></div>
      </>}
      {status && <div className="min-w-0 space-y-2 text-sm" aria-label="Состояние подготовки вопросов">
        <p className="text-xs text-muted-foreground">Оригинал сохранён: {time(status.source.original_captured_at)}.</p>
        {!status.source.currentness ? <p role="alert">Это прежний оригинал. Выберите актуальную сохранённую редакцию.</p> : status.source.source_busy ? <p role="status">Источник сейчас проверяется. Обновите состояние после завершения проверки.</p>
          : complete ? <><p role="status">Разбор завершён: {stage!.final_receipt!.bank_revisions.length} банков, {stage!.final_receipt!.question_count} вопросов.</p><p>Далее нужна предметная проверка учебных ответов.</p><p className="text-xs text-muted-foreground">Разбор сохранён: {time(stage!.final_receipt!.normalized_at)}.</p></>
          : planRequired ? <><p role="status">Оригинал сохранён; для него ещё не подготовлен проверенный разбор. Текущие учебные редакции не изменены.</p><p>После подготовки разбора обновите состояние. Повторять загрузку оригинала не нужно.</p></>
          : stage?.status === 'committed' && !stage.still_current ? <p role="alert">Прежний разбор сохранён. Его нельзя считать текущим без новой проверки.</p>
          : stage && ['building', 'ready'].includes(stage.status) ? <p role="status">Сохранено частей: {stage.counts.received_chunks} из {stage.counts.expected_chunks}; вопросов: {stage.counts.received_questions} из {stage.counts.expected_questions}. Можно продолжить разбор.</p>
          : stage?.status === 'aborted' || stage?.status === 'stale' ? <p role="status">Этот разбор остановлен. Обновите состояние и начните новую подготовку актуального оригинала.</p>
          : !status.source.normalization_required ? <p role="status">Редакция формулировок уже существует. Проверьте её перед подготовкой учебных ответов.</p> : <p role="status">Оригинал готов к разбору.</p>}
        <p className="text-xs text-muted-foreground">Состояние официального сайта и даты выпуска перечня этой операцией не меняются.</p>
      </div>}
      {workspace.rollout?.stage === 'pilot' && pilotOrganizations.has(organizationId) && parents.length > 0 && <section className="space-y-2 border-t border-border pt-3" aria-label="Пилот выбранного банка">
        <label className="block min-w-0 space-y-1 text-sm">Банк для пилота в этой организации<select className={field} value={parentId} disabled={busy} onChange={e => { setParentId(e.target.value); grantRequest.current = null; setNotice(''); }}><option value="">Выберите один банк</option>{parents.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}</select></label>
        <Button variant="outline" className="h-auto min-h-10 max-w-full whitespace-normal" disabled={busy || !parentId} onClick={() => void grant()}>Разрешить пилот выбранного банка</Button>
      </section>}
      {notice && <p role="status" className="text-sm">{notice}</p>}{error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    </div>
  </details>;
}
