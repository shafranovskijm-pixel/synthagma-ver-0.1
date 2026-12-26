import { describe, expect, it, vi } from 'vitest';
import { collectPreviousHome } from './previousHome';

const file = 'Index-I-dSP057.js';
const signal = new AbortController().signal;
describe('previous public home', () => {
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
