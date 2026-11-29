import { createClient } from 'npm:@supabase/supabase-js@2.90.1';
import { compiledPrivatePlan, readCompiledPrivateChunk } from './private-normalization-compiled.ts';
import { createSourceUploadPrivateFetch } from './source-upload-private-fetch.ts';
import type { PrivateNormalizationWork } from './private-normalization-handler.ts';

/** Current-original compiled extraction. The genuine SDK auth/private-original
 * transport is unchanged; heavy XLSX parsing runs only in the reviewed build. */
export function createRtnPrivateNormalizationRuntime() {
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !key) throw new Error('RTN_PRIVATE_NORMALIZATION_CONFIGURATION_REQUIRED');
  const auth = { persistSession: false, autoRefreshToken: false };
  return {
    createWork(deadlineAt: number, signal: AbortSignal): PrivateNormalizationWork {
      const privateFetch = createSourceUploadPrivateFetch(fetch, url, deadlineAt, signal);
      return {
        service: createClient(url, key, { auth, global: { fetch: privateFetch } }) as unknown as PrivateNormalizationWork['service'],
        user: (authorization: string) => createClient(url, anon, { auth,
          global: { fetch: privateFetch, headers: { Authorization: authorization } } }) as unknown as ReturnType<PrivateNormalizationWork['user']>,
        plan: compiledPrivatePlan,
        readChunk: chunk => readCompiledPrivateChunk(chunk, fetch, signal),
      };
    },
  };
}
