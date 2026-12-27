import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import type { OutputBundle } from 'rollup';
import { createShellPrecache, filterShellManifest, selectShellGraph } from './shellPrecache';

const chunk = (fileName: string, imports: string[] = [], dynamicImports: string[] = [], isEntry = false, css: string[] = [], assets: string[] = []) => ({
  type: 'chunk', fileName, imports, dynamicImports, isEntry, code: '// synthetic public code',
  viteMetadata: { importedCss: new Set(css), importedAssets: new Set(assets) },
});
const fixture = () => ({
  'assets/main.js': chunk('assets/main.js', ['assets/core.js'], ['assets/App.js', 'assets/client.js', 'assets/register.js', 'assets/cacheCheck.js'], true, ['assets/main.css']),
  'assets/App.js': chunk('assets/App.js', ['assets/core.js', 'assets/ui.js'], ['assets/Index-new.js', 'assets/Login-new.js', 'assets/RegisterOrganization-new.js', 'assets/CourseEditor.js', 'assets/StudentDashboard.js'], false, ['assets/app.css'], ['assets/logo.svg']),
  'assets/RegisterOrganization-new.js': { ...chunk('assets/RegisterOrganization-new.js', ['assets/signup-form.js'], ['assets/StudentDashboard.js']), facadeModuleId: 'C:\\repo\\src\\pages\\RegisterOrganization.tsx' },
  'assets/signup-form.js': chunk('assets/signup-form.js', ['assets/signup-validation.js'], [], false, ['assets/signup.css'], ['assets/signup.svg']),
  'assets/signup-validation.js': chunk('assets/signup-validation.js', ['assets/core.js']),
  'assets/signup.css': { type: 'asset', fileName: 'assets/signup.css', source: '.signup{}' },
  'assets/signup.svg': { type: 'asset', fileName: 'assets/signup.svg', source: '<svg/>' },
  'assets/Login-new.js': { ...chunk('assets/Login-new.js', ['assets/login-form.js'], ['assets/StudentDashboard.js'], false, ['assets/login.css']), facadeModuleId: '/repo/src/pages/Login.tsx' },
  'assets/login-form.js': chunk('assets/login-form.js', ['assets/core.js']),
  'assets/login.css': { type: 'asset', fileName: 'assets/login.css', source: '.login{}' },
  'assets/Index-new.js': { ...chunk('assets/Index-new.js', ['assets/plan.js'], ['assets/heavy-pdf.js'], false, ['assets/home.css']), facadeModuleId: 'C:\\repo\\src\\pages\\Index.tsx' },
  'assets/plan.js': chunk('assets/plan.js'),
  'assets/home.css': { type: 'asset', fileName: 'assets/home.css', source: '.home{}' },
  'assets/core.js': chunk('assets/core.js', ['assets/ui.js']),
  'assets/ui.js': chunk('assets/ui.js', ['assets/core.js']),
  'assets/client.js': chunk('assets/client.js', ['assets/core.js']),
  'assets/register.js': chunk('assets/register.js', ['assets/workbox-window.js']),
  'assets/workbox-window.js': chunk('assets/workbox-window.js'),
  'assets/cacheCheck.js': chunk('assets/cacheCheck.js'),
  'assets/CourseEditor.js': chunk('assets/CourseEditor.js', ['assets/heavy-pdf.js']),
  'assets/heavy-pdf.js': chunk('assets/heavy-pdf.js'),
  'assets/StudentDashboard.js': chunk('assets/StudentDashboard.js'),
  'assets/main.css': { type: 'asset', fileName: 'assets/main.css', source: 'body{}' },
  'assets/app.css': { type: 'asset', fileName: 'assets/app.css', source: '.app{}' },
  'assets/logo.svg': { type: 'asset', fileName: 'assets/logo.svg', source: '<svg/>' },
} as unknown as OutputBundle);

