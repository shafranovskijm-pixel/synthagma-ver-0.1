// Retry only idempotent reads, using the normal authenticated client.
// Denials, rate limits, aborts and empty successful lists are terminal.
type ResponseLike = {error: unknown; status?: number};
export function transientMaterialFailure(error: unknown, status?: number) {
  const cause = error as {code?: string; name?: string; message?: string; status?: number; originalError?: {status?: number; name?: string}} | null;
  if (!cause || cause.code === '42501' || cause.code === 'PGRST116' || String(cause.code).startsWith('PGRST30') ||
      cause.name === 'AbortError' || /abort/i.test(cause.message || '')) return false;
  const http = status || cause.status || cause.originalError?.status;
  if (http) return [408, 500, 502, 503, 504, 520, 522, 524].includes(http);
  return status === 0 || cause.originalError?.name === "TypeError" ||
    /failed to fetch|networkerror|load failed|network request failed/i.test(cause.message || '');
}

export async function readCourseMaterial<T extends ResponseLike>(
  query: () => PromiseLike<T>, current: () => boolean,
  delays: readonly number[] = [550, 1350],
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await query();
      if (!result.error || attempt >= delays.length || !current() ||
          !transientMaterialFailure(result.error, result.status)) return result;
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
      if (!current()) return result;
    } catch (err) {
      if (attempt >= delays.length || !current() || !transientMaterialFailure(err)) throw err;
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
      if (!current()) throw err;
    }
  }
}
