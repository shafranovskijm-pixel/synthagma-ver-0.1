import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { captureDocumentOutputFence } from '@/lib/documents/outputFence';
import { DRIVING_PREFERENCE_EVENT, readDrivingModulePreference, saveDrivingModulePreference, type DrivingModulePreference } from '@/lib/driving-school/module-preference';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';

export function OrganizationDrivingSchoolPreference({ organizationId, canEdit }: { organizationId: string; canEdit: boolean }) {
  const { user } = useAuth();
  const userId = user?.id;
  const identity = useRef({ organizationId, userId, canEdit, generation: 0 });
  if (identity.current.organizationId !== organizationId || identity.current.userId !== userId || identity.current.canEdit !== canEdit) {
    identity.current = { organizationId, userId, canEdit, generation: identity.current.generation + 1 };
  }
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; identity.current.generation++; };
  }, []);
  const [status, setStatus] = useState<DrivingModulePreference | null>(null);
  const [draft, setDraft] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loadedFor, setLoadedFor] = useState('');
  const contextKey = `${userId ?? ''}:${organizationId}`;
  useEffect(() => {
    let active = true;
    setStatus(null); setLoadedFor(''); setError(''); setBusy(false);
    if (!userId || !organizationId) return;
    readDrivingModulePreference(organizationId).then(next => {
      if (!active) return;
      setStatus(next); setDraft(next.enabled); setLoadedFor(contextKey);
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : 'Не удалось проверить тип организации');
    });
    return () => { active = false; };
  }, [organizationId, userId, retry, canEdit]);
  const ready = loadedFor === contextKey && !!status;
  const editable = ready && canEdit && status.can_configure;
  const save = async () => {
    if (!editable || busy) return;
    const selected = draft, actor = userId, org = organizationId, generation = identity.current.generation;
    const current = captureDocumentOutputFence();
    const isCurrent = () => mounted.current && identity.current.generation === generation
      && identity.current.organizationId === org && identity.current.userId === actor && identity.current.canEdit;
    setBusy(true); setError('');
    try {
      current();
      const next = await saveDrivingModulePreference(org, selected);
      current();
      if (!isCurrent()) return;
      setStatus(next); setDraft(next.enabled);
      window.dispatchEvent(new CustomEvent(DRIVING_PREFERENCE_EVENT, { detail: { organizationId: org } }));
      toast.success('Тип организации сохранён');
    } catch (failure) {
      if (isCurrent()) setError(failure instanceof Error ? failure.message : 'Не удалось сохранить тип организации');
    } finally { if (isCurrent()) setBusy(false); }
  };
  return <Card className="rounded-2xl">
    <CardHeader><CardTitle className="text-base">Тип организации</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <label className="flex items-start gap-3">
        <Checkbox checked={ready && draft} disabled={!editable || busy} onCheckedChange={value => setDraft(value === true)} />
        <span><span className="font-medium">Моя организация — автошкола</span><span className="block text-sm text-muted-foreground mt-1">Показывать контур «Автошкола» в кабинете организации. Снятие отметки сохраняет данные школы и действующие привязки учеников и инструкторов.</span></span>
      </label>
      {!ready && !error && <p className="text-sm text-muted-foreground">Проверяем тип организации…</p>}
      {ready && status.connected && !status.preference_explicit && <p className="text-sm text-muted-foreground">Контур уже подключён. Его доступ сохранён по существующим данным.</p>}
      {ready && !status.can_configure && <p className="text-sm text-muted-foreground">Изменить тип может владелец организации.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {error && !ready && <Button variant="outline" onClick={() => setRetry(value => value + 1)}>Повторить проверку</Button>}
      <Button disabled={!editable || busy} onClick={() => void save()}>{busy ? 'Сохраняем…' : 'Сохранить тип организации'}</Button>
    </CardContent>
  </Card>;
}
