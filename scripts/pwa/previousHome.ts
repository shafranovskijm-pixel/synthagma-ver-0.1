import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import hashes from './previousHome.json';

// Public static entry points captured before the staged rollout. Do not copy
// HTML, any user data, arbitrary paths or newer code under a previous hash.
// These files remain on demand only, outside the new worker's install list.
const origin = 'https://xn--80aaiswd0ak.xn--p1ai';
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

export async function collectPreviousHome(
  names: string[], signal: AbortSignal, read = fetch,
): Promise<Map<string, Uint8Array>> {
  const permitted = new Map(Object.entries(hashes));
  const pending = [...names];
  const verified = new Map<string, Uint8Array>();
  async function next() {
    while (pending.length) {
      const file = pending.pop()!;
      if (!permitted.has(file) || !/^[\w-]+(?:\.[\w-]+)*-[\w-]{8}\.(?:js|css)$/.test(file)) throw Error('Unexpected legacy name');
      const response = await read(origin + '/assets/' + file, {
        credentials: 'omit', redirect: 'error', signal,
      });
      const expected = file.endsWith('.css') ? /^text\/css(?:;|$)/i : /^(?:text|application)\/javascript(?:;|$)/i;
      if (response.status !== 200 || !expected.test(response.headers.get('content-type') || '')) {
        throw Error('Previous asset missing or wrong MIME');
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (digest(bytes) !== permitted.get(file)) throw Error('Unexpected legacy contents');
      verified.set(file, bytes);
    }
  }
  await Promise.all(Array.from({ length: Math.min(names.length, 4) }, next));
  return verified;
}

export function preservePreviousHome(): Plugin {
  return {
    name: 'sintagma-previous-public-home',
    apply: 'build',
    async generateBundle(_, bundle) {
      const stop = new AbortController();
      // The pinned set now spans over 1,000 files. Keep concurrency and integrity checks unchanged.
      const timeout = setTimeout(() => stop.abort(), 180000);
      try {
        const missing = Object.keys(hashes).filter(name => !bundle['assets/' + name]);
        const verified = await collectPreviousHome(missing, stop.signal);
        for (const [file, source] of verified) {
          this.emitFile({ type: 'asset', fileName: 'assets/' + file, source });
        }
        this.info('Previous public home preserved: ' + verified.size + ' verified assets');
      } catch (error) {
        // A partial release would strand old tabs. Keep the last deployment live.
        this.error('Cannot verify previous public assets: ' + (error as Error).message);
      } finally {
        clearTimeout(timeout);
        stop.abort();
      }
    },
  };
}
