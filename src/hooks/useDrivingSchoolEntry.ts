import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { DRIVING_PREFERENCE_EVENT, readDrivingModulePreference } from '@/lib/driving-school/module-preference';
/** Menu visibility only. Each workspace RPC still checks current server permissions. */
export function useDrivingSchoolEntry(organizationId: string | null) {
  const { user } = useAuth();
  const userId = user?.id;
  const [result, setResult] = useState<{org: string; user: string; allowed: boolean} | null>(null);
  useEffect(() => {
    if (!organizationId || !userId) return;
    let cancelled = false;
    let request = 0;
    const check = async () => {
      const currentRequest = ++request;
      setResult({org: organizationId,user: userId,allowed: false});
      try {
        const status = await readDrivingModulePreference(organizationId);
        if (!cancelled && currentRequest === request) setResult({org: organizationId,user: userId,
          allowed: status.enabled === true && status.can_manage === true});
      } catch { /* Missing, unknown, denied and failed reads never open the menu. */ }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    const onPreference = (event: Event) => {
      if ((event as CustomEvent<{ organizationId: string }>).detail?.organizationId === organizationId) void check();
    };
    void check();
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(DRIVING_PREFERENCE_EVENT, onPreference);
    const timer = window.setInterval(onVisible, 60000);
    return () => {
      cancelled = true; request++;
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(DRIVING_PREFERENCE_EVENT, onPreference);
    };
  }, [organizationId,userId]);
  return !!userId && result?.org === organizationId && result?.user === userId && result?.allowed === true;
}
