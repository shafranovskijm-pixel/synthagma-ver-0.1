import { createContext, useContext, useEffect, useState, useRef, useCallback, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { getBaseUrl } from '@/utils/getBaseUrl';
import { setOfflineAuthActor, observeOfflineAccess } from '@/utils/courseCache';
import { clearPrivateRuntimeCaches } from '@/utils/privateRuntimeCacheCleanup';
import { clearAdminPreviewContexts, clearDisallowedAdminPreviews, resetAdminPreviewForAuth } from '@/utils/adminPreviewSession';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  userRole: 'admin' | 'organization' | 'student' | 'sales_manager' | 'company' | null;
  loading: boolean;
  authError: 'SESSION_UNAVAILABLE' | 'ROLE_UNAVAILABLE' | 'ACCESS_SUSPENDED' | null;
  retryAuth: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  signOutEverywhere: () => Promise<void>;
  refreshUserRole: (userId?: string) => Promise<AuthContextType['userRole']>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AUTH_REQUEST_TIMEOUT_MS = 12000;
const ROLE_FOCUS_REFRESH_INTERVAL_MS = 5000;
const LOCAL_LOGOUT_PENDING = 'sintagma_pending_local_logout';

function pendingLocalLogout(): string | null {
  try { return sessionStorage.getItem(LOCAL_LOGOUT_PENDING); }
  catch { return null; }
}

function clearGuestChat() {
  for (const key of ['sintagma_support_guest_token', 'sintagma_support_conv_id']) {
    try { localStorage.removeItem(key); } catch { /* Still sign out through the SDK. */ }
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [userRole, setUserRole] = useState<'admin' | 'organization' | 'student' | 'sales_manager' | 'company' | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<AuthContextType['authError']>(null);
  const initializationAttempt = useRef(0);
  
  const roleFetchInFlight = useRef<{
    userId: string;
    revision: number;
    promise: Promise<AuthContextType['userRole']>;
    controller: AbortController;
    active: boolean;
  } | null>(null);
  const authInitialized = useRef(false);
  const pendingLearnerHint = useRef(false);
  const authUserId = useRef<string | null>(null);
  const authRevision = useRef(0);
  const mounted = useRef(false);
  const [initialPendingActor] = useState(pendingLocalLogout);
  const [logoutFailed, setLogoutFailed] = useState(!!initialPendingActor);
  const [retryingLogout, setRetryingLogout] = useState(false);
  const pendingActor = useRef(initialPendingActor);

  const finishPendingLogout = useCallback(() => {
    pendingActor.current = null;
    try { sessionStorage.removeItem(LOCAL_LOGOUT_PENDING); } catch { /* Storage is optional. */ }
    setLogoutFailed(false);
  }, []);

  const applySession = useCallback((nextSession: Session | null) => {
    const nextUserId = nextSession?.user.id ?? null;
    // An SDK refresh after a failed local logout must not reopen the old account.
    if (pendingActor.current && nextUserId === pendingActor.current) return;
    if (pendingActor.current && nextUserId) finishPendingLogout();
    resetAdminPreviewForAuth(authUserId.current, nextUserId, authInitialized.current);
    setOfflineAuthActor(nextUserId);
    if (authUserId.current !== nextUserId) {
      // A new tab must not broadcast student -> null -> student to an open
      // course. The hint never grants a role. Wait for the server as usual.
      pendingLearnerHint.current = !authInitialized.current && authUserId.current === null
        && !!nextUserId && localStorage.getItem('user_role') === 'student';
      authRevision.current += 1;
      authUserId.current = nextUserId;
      if (roleFetchInFlight.current) { roleFetchInFlight.current.active = false; roleFetchInFlight.current.controller.abort(); }
      roleFetchInFlight.current = null;
      setAuthError(null);
      setUserRole(null);
      if (!pendingLearnerHint.current) localStorage.removeItem('user_role');
      void clearPrivateRuntimeCaches();
    }
    setSession(nextSession);
    setUser(nextSession?.user ?? null);
    if (!nextUserId) {
      setUserRole(null);
      localStorage.removeItem('user_role');
    }
  }, [finishPendingLogout]);

  const fetchUserRole = useCallback((userId: string): Promise<AuthContextType['userRole']> => {
    if (!mounted.current || authUserId.current !== userId) return Promise.resolve(null);
    const revision = authRevision.current;
    const existing = roleFetchInFlight.current;
    if (existing?.userId === userId && existing.revision === revision) return existing.promise;

    const request = {
      userId,
      revision,
      promise: Promise.resolve(null) as Promise<AuthContextType['userRole']>,
      controller: new AbortController(),
      active: true,
    };
    roleFetchInFlight.current = request;
    request.promise = (async () => {
      try {
        const query = supabase.rpc('get_user_role', { _user_id: userId });
        const abortable = typeof query.abortSignal === 'function' ? query.abortSignal(request.controller.signal) : query;
        const { data, error } = await withTimeout(Promise.resolve(abortable), AUTH_REQUEST_TIMEOUT_MS, 'role_timeout');
        if (!request.active || roleFetchInFlight.current !== request || !mounted.current || authRevision.current !== revision || authUserId.current !== userId) return null;
        if (error?.code === '42501' && error.message === 'organization_access_suspended') {
          pendingLearnerHint.current = false;
          setUserRole(null);localStorage.removeItem('user_role');
          setOfflineAuthActor(null);void clearPrivateRuntimeCaches();
          setAuthError('ACCESS_SUSPENDED');return null;
        }
        if (data && !error) {
          if (!['admin', 'organization', 'student', 'sales_manager', 'company'].includes(data)) throw new Error('role_unconfirmed');
          const role = data as AuthContextType['userRole'];
          setAuthError(null);
          clearDisallowedAdminPreviews(role ?? '');
          observeOfflineAccess(userId, `server-role:${role}`);
          setUserRole(role);
          pendingLearnerHint.current = false;
          localStorage.setItem('user_role', role!);
          return role;
        }
        // Preserve an already confirmed same-actor role; never infer a role on failure.
        setAuthError('ROLE_UNAVAILABLE');
        return null;
      } catch {
        if (request.active && mounted.current && authRevision.current === revision && authUserId.current === userId) setAuthError('ROLE_UNAVAILABLE');
        return null;
      } finally {
        // A failed initial lookup must not leave a stale hint behind. A late
        // request for an old account cannot clear the next account's hint.
        if (pendingLearnerHint.current && roleFetchInFlight.current === request
          && mounted.current && authRevision.current === revision && authUserId.current === userId) {
          pendingLearnerHint.current = false;
          if (localStorage.getItem('user_role') === 'student') localStorage.removeItem('user_role');
        }
        request.active = false;
        request.controller.abort();
        if (roleFetchInFlight.current === request) roleFetchInFlight.current = null;
      }
    })();
    return request.promise;
  }, []);

  const retryAuth = useCallback(async () => {
    const attempt = ++initializationAttempt.current;
    const revision = authRevision.current;
    setLoading(true);
    setAuthError(null);
    try {
      const { data: { session: nextSession }, error } = await withTimeout(
        supabase.auth.getSession(), AUTH_REQUEST_TIMEOUT_MS, 'auth_timeout',
      );
      if (!mounted.current || attempt !== initializationAttempt.current || revision !== authRevision.current) return;
      if (error) throw error;
      if (!nextSession && pendingActor.current) finishPendingLogout();
      applySession(nextSession);
      authInitialized.current = true;
      if (nextSession?.user) await fetchUserRole(nextSession.user.id);
    } catch {
      if (mounted.current && attempt === initializationAttempt.current && revision === authRevision.current) setAuthError('SESSION_UNAVAILABLE');
    } finally {
      if (mounted.current && attempt === initializationAttempt.current) { authInitialized.current = true; setLoading(false); }
    }
  }, [applySession, fetchUserRole, finishPendingLogout]);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    let focusRefreshPending = false;
    let lastFocusRefresh = -Infinity;
    const roleTimers = new Set<ReturnType<typeof setTimeout>>();

    // Access can change while a learner's tab is in the background. Re-read
    // the SDK session and the effective server role when the user returns.
    const refreshRoleOnReturn = async () => {
      if (disposed || !authInitialized.current || !authUserId.current
        || document.visibilityState !== 'visible' || focusRefreshPending
        || Date.now() - lastFocusRefresh < ROLE_FOCUS_REFRESH_INTERVAL_MS) return;
      focusRefreshPending = true;
      lastFocusRefresh = Date.now();
      const revision = authRevision.current;
      try {
        const { data: { session: currentSession }, error } = await withTimeout(
          supabase.auth.getSession(), AUTH_REQUEST_TIMEOUT_MS, 'auth_timeout',
        );
        if (disposed || error || revision !== authRevision.current) return;
        applySession(currentSession);
        if (currentSession?.user) await fetchUserRole(currentSession.user.id);
      } catch {
        // A transient connectivity failure preserves the current session.
      } finally {
        focusRefreshPending = false;
      }
    };

    // Sync role across tabs via storage events
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'user_role' && authUserId.current) {
        // Storage is only an invalidation hint. It cannot grant a server role.
        observeOfflineAccess(authUserId.current, `role-hint:${e.newValue}`);
        void fetchUserRole(authUserId.current);
      }
    };
    window.addEventListener('storage', handleStorageChange);

    // Visibility-based auto-refresh: only active tab refreshes tokens
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        supabase.auth.startAutoRefresh();
        void refreshRoleOnReturn();
      } else {
        supabase.auth.stopAutoRefresh();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', refreshRoleOnReturn);
    
    // Ensure auto-refresh is running for the initially visible tab
    if (document.visibilityState === 'visible') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }

    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (disposed) return;
        if (event === 'TOKEN_REFRESHED') {
          if (session) applySession(session);
          return;
        }
        
        if (event === 'SIGNED_OUT') {
          authRevision.current += 1;
          finishPendingLogout();
          clearGuestChat();
          applySession(null);
          setAuthError(null);
          setLoading(false);
          return;
        }
        
        if (session?.user) {
          applySession(session);
          const revision = authRevision.current;
          const timer = setTimeout(() => {
            roleTimers.delete(timer);
            if (!disposed && revision === authRevision.current) void fetchUserRole(session.user.id);
          }, 0);
          roleTimers.add(timer);
        } else if (authInitialized.current) {
          applySession(null);
        }
      }
    );

    // Check for existing session (the SDK lock remains intact; only the UI wait is bounded).
    void retryAuth();

    return () => {
      disposed = true;
      setOfflineAuthActor(null);
      mounted.current = false;
      authRevision.current += 1;
      initializationAttempt.current += 1;
      if (roleFetchInFlight.current) { roleFetchInFlight.current.active = false; roleFetchInFlight.current.controller.abort(); }
      roleFetchInFlight.current = null;
      for (const timer of roleTimers) clearTimeout(timer);
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', refreshRoleOnReturn);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [applySession, fetchUserRole, finishPendingLogout, retryAuth]);

  const signIn = async (email: string, password: string) => {
    const { data, error } = await withTimeout(
      supabase.auth.signInWithPassword({
        email,
        password,
      }),
      AUTH_REQUEST_TIMEOUT_MS,
      'auth_timeout'
    );
    
    if (!error && data?.user) {
      // Check if user is blocked before establishing session
      try {
        const { data: blocked } = await supabase.rpc('is_user_blocked', { _user_id: data.user.id });
        if (blocked === true) {
          // An account block still revokes all sessions, even on the local logout UI.
          applySession(null);
          try { await supabase.auth.signOut({ scope: 'global' }); }
          catch { /* A failed revocation must never turn a blocked login into success. */ }
          return { error: new Error('Учётная запись заблокирована. Обратитесь к администратору организации.') };
        }
      } catch (e) {
        console.warn('is_user_blocked check failed:', e);
      }

      clearAdminPreviewContexts();
      applySession(data.session);
      
      await fetchUserRole(data.user.id);
      
      // Fire-and-forget: log the login event
      supabase
        .from("profiles")
        .select("organization_id")
        .eq("user_id", data.user.id)
        .maybeSingle()
        .then(({ data: profile }) => {
          if (profile?.organization_id) {
            supabase.from("student_login_history").insert({
              user_id: data.user!.id,
              organization_id: profile.organization_id,
              user_agent: navigator.userAgent,
            }).then(() => {});
          }
        });
    }
    
    return { error };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const redirectUrl = `${getBaseUrl()}/`;
    
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          full_name: fullName,
        },
      },
    });
    return { error };
  };

  const signOut = async () => {
    // Hide private data before awaiting the network. Keep a per-tab retry
    // marker if the request fails or the browser reloads during logout.
    const actor = authUserId.current;
    if (actor) {
      pendingActor.current = actor;
      try { sessionStorage.setItem(LOCAL_LOGOUT_PENDING, actor); } catch { /* In-memory marker still applies. */ }
    }
    authRevision.current += 1;
    applySession(null);
    clearGuestChat();
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
      finishPendingLogout();
    } catch {
      if (pendingActor.current) setLogoutFailed(true);
    } finally {
      await clearPrivateRuntimeCaches();
    }
  };

  const retryLocalLogout = async () => {
    if (retryingLogout || !pendingActor.current) return;
    setRetryingLogout(true);
    try {
      // A different account may have signed in from another tab.
      const { data, error } = await supabase.auth.getSession();
      if (error || !pendingActor.current) return;
      if (data.session?.user.id !== pendingActor.current) {
        finishPendingLogout();
        await retryAuth();
        return;
      }
      await signOut();
    } catch {
      // Leave the account hidden and the retry action available.
    } finally {
      setRetryingLogout(false);
    }
  };

  const signOutEverywhere = async () => {
    // Only an explicit action for the currently displayed account can
    // terminate other devices and OAuth clients. Preserve the UI on failure.
    const actor = user?.id;
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !actor || actor !== authUserId.current || data.session?.user.id !== actor) {
      throw new Error('Не удалось подтвердить текущую учётную запись.');
    }
    const { error } = await supabase.auth.signOut({ scope: 'global' });
    if (error) throw error;
    if (authUserId.current && authUserId.current !== actor) return;
    authRevision.current += 1;
    applySession(null);
    clearGuestChat();
    await clearPrivateRuntimeCaches();
  };

  const refreshUserRole = async (userId?: string): Promise<AuthContextType['userRole']> => {
    const id = userId || user?.id;
    if (id) {
      return await fetchUserRole(id);
    }
    return null;
  };

  if (logoutFailed) return (
    <main className="mx-auto max-w-md space-y-4 px-5 py-12">
      <h1 className="text-xl font-semibold">Не удалось завершить выход</h1>
      <p role="alert">Кабинет скрыт. Проверьте соединение и повторите выход из этого браузера.</p>
      <button type="button" className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-60"
        disabled={retryingLogout || loading} onClick={retryLocalLogout}>
        {retryingLogout ? 'Выходим…' : 'Повторить выход'}
      </button>
    </main>
  );

  return (
    <AuthContext.Provider value={{ 
      user, 
      session, 
      userRole, 
      loading,
      authError,
      retryAuth,
      signIn, 
      signUp, 
      signOut,
      signOutEverywhere,
      refreshUserRole
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
