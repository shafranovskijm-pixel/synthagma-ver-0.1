import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import type { Plugin } from 'vite';
import hashes from './previousHome.json';

// Public static entry points captured before the staged rollout. Do not copy
// HTML, any user data, arbitrary paths or newer code under a previous hash.
// These files remain on demand only, outside the new worker's install list.
const origin = 'https://xn--80aaiswd0ak.xn--p1ai';
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const publicName = /^[\w-]+(?:\.[\w-]+)*-[\w-]{8}\.(?:js|css)$/;

// Immutable public assets from the 27–28 Dec releases, outside public/ and the
// worker install list. Each record is [name length u8][size u32 BE][name][bytes].
// The reviewed hash list remains authoritative. Never extract paths to disk.
export function retainedAssets(
  packed = readFileSync(new URL('./retained-20261227.br', import.meta.url)),
  publicSite = readFileSync(new URL('./retained-20261228.br', import.meta.url)),
  timeweb = readFileSync(new URL('./retained-timeweb-20261228.br', import.meta.url)),
  release413 = readFileSync(new URL('./retained-stage-413.br', import.meta.url)),
  release414 = readFileSync(new URL('./retained-stage-414.br', import.meta.url)),
  release415 = readFileSync(new URL('./retained-stage-415.br', import.meta.url)),
) {
  const permitted = new Map(Object.entries(hashes));
  const assets = new Map<string, Uint8Array>();
  // Keep the original archive intact. Each additional archive has its own cap.
  add(packed, 112, 1328, '27 Dec');
  add(publicSite, 16, 220, 'website');
  add(timeweb, 32, 246, 'Timeweb');
  add(release413, 16, 220, '#413');
  add(release414, 16, 225, '#414');
  add(release415, 16, 225, '#415');
  if (assets.size !== permitted.size) throw Error('Incomplete public asset coverage');
  return assets;

  function add(data: Buffer, limitMiB: number, expected: number, label: string) {
    const bytes = brotliDecompressSync(data, { maxOutputLength: limitMiB * 1024 * 1024 });
    const before = assets.size;
    for (let cursor = 0; cursor < bytes.length;) {
      const length = bytes.readUInt8(cursor);
      const size = bytes.readUInt32BE(cursor + 1);
      cursor += 5;
      if (!size || !length || cursor + length + size > bytes.length) throw Error('Invalid public archive record');
      const name = bytes.toString('utf8', cursor, cursor + length);
      cursor += length;
      const data = bytes.subarray(cursor, cursor + size);
      cursor += size;
      if (!publicName.test(name) || assets.has(name) || !permitted.has(name) || digest(data) !== permitted.get(name)) {
        throw Error('Unverified public archive record');
      }
      assets.set(name, data);
    }
    if (assets.size - before !== expected) throw Error('Incomplete ' + label + ' archive');
  }
}

export async function collectPreviousHome(
  names: string[], signal: AbortSignal, read = fetch,
): Promise<Map<string, Uint8Array>> {
  const permitted = new Map(Object.entries(hashes));
  const pending = [...names];
  const verified = new Map<string, Uint8Array>();
  async function next() {
    while (pending.length) {
      const file = pending.pop()!;
      if (!permitted.has(file) || !publicName.test(file)) throw Error('Unexpected legacy name');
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
        const archived = retainedAssets();
        const missing = Object.keys(hashes).filter(name => !bundle['assets/' + name]);
        const verified = await collectPreviousHome(missing.filter(name => !archived.has(name)), stop.signal);
        for (const name of missing) {
          const bytes = archived.get(name);
          if (bytes) verified.set(name, bytes);
        }
        for (const [file, source] of verified) {
          this.emitFile({ type: 'asset', fileName: 'assets/' + file, source });
        }
        this.info('Previous public home preserved: ' + verified.size + ' verified assets');
      } catch (error) {
        // A partial release would strand old tabs. Keep the last deployment live.
        const message = 'Cannot verify previous public assets: ' + (error as Error).message;
        this.warn(message);
        this.error(message);
      } finally {
        clearTimeout(timeout);
        stop.abort();
      }
    },
  };
}
