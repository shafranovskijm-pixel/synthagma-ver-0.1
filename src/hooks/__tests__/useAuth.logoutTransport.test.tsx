// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../useAuth';
import { supabase } from '@/integrations/supabase/client';

// Exercise the installed Supabase JS client. Only the transport is replaced.
// The test uses in-memory fixtures and cannot contact any real accounts.
const calls = vi.hoisted(() => [] as string[]);
vi.mock('@/utils/privateRuntimeCacheCleanup', () => ({ clearPrivateRuntimeCaches: async () => true }));
vi.mock('@/integrations/supabase/client', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  const fixture = createClient('https://logout-test.invalid', 'test-only', {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
          return Response.json({
            user: { id: 'qa-owner' }, access_token: 'in-memory-only', refresh_token: 'test-only',
            expires_in: 3600, token_type: 'bearer',
          });
        }
        if (url.pathname === '/auth/v1/logout') {
          calls.push(`${init?.method} ${url.pathname}${url.search}`);
          return new Response(null, { status: 204 });
        }
        if (url.pathname.startsWith('/rest/v1/rpc/')) return Response.json('admin');
        throw new Error('Unexpected request in isolated sign-out test');
      },
    },
  });
  return { supabase: fixture };
});

afterEach(() => {
  cleanup();
  supabase.auth.stopAutoRefresh();
  calls.length = 0;
  sessionStorage.clear();
  localStorage.clear();
});

describe('SDK sign-out requests from the account context', () => {
  it.each([['signOut', 'local'], ['signOutEverywhere', 'global']] as const)(
    '%s sends only one explicit %s request', async (action, scope) => {
      const { error } = await supabase.auth.signInWithPassword({ email: 'qa@example.invalid', password: 'fixture' });
      expect(error).toBeNull();
      const { result } = renderHook(useAuth, { wrapper: AuthProvider });
      await waitFor(() => expect(result.current.user?.id).toBe('qa-owner'));
      await act(async () => { await result.current[action](); });
      expect(calls).toEqual([`POST /auth/v1/logout?scope=${scope}`]);
      expect(result.current.user).toBeNull();
      expect((await supabase.auth.getSession()).data.session).toBeNull();
    },
  );
});