it('keeps the paid catalogue out of the actual Workbox NavigationRoute without bypassing sibling SPA routes', async () => {
  // Extract literal RegExps only, without executing the application Vite plugins.
  const config = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
  const source = ts.createSourceFile('vite.config.ts', config, ts.ScriptTarget.Latest, true);
  const denylist: RegExp[] = [];
  function collect(node: ts.Node) {
    if (ts.isPropertyAssignment(node) && node.name.getText() === 'navigateFallbackDenylist' && ts.isArrayLiteralExpression(node.initializer)) {
      for (const expression of node.initializer.elements) {
        expect(ts.isRegularExpressionLiteral(expression)).toBe(true);
        const literal = expression.getText(), end = literal.lastIndexOf('/');
        denylist.push(new RegExp(literal.slice(1, end), literal.slice(end + 1)));
      }
    }
    ts.forEachChild(node, collect);
  }
  collect(source);
  vi.stubGlobal('self', { __WB_DISABLE_DEV_LOGS: true });
  vi.stubGlobal('__WB_DISABLE_DEV_LOGS', true);
  try {
    const { NavigationRoute } = await import('workbox-routing/NavigationRoute.js');
    const route = new NavigationRoute(async () => new Response('shell'), { denylist });
    const matches = (path: string, mode = 'navigate') => route.match({
      url: new URL(path, 'https://example.test'), request: { mode },
    } as Parameters<typeof route.match>[0]);
    const base = '/paid-programs-20260922';
    const files = readdirSync(new URL('../../public' + base + '/programs/', import.meta.url)).filter(name => name.endsWith('.html'));
    expect(files).toEqual(expect.arrayContaining(['B01.html', 'B01-sample.html']));
    for (const path of [base, base + '/', base + '/index.html', ...files.map(name => base + '/programs/' + name),
      '/video-check.html', '/register?plan=free', '/sb-api/rest/v1/profiles', '/help?chat=support']) {
      expect(matches(path), path).toBe(false);
    }
    for (const path of ['/', '/login', '/register', '/register-organization', '/help', '/programs/B01.html', base + '-other/']) {
      expect(matches(path), path).toBe(true);
    }
    expect(matches('/login', 'cors')).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('PWA shell precache selection', () => {
  it('retains home, login and registration with static dependencies but excludes other routes and nested dynamic imports', () => {
    const graph = selectShellGraph(fixture());
    expect(graph.bootstrapRootFiles).toEqual(['assets/App.js', 'assets/Index-new.js', 'assets/Login-new.js', 'assets/RegisterOrganization-new.js', 'assets/cacheCheck.js', 'assets/client.js', 'assets/main.js', 'assets/register.js']);
    expect(graph.requiredFiles).toEqual([
      'assets/App.js', 'assets/Index-new.js', 'assets/Login-new.js', 'assets/app.css', 'assets/cacheCheck.js', 'assets/client.js', 'assets/core.js',
      'assets/home.css', 'assets/login-form.js', 'assets/login.css', 'assets/logo.svg', 'assets/main.css', 'assets/main.js', 'assets/plan.js', 'assets/register.js', 'assets/ui.js', 'assets/workbox-window.js',
      'assets/RegisterOrganization-new.js', 'assets/signup-form.js', 'assets/signup-validation.js', 'assets/signup.css', 'assets/signup.svg',
      'favicon.ico', 'index.html', 'pwa-192x192.png', 'pwa-512x512.png', 'sw-private-cache-cleanup.js',
    ].sort());
    expect(graph.excludedChunkFiles).toEqual(['assets/CourseEditor.js', 'assets/StudentDashboard.js', 'assets/heavy-pdf.js']);
  });
  it('requires an unambiguous registration module and its entire static closure', () => {
    const bundle = fixture();
    const other = { ...chunk('assets/RegisterOrganization-other.js'), facadeModuleId: '/repo/src/pages/admin/RegisterOrganization.tsx' };
    Object.assign(bundle, { [other.fileName]: other });
    const graph = selectShellGraph(bundle);
    expect(graph.excludedChunkFiles).toContain(other.fileName);
    other.facadeModuleId = '/repo/src/pages/RegisterOrganization.tsx';
    expect(() => selectShellGraph(bundle)).toThrow('exactly one organization registration page');
    for (const file of ['RegisterOrganization-new.js', 'signup-form.js', 'signup-validation.js', 'signup.css', 'signup.svg']) {
      const missing = fixture();
      delete missing['assets/' + file];
      expect(() => selectShellGraph(missing)).toThrow(/PWA shell/);
      const partial = graph.requiredFiles.filter(name => name !== 'assets/' + file).map(url => ({ url, revision: null }));
      expect(() => filterShellManifest(partial, graph)).toThrow(file);
    }
  });
  it('ignores a similarly named login and rejects ambiguous login roots', () => {
    const bundle = fixture();
    const other = { ...chunk('assets/Login-other.js'), facadeModuleId: 'C:\\repo\\src\\pages\\admin\\Login.tsx' };
    Object.assign(bundle, { 'assets/Login-other.js': other });
    expect(selectShellGraph(bundle).excludedChunkFiles).toContain(other.fileName);
    other.facadeModuleId = 'C:\\repo\\src\\pages\\Login.tsx';
    expect(() => selectShellGraph(bundle)).toThrow('exactly one login page');
  });
  it('selects only the actual home route and never the video or a similarly named module', () => {
    const bundle = fixture();
    Object.assign(bundle, {
      'assets/Index-other.js': { ...chunk('assets/Index-other.js'), facadeModuleId: '/repo/src/pages/admin/Index.tsx' },
      'assets/film-public.mp4': { type: 'asset', fileName: 'assets/film-public.mp4', source: '' },
    });
    const graph = selectShellGraph(bundle);
    expect(graph.excludedChunkFiles).toContain('assets/Index-other.js');
    expect(graph.requiredFiles).not.toContain('assets/film-public.mp4');
    Object.assign(bundle['assets/Index-other.js'], { facadeModuleId: '/repo/src/pages/Index.tsx' });
    expect(() => selectShellGraph(bundle)).toThrow('exactly one home page');
  });
  it('does not omit a shared dependency simply because a lazy page also imports it', () => {
    const bundle = fixture(); (bundle['assets/CourseEditor.js'] as any).imports.push('assets/ui.js');
    expect(selectShellGraph(bundle).requiredFiles).toContain('assets/ui.js');
  });
  it('fails closed on absent entry, bootstrap dependency, static dependency or imported asset', () => {
    for (const name of ['assets/main.js', 'assets/App.js', 'assets/Index-new.js', 'assets/Login-new.js', 'assets/login-form.js', 'assets/login.css', 'assets/plan.js', 'assets/home.css', 'assets/ui.js', 'assets/main.css', 'assets/logo.svg']) {
      const bundle = fixture(); delete bundle[name];
      expect(() => selectShellGraph(bundle)).toThrow(/PWA shell/);
    }
  });
  it('filters actual manifest objects without changing revision or integrity and rejects an incomplete shell', () => {
    const graph = selectShellGraph(fixture());
    const entries = [...graph.requiredFiles, ...graph.excludedChunkFiles].map(url => ({ url, revision: 'synthetic-revision', integrity: 'synthetic-integrity', size: 123 }));
    const selected = filterShellManifest(entries, graph);
    expect(selected.map(entry => entry.url)).toEqual(graph.requiredFiles);
    expect(selected.every(entry => entries.includes(entry))).toBe(true);
    expect(entries).toHaveLength(graph.requiredFiles.length + graph.excludedChunkFiles.length);
    expect(() => filterShellManifest(entries.filter(entry => entry.url !== 'assets/client.js'), graph)).toThrow('assets/client.js');
  });
  it('requires graph capture before the Workbox transform and never emits a public receipt', async () => {
    const selector = createShellPrecache();
    await expect(selector.manifestTransform([])).rejects.toThrow('not captured');
    const hook = selector.plugin.generateBundle as Function;
    hook.call({}, {}, fixture());
    const graph = selectShellGraph(fixture());
    const result = await selector.manifestTransform(graph.requiredFiles.map(url => ({ url, revision: null })));
    expect(result.manifest).toHaveLength(graph.requiredFiles.length);
    expect(result.warnings).toEqual([]);
    expect(() => createShellPrecache({ receiptPath: 'relative/receipt.json' })).toThrow('absolute');
  });
});
