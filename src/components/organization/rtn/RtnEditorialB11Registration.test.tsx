import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RtnEditorialPanel } from './RtnEditorialPanel';
import type { EditorialWorkspace } from '@/api/rtn-editorial';

const auth = vi.hoisted(() => ({ current: { user: { id: 'test-admin' } as { id: string } | null, userRole: 'admin', authError: null as string | null } }));
const api = vi.hoisted(() => ({ getRtnEditorial: vi.fn(), registerRtnB11Source: vi.fn(), publishRtnModule: vi.fn(), reviewRtnModule: vi.fn(), rtnEditorialWorker: vi.fn(), openRtnPaidRollout: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth.current }));
vi.mock('@/api/rtn-editorial', () => api);
vi.mock('./RtnOfficialFileUpload', () => ({ RtnOfficialFileUpload: () => null }));
vi.mock('./RtnPrivateSourcePreparation', () => ({ RtnPrivateSourcePreparation: () => null }));
const data: EditorialWorkspace = { sources: [], banks: [], source_revisions: [], bank_revisions: [], key_sets: [], releases: [] };
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const refresh = vi.spyOn(client, 'invalidateQueries');
  render(<RtnEditorialPanel organizationId="test-org" />, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  return { client, refresh };
}
async function open() { fireEvent.click(screen.getByRole('button', { name: /Редакции и предметная проверка/ })); return screen.findByRole('button', { name: 'Подключить Б.1.1' }); }
beforeEach(() => { vi.resetAllMocks(); auth.current = { user: { id: 'test-admin' }, userRole: 'admin', authError: null }; api.getRtnEditorial.mockResolvedValue(data); api.registerRtnB11Source.mockResolvedValue({ source_id: 'test-source', bank_ids: [] }); });
afterEach(cleanup);

describe('explicit existing-admin B1.1 action', () => {
  it('never registers on mount/open and refreshes only after an explicit click', async () => {
    const { refresh } = mount(); expect(api.getRtnEditorial).not.toHaveBeenCalled(); expect(api.registerRtnB11Source).not.toHaveBeenCalled();
    const button = await open(); expect(api.registerRtnB11Source).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByText(/Источник Б.1.1 зарегистрирован. Загрузите официальный оригинал/);
    expect(api.registerRtnB11Source).toHaveBeenCalledTimes(1); expect(api.registerRtnB11Source.mock.calls[0]).toEqual([]);
    expect(refresh).toHaveBeenCalledWith({ queryKey: ['rtn-editorial'] }); expect(refresh).toHaveBeenCalledWith({ queryKey: ['rtn-workspace'] });
    expect(api.rtnEditorialWorker).not.toHaveBeenCalled(); expect(api.openRtnPaidRollout).not.toHaveBeenCalled(); expect(api.publishRtnModule).not.toHaveBeenCalled();
  });
  it.each(['organization', 'student'])('does not expose or invoke registration for a %s session', async userRole => {
    auth.current.userRole = userRole; mount(); expect(screen.queryByRole('button')).toBeNull(); expect(api.getRtnEditorial).not.toHaveBeenCalled(); expect(api.registerRtnB11Source).not.toHaveBeenCalled();
  });
  it('keeps an already connected source visible and disabled without issuing another registration', async () => {
    api.getRtnEditorial.mockResolvedValue({ ...data, sources: [{ id: 'b11', code: 'rtn-industrial-b1-1-public', title: 'Б.1.1' }] });
    mount(); fireEvent.click(screen.getByRole('button', { name: /Редакции и предметная проверка/ }));
    expect(await screen.findByRole('button', { name: 'Б.1.1 зарегистрирован' })).toBeDisabled(); expect(api.registerRtnB11Source).not.toHaveBeenCalled();
  });
  it('disables repeated clicks while the one registration is pending', async () => {
    let finish!: () => void; api.registerRtnB11Source.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    mount(); const button = await open(); fireEvent.click(button); await waitFor(() => expect(button).toBeDisabled()); fireEvent.click(button);
    expect(api.registerRtnB11Source).toHaveBeenCalledTimes(1); finish(); await screen.findByText(/Источник Б.1.1 зарегистрирован. Загрузите официальный оригинал/);
  });
  it('shows a failed registration without automatic retries; a deliberate retry uses the same action', async () => {
    api.registerRtnB11Source.mockRejectedValueOnce(new Error('Регистрация не подтверждена. Обновите данные.'));
    mount(); const button = await open(); fireEvent.click(button); await screen.findByRole('alert');
    expect(api.registerRtnB11Source).toHaveBeenCalledTimes(1); await waitFor(() => expect(button).not.toBeDisabled()); fireEvent.click(button);
    await screen.findByText(/Источник Б.1.1 зарегистрирован. Загрузите официальный оригинал/); expect(api.registerRtnB11Source).toHaveBeenCalledTimes(2);
    expect(api.rtnEditorialWorker).not.toHaveBeenCalled(); expect(api.openRtnPaidRollout).not.toHaveBeenCalled();
  });
});
