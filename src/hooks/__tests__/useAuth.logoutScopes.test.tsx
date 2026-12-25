// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../useAuth';

const sdk = vi.hoisted(() => ({
  getSession: vi.fn(),
  signOut: vi.fn(),
  signInWithPassword: vi.fn(),
  rpc: vi.fn(),
  emit: vi.fn(),
  clearPrivate: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      signOut: sdk.signOut,
      getSession: sdk.getSession,
      signInWithPassword: sdk.signInWithPassword,
      startAutoRefresh: vi.fn(),
      stopAutoRefresh: vi.fn(),
      onAuthStateChange: (cb: typeof sdk.emit) => {
        sdk.emit = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
    rpc: sdk.rpc,
  },
}));
vi.mock('@/utils/privateRuntimeCacheCleanup', () => ({ clearPrivateRuntimeCaches: sdk.clearPrivate }));

const session = (id = 'admin-a') => ({ user: { id } });
const sessionResult = (id?: string) => ({ data: { session: session(id) }, error: null });
function Account() {
  const { user, signOut } = useAuth();
  return user ? <button onClick={signOut}>Выйти</button> : <span>Вход</span>;
}
const account = <AuthProvider><Account /></AuthProvider>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  sdk.getSession.mockResolvedValue(sessionResult());
  sdk.rpc.mockResolvedValue({ data: 'admin', error: null });
  sdk.signOut.mockResolvedValue({ error: null });
  sdk.clearPrivate.mockResolvedValue(true);
});
afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); });

describe('logout scope', () => {
  it('uses local even when React supplies a click event, and drops guest chat state', async () => {
    render(account);
    localStorage.setItem('sintagma_support_conv_id', 'guest-conversation');
    localStorage.setItem('sintagma_support_guest_token', 'placeholder');
    fireEvent.click(await screen.findByRole('button', { name: 'Выйти' }));
    await screen.findByText('Вход');
    expect(sdk.signOut.mock.calls).toEqual([[{ scope: 'local' }]]);
    expect(localStorage.getItem('sintagma_support_conv_id')).toBeNull();
    expect(localStorage.getItem('sintagma_support_guest_token')).toBeNull();
    expect(localStorage.getItem('user_role')).toBeNull();
  });

  it('keeps failed local logout private across automatic refresh and reload, then retries locally', async () => {
    sdk.signOut.mockResolvedValueOnce({ error: new Error('offline') });
    const view = render(account);
    fireEvent.click(await screen.findByRole('button', { name: 'Выйти' }));
    await screen.findByRole('alert');
    act(() => sdk.emit('TOKEN_REFRESHED', session()));
    expect(screen.queryByRole('button', { name: 'Выйти' })).toBeNull();
    view.unmount();
    render(account);
    const retry = await screen.findByRole('button', { name: 'Повторить выход' });
    await waitFor(() => expect((retry as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(retry);
    await screen.findByText('Вход');
    expect(sdk.signOut.mock.calls).toEqual([[{ scope: 'local' }], [{ scope: 'local' }]]);
  });

  it('never retries local logout against another account', async () => {
    sdk.signOut.mockRejectedValueOnce(new Error('offline'));
    render(account);
    fireEvent.click(await screen.findByRole('button', { name: 'Выйти' }));
    const retry = await screen.findByRole('button', { name: 'Повторить выход' });
    sdk.getSession.mockResolvedValue(sessionResult('admin-b'));
    fireEvent.click(retry);
    await screen.findByRole('button', { name: 'Выйти' });
    expect(sdk.signOut).toHaveBeenCalledTimes(1);
  });

  it('waits for the explicit global request before clearing the account and guest chat', async () => {
    const { result } = renderHook(useAuth, { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.userRole).toBe('admin'));
    localStorage.setItem('sintagma_support_conv_id', 'guest-conversation');
    let finish!: () => void;
    sdk.signOut.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ error: null }); }));
    const pending = result.current.signOutEverywhere();
    await waitFor(() => expect(sdk.signOut).toHaveBeenCalledWith({ scope: 'global' }));
    expect(result.current.userRole).toBe('admin');
    expect(localStorage.getItem('sintagma_support_conv_id')).toBe('guest-conversation');
    await act(async () => { finish(); await pending; });
    expect(result.current.user).toBeNull();
    expect(result.current.userRole).toBeNull();
    expect(localStorage.getItem('sintagma_support_conv_id')).toBeNull();
  });

  it('reports a global logout failure without forcing the user out or falling back to local', async () => {
    const { result } = renderHook(useAuth, { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.userRole).toBe('admin'));
    sdk.signOut.mockResolvedValueOnce({ error: new Error('offline') });
    await expect(result.current.signOutEverywhere()).rejects.toThrow('offline');
    expect(sdk.signOut.mock.calls).toEqual([[{ scope: 'global' }]]);
    expect(result.current.userRole).toBe('admin');
  });

  it('rejects a stale global action if the SDK account changed', async () => {
    const { result } = renderHook(useAuth, { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.userRole).toBe('admin'));
    sdk.getSession.mockResolvedValueOnce(sessionResult('admin-b'));
    await expect(result.current.signOutEverywhere()).rejects.toThrow();
    expect(sdk.signOut).not.toHaveBeenCalled();
  });

  it('keeps forced global revocation for a blocked login even when the SDK rejects', async () => {
    const { result } = renderHook(useAuth, { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.userRole).toBe('admin'));
    sdk.signInWithPassword.mockResolvedValue({ data: { user: session().user, session: session() }, error: null });
    sdk.rpc.mockResolvedValueOnce({ data: true, error: null });
    sdk.signOut.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      const response = await result.current.signIn('test@example.invalid', 'synthetic');
      expect(response.error?.message).toContain('заблокирована');
    });
    expect(sdk.signOut.mock.calls).toEqual([[{ scope: 'global' }]]);
    expect(result.current.user).toBeNull();
  });
});
