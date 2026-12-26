import { describe, expect, it } from 'vitest';
import { staticMimePlugin } from './staticMime';

describe('runtime static cache MIME guard', () => {
  it.each([
    ['js', 'text/html; charset=utf-8', false],
    ['css', 'text/html', false],
    ['js', 'text/css', false],
    ['css', 'application/javascript', false],
    ['js', 'text/javascript; charset=utf-8', true],
    ['js', 'application/javascript', true],
    ['css', 'TEXT/CSS; charset=UTF-8', true],
    ['woff2', 'font/woff2', true],
  ] as const)('checks .%s and %s on both read and write', async (ext, mime, allowed) => {
    const request = new Request('https://app.test/assets/entry-abcd.' + ext);
    const response = new Response('', { headers: { 'Content-Type': mime } });
    const expected = allowed ? response : null;
    expect(await staticMimePlugin.cacheWillUpdate({ request, response })).toBe(expected);
    expect(await staticMimePlugin.cachedResponseWillBeUsed({ request, cachedResponse: response })).toBe(expected);
  });
  it('does not turn a cache miss, missing MIME or failed script into a hit', async () => {
    const request = new Request('https://app.test/assets/entry-abcd.js');
    expect(await staticMimePlugin.cachedResponseWillBeUsed({ request })).toBeNull();
    expect(await staticMimePlugin.cacheWillUpdate({ request, response: new Response() })).toBeNull();
    const response = new Response('', { status: 404, headers: { 'Content-Type': 'text/javascript' } });
    expect(await staticMimePlugin.cacheWillUpdate({ request, response })).toBeNull();
  });
});
