import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ prepare: vi.fn(), grant: vi.fn() }));
vi.mock('@/api/rtn-private-normalization', () => ({ prepareRtnPrivateQuestions: mocks.prepare, grantRtnScopedPilotAccess: mocks.grant }));
import { RtnPrivateSourcePreparation } from './RtnPrivateSourcePreparation';
import { publicStatus, requestId, revisionId, stageId, techOrg, workspace } from '../../../../tests/energy-private/public-status-fixture';
beforeEach(() => vi.clearAllMocks());
const open = () => fireEvent.click(screen.getByText('Вопросы энергонадзора из сохранённого оригинала'));
describe('private-original preparation inside existing admin editor', () => {
  it('keeps an unsupported captured original pending without retrying preparation or claiming an HTTP failure', async () => {
    const pending = { ...publicStatus(), error: 'RTN_PRIVATE_NORMALIZATION_SOURCE_PLAN_REQUIRED' };
    mocks.prepare.mockResolvedValueOnce(publicStatus()).mockResolvedValueOnce(pending);
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={vi.fn()} />); open();
    fireEvent.click(screen.getByRole('button', { name: 'Подготовить вопросы из сохранённого файла' }));
    await screen.findByText('Оригинал сохранён; для него ещё не подготовлен проверенный разбор. Текущие учебные редакции не изменены.');
    expect(screen.getByRole('button', { name: 'Подготовить вопросы из сохранённого файла' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Обновить состояние' })).toBeEnabled();
    expect(screen.getByText(/Оригинал сохранён: 2026-11-29 14:05:00 UTC/)).toBeVisible();
    expect(screen.getByText('Состояние официального сайта и даты выпуска перечня этой операцией не меняются.')).toBeVisible();
    expect(screen.queryByText('Оригинал готов к разбору.')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument(); expect(mocks.prepare).toHaveBeenCalledTimes(2);
  });
  it('reassesses a pending original on explicit refresh and then permits a reviewed plan', async () => {
    const pending = { ...publicStatus(), error: 'RTN_PRIVATE_NORMALIZATION_SOURCE_PLAN_REQUIRED' };
    mocks.prepare.mockResolvedValueOnce(pending).mockResolvedValueOnce(publicStatus()).mockResolvedValueOnce(publicStatus()).mockResolvedValueOnce(publicStatus('committed'));
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={vi.fn().mockResolvedValue(undefined)} />); open();
    fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' })); await screen.findByText(/для него ещё не подготовлен проверенный разбор/);
    fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' })); await screen.findByText('Оригинал готов к разбору.');
    fireEvent.click(screen.getByRole('button', { name: 'Подготовить вопросы из сохранённого файла' })); await screen.findByText('Разбор завершён: 7 банков, 3196 вопросов.');
    expect(mocks.prepare.mock.calls.map(c => c[0].action)).toEqual(['status', 'status', 'status', 'prepare']);
  });
  it('does not carry a pending-plan decision to a different selected source revision', async () => {
    const w = workspace(), nextId = '55555555-5555-4555-8555-555555555555';
    w.source_revisions.push({ ...w.source_revisions[0], id: nextId, sha256: 'a'.repeat(64), captured_at: '2026-11-28T14:05:00Z' });
    mocks.prepare.mockResolvedValueOnce({ ...publicStatus(), error: 'RTN_PRIVATE_NORMALIZATION_SOURCE_PLAN_REQUIRED' });
    render(<RtnPrivateSourcePreparation workspace={w} organizationId={techOrg} onChanged={vi.fn()} />); open();
    fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' })); await screen.findByText(/для него ещё не подготовлен проверенный разбор/);
    fireEvent.change(screen.getByLabelText('Сохранённый оригинал'), { target: { value: nextId } });
    expect(screen.queryByText(/для него ещё не подготовлен проверенный разбор/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Подготовить вопросы из сохранённого файла' })).toBeEnabled(); expect(mocks.prepare).toHaveBeenCalledTimes(1);
  });
  it('does no automatic requests or grants and explains a missing original', () => {
    const w = workspace(); w.source_revisions = []; render(<RtnPrivateSourcePreparation workspace={w} organizationId={techOrg} onChanged={vi.fn()} />); open();
    expect(screen.getByText('Сначала сохраните официальный XLSX через загрузку оригинала.')).toBeVisible(); expect(mocks.prepare).not.toHaveBeenCalled(); expect(mocks.grant).not.toHaveBeenCalled();
  });
  it('prepares explicitly, shows progress and resumes the exact same stage', async () => {
    const changed = vi.fn().mockResolvedValue(undefined); mocks.prepare.mockResolvedValueOnce(publicStatus()).mockResolvedValueOnce({ ...publicStatus('building'), continue_required: true }).mockResolvedValueOnce(publicStatus('building')).mockResolvedValueOnce(publicStatus('committed'));
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={changed} />); open(); fireEvent.click(screen.getByRole('button', { name: 'Подготовить вопросы из сохранённого файла' }));
    await screen.findByText(/Сохранено частей: 1 из 17/); expect(screen.getByText(/2026-11-29 14:05:00 UTC/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить разбор' })); await screen.findByText('Разбор завершён: 7 банков, 3196 вопросов.');
    expect(mocks.prepare.mock.calls[3][0]).toEqual({ action: 'resume', sourceRevisionId: revisionId, requestId, stageId, expectedSourceGeneration: 1, expectedOriginalSha256: 'd'.repeat(64) });
    expect(changed).toHaveBeenCalledTimes(1); expect(mocks.grant).not.toHaveBeenCalled();
  });
  it('recovers an actor-owned stage after component remount without a new request id', async () => {
    mocks.prepare.mockResolvedValueOnce(publicStatus('building')).mockResolvedValueOnce(publicStatus('committed'));
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={vi.fn().mockResolvedValue(undefined)} />); open();
    fireEvent.click(screen.getByRole('button', { name: 'Подготовить вопросы из сохранённого файла' })); await screen.findByText('Разбор завершён: 7 банков, 3196 вопросов.');
    expect(mocks.prepare.mock.calls[1][0].requestId).toBe(requestId); expect(mocks.prepare.mock.calls[1][0].action).toBe('resume');
  });
  it('does not call an old committed stage current or reprocess a stale source', async () => {
    const old = publicStatus('committed'); old.source.currentness = false; old.stage!.still_current = false; mocks.prepare.mockResolvedValueOnce(old);
    const changed = vi.fn(); render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={changed} />); open(); fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' }));
    await screen.findByText('Это прежний оригинал. Выберите актуальную сохранённую редакцию.'); expect(screen.queryByText(/Разбор завершён:/)).not.toBeInTheDocument(); expect(changed).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Подготовить вопросы из сохранённого файла' })).toBeDisabled();
  });
  it('prevents double-click work while status is unresolved', async () => {
    let done!: (x: any) => void; mocks.prepare.mockReturnValueOnce(new Promise(resolve => { done = resolve; }));
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={vi.fn()} />); open(); const button = screen.getByRole('button', { name: 'Обновить состояние' }); fireEvent.click(button); fireEvent.click(button);
    expect(mocks.prepare).toHaveBeenCalledTimes(1); await act(async () => done(publicStatus()));
  });
  it('grants only the selected parent in the explicit Tech pilot action', async () => {
    mocks.grant.mockResolvedValue({ granted: true }); const changed = vi.fn().mockResolvedValue(undefined);
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={changed} />); open(); const parent = publicStatus().source.banks[5];
    fireEvent.change(screen.getByLabelText('Банк для пилота в этой организации'), { target: { value: parent.bank_id } }); fireEvent.click(screen.getByRole('button', { name: 'Разрешить пилот выбранного банка' }));
    await screen.findByText('Доступ к выбранному банку открыт.'); expect(mocks.grant.mock.calls[0][0]).toMatchObject({ organizationId: techOrg, parentBankId: parent.bank_id, expectedGranted: false }); expect(changed).toHaveBeenCalledTimes(1); expect(mocks.prepare).not.toHaveBeenCalled();
  });
  it('does not offer pilot grants to unrelated organizations or after paid rollout', () => {
    const w = workspace(); const { rerender } = render(<RtnPrivateSourcePreparation workspace={w} organizationId={revisionId} onChanged={vi.fn()} />); open(); expect(screen.queryByLabelText('Пилот выбранного банка')).not.toBeInTheDocument();
    w.rollout!.stage = 'paid'; rerender(<RtnPrivateSourcePreparation workspace={w} organizationId={techOrg} onChanged={vi.fn()} />); expect(screen.queryByLabelText('Пилот выбранного банка')).not.toBeInTheDocument(); expect(mocks.grant).not.toHaveBeenCalled();
  });
  it('keeps safe progress visible and shows a server conflict without claiming success', async () => {
    const conflict = publicStatus('building'); conflict.error_code = 'rtn_private_normalization_request_conflict'; mocks.prepare.mockResolvedValue(conflict);
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={vi.fn()} />); open(); fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' }));
    await screen.findByText('Сервер не завершил действие. Проверьте состояние перед продолжением.'); expect(screen.getByText(/Сохранено частей: 1 из 17/)).toBeVisible(); expect(screen.queryByText(/Разбор завершён:/)).not.toBeInTheDocument();
  });
  it('does not call an old-parser committed receipt current when its original is still current', async () => {
    const old = publicStatus('committed'); old.stage!.parser_revision = 'energy-xlsx-v0:old-parser'; old.stage!.final_receipt!.parser_revision = old.stage!.parser_revision; old.stage!.still_current = false; mocks.prepare.mockResolvedValue(old);
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={vi.fn()} />); open(); fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' }));
    await screen.findByText('Прежний разбор сохранён. Его нельзя считать текущим без новой проверки.'); expect(screen.queryByText(/Разбор завершён:/)).not.toBeInTheDocument();
  });
  it('uses a different pilot request id after the organization changes with the same selected parent', async () => {
    mocks.grant.mockResolvedValue({ granted: true }); const w = workspace(), changed = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<RtnPrivateSourcePreparation workspace={w} organizationId={techOrg} onChanged={changed} />); open(); const parent = publicStatus().source.banks[5];
    fireEvent.change(screen.getByLabelText('Банк для пилота в этой организации'), { target: { value: parent.bank_id } }); fireEvent.click(screen.getByRole('button', { name: 'Разрешить пилот выбранного банка' })); await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    const first = mocks.grant.mock.calls[0][0]; rerender(<RtnPrivateSourcePreparation workspace={w} organizationId="f7701297-2c10-4f8e-8123-4016cee9984f" onChanged={changed} />);
    fireEvent.click(screen.getByRole('button', { name: 'Разрешить пилот выбранного банка' })); await waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    expect(mocks.grant.mock.calls[1][0].organizationId).toBe('f7701297-2c10-4f8e-8123-4016cee9984f'); expect(mocks.grant.mock.calls[1][0].parentBankId).toBe(parent.bank_id); expect(mocks.grant.mock.calls[1][0].requestId).not.toBe(first.requestId);
  });
  it('skips an already visible receipt and refreshes a newly seen receipt at most once', async () => {
    const committed = publicStatus('committed'), w = workspace(), changed = vi.fn().mockResolvedValue(undefined); mocks.prepare.mockResolvedValue(committed);
    w.bank_revisions = committed.stage!.final_receipt!.bank_revisions.map(b => ({ id: b.bank_revision_id, bank_id: b.bank_id, source_revision_id: revisionId, question_count: b.question_count, created_at: '2026-11-29T14:07:00Z' }));
    const { unmount } = render(<RtnPrivateSourcePreparation workspace={w} organizationId={techOrg} onChanged={changed} />); open(); fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' })); await screen.findByText('Разбор завершён: 7 банков, 3196 вопросов.'); expect(changed).not.toHaveBeenCalled(); unmount();
    render(<RtnPrivateSourcePreparation workspace={workspace()} organizationId={techOrg} onChanged={changed} />); open(); fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' })); await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Обновить состояние' })); await waitFor(() => expect(mocks.prepare).toHaveBeenCalledTimes(3)); expect(changed).toHaveBeenCalledTimes(1);
  });
});
