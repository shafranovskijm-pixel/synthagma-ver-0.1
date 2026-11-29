import { createClient } from 'npm:@supabase/supabase-js@2.90.1';
import * as XLSX from 'npm:xlsx@0.18.5';
import { validateInflatedXlsx } from './official-source.ts';
import { normalizeEnergy, type EnergyWorkbook } from './energy-bank.ts';
import { type Normalizer, type WorkerClient } from './check-worker.ts';
import { pinnedIndustrialPdfBanks } from './pinned-industrial-pdf-bank.ts';
import { createWithOfficialFetch } from './official-http-client.ts';

const normalize: Normalizer = async (bytes, hash, source) => {
  if (source.parser === 'industrial-pdf') {
    return pinnedIndustrialPdfBanks(hash, source);
  }
  await validateInflatedXlsx(bytes);
  const workbook = XLSX.read(bytes, { type: 'array', cellNF: true, cellText: true, cellDates: false, bookVBA: false, WTF: true });
  return await normalizeEnergy(workbook as unknown as EnergyWorkbook, hash);
};

export function createRtnRuntime() {
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !key) throw new Error('RTN_SERVICE_CONFIGURATION_REQUIRED');
  const auth = { persistSession: false, autoRefreshToken: false };
  return {
    service: createClient(url, key, { auth }) as unknown as WorkerClient,
    user: (authorization: string) => createClient(url, anon, { auth, global: { headers: { Authorization: authorization } } }) as never,
    normalize,
    withOfficialFetch: createWithOfficialFetch({
      fetcher: (input, init) => fetch(input, init as RequestInit & { client: Deno.HttpClient }),
      createHttpClient: typeof Deno.createHttpClient === 'function' ? options => Deno.createHttpClient(options) : undefined,
    }),
  };
}
