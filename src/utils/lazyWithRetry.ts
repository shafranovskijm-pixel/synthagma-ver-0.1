import { lazy, ComponentType } from "react";
import { applicationUpdates } from './applicationUpdatePrompt';

// React.lazy retains a rejected module. Resetting this boundary alone would
// immediately render the same failure. Keep ordinary request errors separate.
export function isModuleLoadFailure(value: unknown) {
  const error = value as Error | null;
  return error?.name === "ChunkLoadError" ||
    /^(?:Failed to fetch dynamically imported module:|error loading dynamically imported module:|Unable to preload CSS for |Importing a module script failed\.?$|Loading chunk [\w-]+ failed\b)/i.test(error?.message ?? "");
}

/**
 * Retry one transient chunk failure. A release notice is advisory until the
 * user saves their open work and explicitly chooses to update this tab.
 *
 * Hardening notes:
 * - Never returns a never-resolving promise (would freeze Suspense forever).
 * - Failed imports reach ErrorBoundary unless the route has its own recovery UI.
 * - No cache purge, automatic reload or never-resolving Suspense is scheduled.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importFn: () => Promise<{ default: T }>,
  missingModuleFallback?: T,
) {
  return lazy(async () => {
    try {
      return await importFn();
    } catch {
      // Wait briefly and try once more (handles transient network/CDN blips)
      try {
        await new Promise((r) => setTimeout(r, 1500));
        return await importFn();
      } catch (retryError) {
        if (missingModuleFallback && isModuleLoadFailure(retryError)) {
          // Keep the rest of the app mounted, including chat and background uploads.
          return { default: missingModuleFallback };
        }
        applicationUpdates.available();
        throw retryError;
      }
    }
  });
}
