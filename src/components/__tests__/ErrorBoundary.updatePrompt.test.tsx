import React, { Suspense } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../ErrorBoundary';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { createApplicationUpdateCoordinator } from '@/utils/applicationUpdatePrompt';

const recovery = vi.hoisted(() => ({
  listeners: new Set<(notice: any) => void>(), available: vi.fn(), stopped: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: null } }) } } }));
vi.mock('@/utils/applicationUpdatePrompt', async importOriginal => {
  const original = await importOriginal<typeof import('@/utils/applicationUpdatePrompt')>();
  return { ...original, applicationUpdates: { available: (...args: unknown[]) => recovery.available(...args) },
    presentApplicationRecoveryUpdates: (listener: (notice: any) => void) => {
      recovery.listeners.add(listener); recovery.available();
      return () => { recovery.listeners.delete(listener); recovery.stopped(); };
    } };
});

afterEach(() => { cleanup(); recovery.listeners.clear(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('manual recovery survives the outer ErrorBoundary unmounting Sonner', () => {
  it('keeps the existing button bound to the current worker after a real second lazy failure', async () => {
    vi.useFakeTimers(); vi.spyOn(console, 'error').mockImplementation(() => {});
    let waiting: object | null = {}; let active: object | null = {};
    const first = waiting; const replacement = {}; const skip = vi.fn(); const reload = vi.fn();
    const coordinator = createApplicationUpdateCoordinator({
      waiting: () => waiting, active: () => active, skipWaiting: skip, reload,
      notice: value => { for (const listener of recovery.listeners) listener(value); },
      later: (callback, ms) => setTimeout(callback, ms), cancel: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
    });
    coordinator.markReady(); recovery.available.mockImplementation(() => coordinator.available());
    let toasterMounted = true;
    function ToasterLifetime() { React.useEffect(() => () => { toasterMounted = false; }, []); return null; }
    const failedImport = vi.fn().mockRejectedValue(new Error('TEST old chunk unavailable'));
    const Failed = lazyWithRetry(failedImport);
    const view = render(<ErrorBoundary><ToasterLifetime /><Suspense fallback={<p>TEST loading</p>}><Failed /></Suspense></ErrorBoundary>);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(failedImport).toHaveBeenCalledTimes(2);
    expect(toasterMounted).toBe(false);
    expect(screen.getByText('Произошла ошибка')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Перезагрузить' });
    expect(button).toHaveProperty('disabled', false);
    expect(skip).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
    waiting = replacement;
    fireEvent.click(button); // stale first-worker action can only refresh the visible choice
    expect(skip).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(skip).toHaveBeenCalledExactlyOnceWith(replacement);
    expect(skip.mock.calls[0][0]).toBe(replacement);
    expect(skip.mock.calls[0][0]).not.toBe(first);
    active = replacement;
    act(() => coordinator.activated(replacement));
    expect(reload).toHaveBeenCalledTimes(1);
    view.unmount(); expect(recovery.listeners.size).toBe(0);
  });
  it('unsubscribes on the existing try-again action without activating a worker', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const update = vi.fn(); recovery.available.mockImplementation(() => {
      for (const listener of recovery.listeners) listener({ failed: false, update });
    });
    let broken = true;
    function Content() { if (broken) throw new Error('TEST recoverable render error'); return <p>TEST recovered</p>; }
    render(<ErrorBoundary><Content /></ErrorBoundary>);
    expect(recovery.listeners.size).toBe(1);
    broken = false; fireEvent.click(screen.getByRole('button', { name: 'Попробовать снова' }));
    expect(screen.getByText('TEST recovered')).toBeTruthy();
    expect(recovery.listeners.size).toBe(0); expect(update).not.toHaveBeenCalled();
  });
  it('offers one manual reload for a missing lazy module and keeps the exact worker consent', async () => {
    vi.useFakeTimers(); vi.spyOn(console, 'error').mockImplementation(() => {});
    let waiting: object | null = {};
    let active: object | null = null;
    const skip = vi.fn(), reload = vi.fn();
    const coordinator = createApplicationUpdateCoordinator({
      waiting: () => waiting, active: () => active, skipWaiting: skip, reload,
      notice: value => { for (const listener of recovery.listeners) listener(value); },
      later: (callback, ms) => setTimeout(callback, ms), cancel: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
    });
    coordinator.markReady(); recovery.available.mockImplementation(() => coordinator.available());
    const load = vi.fn().mockRejectedValue(new TypeError('Failed to fetch dynamically imported module: https://example.test/assets/StudentDashboard-old.js'));
    const Failed = lazyWithRetry(load);
    render(<ErrorBoundary><Suspense fallback={<p>loading</p>}><Failed /></Suspense></ErrorBoundary>);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading').textContent).toBe('Не удалось загрузить раздел');
    const fresh = screen.getByRole('link', {name:'Открыть главную в новой вкладке'});
    expect(fresh.getAttribute('href')).toBe('/?__sintagma_home=1');
    expect(fresh.getAttribute('target')).toBe('_blank');
    expect(fresh.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByText('Попробовать снова')).toBeNull();
    expect(screen.getByText(/Проверьте интернет/).textContent).not.toContain('StudentDashboard');
    expect(reload).not.toHaveBeenCalled(); expect(skip).not.toHaveBeenCalled();
    const button = screen.getByRole('button', {name: 'Перезагрузить'});
    waiting = {};
    fireEvent.click(button);
    expect(skip).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(skip).toHaveBeenCalledExactlyOnceWith(waiting);
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(screen.getByRole('status').textContent).toContain('Обновление не завершилось');
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(button);
    active = waiting;
    act(() => coordinator.activated(active!));
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it.each(['Importing a module script failed.', 'error loading dynamically imported module: /assets/lesson.js', 'Loading chunk 124 failed.'])('recovers after a click without a waiting worker for %s', message => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn(), skip = vi.fn();
    const coordinator = createApplicationUpdateCoordinator<object>({
      waiting: () => null, active: () => null, skipWaiting: skip, reload,
      notice: value => { for (const listener of recovery.listeners) listener(value); },
      later: vi.fn(), cancel: vi.fn(),
    });
    coordinator.markReady(); recovery.available.mockImplementation(() => coordinator.available());
    function Broken(): never { throw new TypeError(message); }
    render(<ErrorBoundary><Broken /></ErrorBoundary>);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
    const button = screen.getByRole('button', {name: 'Перезагрузить'});
    fireEvent.click(button); fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1); expect(skip).not.toHaveBeenCalled();
  });
  it('retains ordinary retry for a failed API request', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    recovery.available.mockImplementation(() => {});
    function Broken(): never { throw new TypeError('Failed to fetch'); }
    render(<ErrorBoundary><Broken /></ErrorBoundary>);
    expect(screen.getByText('Произошла ошибка')).toBeTruthy();
    expect(screen.getByRole('button', {name: 'Попробовать снова'})).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
