import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import hashes from './previousHome.json';

// A one-release bridge for open b801106 tabs. That worker retained its entry
// and App, but not the lazy Index chunk. Only the exact public static import
// closure outside that shell is allowed. No application HTML, auth or API.
// Remove this bridge when the previous shell itself precaches the home route.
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
      if (!permitted.has(file) || !/^[\w-]+-[\w-]{8}\.js$/.test(file)) throw Error('Unexpected legacy name');
      const response = await read(origin + '/assets/' + file, {
        credentials: 'omit', redirect: 'error', signal,
      });
      if (response.status !== 200 || !/^(?:text|application)\/javascript(?:;|$)/i.test(response.headers.get('content-type') || '')) {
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
      const timeout = setTimeout(() => stop.abort(), 15000);
      try {
        const missing = Object.keys(hashes).filter(name => !bundle['assets/' + name]);
        const verified = await collectPreviousHome(missing, stop.signal);
        for (const [file, source] of verified) {
          this.emitFile({ type: 'asset', fileName: 'assets/' + file, source });
        }
        this.info('Previous public home preserved: ' + verified.size + ' verified assets');
      } catch {
        // Never block a fresh install when the prior host is down. No partial
        // downloads, aliases or replacement code under an existing hash.
        this.warn('Previous home unavailable. Check deployed legacy URLs separately.');
      } finally {
        clearTimeout(timeout);
        stop.abort();
      }
    },
  };
}
