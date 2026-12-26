import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useBackgroundUploads } from "@/contexts/BackgroundUploadsContext";

// Ordinary "/" navigation can be answered by an old service worker. This public
// URL always goes to the network. The HTML bootstrap removes the marker.
const freshHome = "/?__sintagma_home=1";
const guardKey = "sintagma_home_recovery_attempted";
const editable = "form, input, textarea, select, [contenteditable], [role=textbox], [role=dialog]";

// Start before React mounts chat or a popup. Even closing an edited form must
// not make the tab look untouched again. Capture no data from the interaction.
function watchFirstVisit() {
  const page = window as Window & { __sintagmaPrivateEntry?: boolean; __sintagmaLegacyLoginEntry?: boolean };
  const entry = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (Capacitor.isNativePlatform() || page.__sintagmaPrivateEntry || page.__sintagmaLegacyLoginEntry ||
      entry?.type !== "navigate" || entry.name !== location.origin + "/" || window.top !== window) return;

  const visit = new AbortController();
  const stop = () => visit.abort();
  for (const event of ["pointerdown", "keydown", "click", "input", "change", "submit", "drop", "pagehide", "popstate"]) {
    window.addEventListener(event, stop, { capture: true, signal: visit.signal });
  }
  window.setTimeout(stop, 15000);
  return visit.signal;
}

const firstVisit = watchFirstVisit();

function safeToReplace() {
  return firstVisit && !firstVisit.aborted && location.href === location.origin + "/" &&
    !document.hidden && navigator.onLine && !document.querySelector(editable) &&
    sessionStorage.getItem(guardKey) === null;
}

// A changed entry in a fresh Vite document is evidence of a different build.
// Never evaluate returned HTML, fetch an error URL or import across builds.
async function recoverHome(signal: AbortSignal) {
  try {
    if (!safeToReplace()) return;
    const current = document.querySelector('script[type="module"][src^="/assets/index-"]')?.getAttribute("src");
    if (!current) return;
    const response = await fetch(freshHome, {
      cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal,
    });
    if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get("content-type") ?? "")) return;
    const next = (await response.text()).match(/<script\s+type="module"[^>]*\ssrc="(\/assets\/index-[\w-]+\.js)"/)?.[1];
    if (!next || next === current || signal.aborted || !safeToReplace()) return;
    sessionStorage.setItem(guardKey, "1");
    if (sessionStorage.getItem(guardKey) === "1") location.replace(freshHome);
  } catch {
    // Offline, blocked storage or an uncertain response leaves manual recovery.
  }
}

export function HomeLoadRecovery() {
  const { user, session, loading, authError } = useAuth();
  const { hasActive } = useBackgroundUploads();
  const { key } = useLocation();

  useEffect(() => {
    if (loading || user || session || authError || hasActive || key !== "default") return;
    const check = new AbortController();
    const timeout = window.setTimeout(() => check.abort(), 4000);
    void recoverHome(check.signal).finally(() => window.clearTimeout(timeout));
    return () => check.abort();
  }, [loading, user, session, authError, hasActive, key]);

  return (
    <main className="grid min-h-screen place-items-center bg-background px-6 text-center">
      <section role="alert" className="max-w-md space-y-5">
        <h1 className="font-display text-3xl">Не удалось загрузить главную страницу</h1>
        <p className="text-muted-foreground">
          Возможно, сайт обновился или прервалось соединение. Проверьте интернет и откройте главную в новой вкладке.
          Эта вкладка останется открытой.
        </p>
        <a href={freshHome} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center rounded-xl bg-primary px-5 py-3 font-medium text-primary-foreground">
          Открыть главную в новой вкладке
        </a>
      </section>
    </main>
  );
}
