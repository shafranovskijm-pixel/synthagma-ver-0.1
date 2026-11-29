import { createClient } from 'npm:@supabase/supabase-js@2.90.1';
import * as XLSX from 'npm:xlsx@0.18.5';
import { validateInflatedXlsx } from './official-source.ts';
import { normalizeEnergy, type EnergyWorkbook } from './energy-bank.ts';
import { createSourceUploadPrivateFetch } from './source-upload-private-fetch.ts';
import type { PrivateNormalizationWork } from './private-normalization-handler.ts';

/** Energy-only parser; identical XLSX bounds/options and SDK transport to the
 * existing upload scope. No official-site client or URL-based parser selection. */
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
        async normalize(bytes, hash) {
          await validateInflatedXlsx(bytes);
          const workbook = XLSX.read(bytes, { type: 'array', cellNF: true, cellText: true, cellDates: false, bookVBA: false, WTF: true });
          return normalizeEnergy(workbook as unknown as EnergyWorkbook, hash);
        },
      };
    },
  };
}
