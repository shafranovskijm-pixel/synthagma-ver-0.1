import { describe, expect, it, vi } from 'vitest';
import { brotliCompressSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { collectPreviousHome, retainedAssets } from './previousHome';

const file = 'Index-I-dSP057.js';
const signal = new AbortController().signal;
describe('previous public home', () => {
  it('restores #408 and both deployed websites from the pinned files without HTTP', () => {
    const files = retainedAssets();
    expect(files.size).toBe(2464);
    expect(files.has('index-B03EmoGt.js')).toBe(true);
    expect(files.has('RegisterOrganization-Cx4pjyPM.js')).toBe(true);
    expect(files.has('index-BSSqDGBn.js')).toBe(true);
    expect(files.has('index-Z8ZQ7aGy.js')).toBe(true);
    expect(files.has('RegisterOrganization-DGLkfHF3.js')).toBe(true);
    expect(files.has('index-CsZwAlN7.js')).toBe(true);
    expect(files.has('RegisterOrganization-V9w2ax0H.js')).toBe(true);
    expect(files.has('index-BBr3avxF.js')).toBe(true);
    expect(files.has('RegisterOrganization-UnGkXj38.js')).toBe(true);
    expect(createHash('sha256').update(files.get('RegisterOrganization-CYBDPLn5.js')!).digest('hex'))
      .toBe('8eb82b59c96ab38001ee5dc9e5f558ad2c7868ff68c02dfef17bdbd8540f5faa');
  });
  it('rejects incomplete archives, arbitrary names and unverified contents', () => {
    expect(() => retainedAssets(brotliCompressSync(Buffer.alloc(0)))).toThrow('Incomplete');
    for (const file of ['../other.js', 'RegisterOrganization-CYBDPLn5.js']) {
      const record = Buffer.concat([Buffer.from([file.length, 0, 0, 0, 1]), Buffer.from(file), Buffer.from('x')]);
      expect(() => retainedAssets(brotliCompressSync(record))).toThrow('Unverified');
      expect(() => retainedAssets(brotliCompressSync(record.subarray(0, -1)))).toThrow('Invalid');
    }
  });
  it('rejects incomplete archives for either deployed version before any remote reads', () => {
    expect(() => retainedAssets(undefined, brotliCompressSync(Buffer.alloc(0)))).toThrow('Incomplete website');
    expect(() => retainedAssets(undefined, undefined, brotliCompressSync(Buffer.alloc(0)))).toThrow('Incomplete Timeweb');
    expect(() => retainedAssets(undefined, undefined, undefined, undefined, brotliCompressSync(Buffer.alloc(0)))).toThrow('Incomplete #414');
    expect(() => retainedAssets(undefined, undefined, undefined, undefined, undefined, brotliCompressSync(Buffer.alloc(0)))).toThrow('Incomplete #415');
    expect(() => retainedAssets(undefined, undefined, undefined, brotliCompressSync(Buffer.alloc(0)))).toThrow('Incomplete #413');
  });
  it('only reads the explicitly pinned static release', async () => {
    const read = vi.fn();
    await expect(collectPreviousHome(['../account'], signal, read)).rejects.toThrow('name');
    expect(read).not.toHaveBeenCalled();
  });
  it('rejects a 200 fallback document and never follows a redirect', async () => {
    const read = vi.fn(async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } }));
    await expect(collectPreviousHome([file], signal, read)).rejects.toThrow('MIME');
    expect(read).toHaveBeenCalledWith('https://xn--80aaiswd0ak.xn--p1ai/assets/' + file,
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }));
  });
  it('rejects different JavaScript with a valid MIME type', async () => {
    const read = async () => new Response('export default 0;', { headers: { 'Content-Type': 'application/javascript' } });
    await expect(collectPreviousHome([file], signal, read)).rejects.toThrow('contents');
  });
  it('does not trust an HTML fallback or JavaScript for a pinned stylesheet', async () => {
    for (const type of ['text/html','text/javascript']) {
      const read = async () => new Response('body {}', {headers:{'Content-Type':type}});
      await expect(collectPreviousHome(['Index-C1WgMctc.css'], signal, read)).rejects.toThrow('MIME');
    }
  });
});
