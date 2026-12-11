import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { createGameServer } from '../server.mjs';
import { buildStatic } from './build-static.mjs';

const source = await readFile(new URL('../sw.js', import.meta.url), 'utf8');

test('static server restricts files and versions the complete offline bundle', async (t) => {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), 'tianbao-pwa-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ['assets/audio/candidates', 'assets/audio/voice', 'css', 'js', 'vendor', '.local']) await mkdir(resolve(root, dir), { recursive: true });
  const files = { 'index.html': '<h1>Game</h1>', 'manifest.webmanifest': '{}', 'sw.js': source, 'css/style.css': 'body{}', 'js/main.js': 'export{}', 'vendor/three.js': 'export{}', 'assets/audio/voice/start.wav': 'voice', 'assets/audio/bgm.mp3': 'music', 'assets/audio/candidates/draft.mp3': 'unused', '.local/server.key': 'PRIVATE', '.local/ca.cer': 'PUBLIC CA' };
  for (const [name, content] of Object.entries(files)) await writeFile(resolve(root, name), content);
  await symlink(resolve(root, '.local/server.key'), resolve(root, 'assets/leak.txt'));
  const server = createGameServer({ root, lan: { host: '192.168.1.2', origin: 'https://192.168.1.2:4176', fingerprint: 'test' } });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path, options) => fetch(base + path, options);
  await t.test('home, manifest MIME, HEAD, and methods', async () => {
    assert.equal(await (await get('/')).text(), '<h1>Game</h1>');
    assert.equal((await get('/manifest.webmanifest')).headers.get('content-type'), 'application/manifest+json');
    assert.equal(await (await get('/', { method: 'HEAD' })).text(), '');
    assert.equal((await get('/', { method: 'POST' })).status, 405);
  });
  await t.test('private keys, symlink aliases, candidates and source tooling are not served', async () => {
    for (const path of ['/.local/server.key', '/assets/leak.txt', '/assets/audio/candidates/draft.mp3', '/server.mjs', '/package.json', '/assets/%2e%2e/.local/server.key']) assert.equal((await get(path)).status, 403, path);
    assert.equal((await get('/%ZZ')).status, 400);
    assert.equal((await get('/assets/missing.png')).status, 404);
  });
  await t.test('only public certificate is exposed for setup', async () => {
    assert.equal(await (await get('/local-ca.cer')).text(), 'PUBLIC CA');
    assert.match((await get('/local-ca.cer')).headers.get('content-disposition'), /attachment/);
    assert.equal((await (await get('/lan-setup.json')).json()).fingerprint, 'test');
  });
  await t.test('lazy audio is precached; edits change version without restart', async () => {
    const metadata = async () => JSON.parse((await (await get('/sw.js')).text()).split('\n')[0].slice(16, -1));
    const first = await metadata();
    assert(first.assets.some((asset) => asset.url === 'assets/audio/voice/start.wav'));
    assert(first.assets.some((asset) => asset.url === 'assets/audio/bgm.mp3'));
    assert(first.assets.every((asset) => !/candidates|\.local|leak|server\.mjs/.test(asset.url)));
    assert(first.assets.every((asset) => asset.integrity.startsWith('sha256-')));
    await writeFile(resolve(root, 'css/style.css'), 'body{color:red}');
    assert.notEqual((await metadata()).version, first.version);
  });
});

function integrityOf(content) {
  return `sha256-${createHash('sha256').update(content).digest('base64')}`;
}

function worker({ fail = false, href = 'https://game.local/sw.js', files } = {}) {
  const entries = files ?? [
    { url: 'index.html', body: 'home', type: 'text/html' },
    { url: 'assets/audio/bgm.mp3', body: '0123456789', type: 'audio/mpeg' },
  ];
  const stores = new Map([['tianbao-offline-old', new Map()], ['unrelated-cache', new Map()]]);
  const handlers = new Map();
  const messages = [];
  const state = { fail };
  let claims = 0;
  let fetches = 0;
  const resources = entries.map((entry) => ({ url: entry.url, bytes: entry.body.length, integrity: entry.integrity ?? integrityOf(entry.body) }));
  const client = { postMessage: (message) => messages.push(message) };
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const data = stores.get(name);
      return {
        match: async (key) => data.get(key)?.clone(),
        put: async (key, value) => { data.set(key, value.clone()); },
        keys: async () => [...data.keys()].map((key) => new Request(`https://game.local${key}`)),
      };
    },
  };
  vm.runInNewContext(`const OFFLINE=${JSON.stringify({ version: 'new', assets: resources })};\n${source}`, {
    URL, Response, Request, Headers, Set, caches, crypto, btoa,
    fetch: async (url, options) => {
      fetches++;
      const pathname = new URL(String(url)).pathname;
      assert.equal(options.cache, 'no-store');
      if (state.fail && pathname.endsWith('mp3')) return new Response('', { status: 500 });
      const entry = entries.find((item) => pathname.endsWith(item.url));
      return new Response(entry.stream ? entry.stream() : entry.body, { headers: { 'Content-Type': entry.type } });
    },
    self: { location: { origin: 'https://game.local', href }, addEventListener: (name, fn) => handlers.set(name, fn), clients: { matchAll: async () => [client], claim: async () => { claims++; } } },
  });
  return {
    stores, messages, get claims() { return claims; }, get fetches() { return fetches; },
    set fail(value) { state.fail = value; },
    dispatch(name, properties = {}) {
      let work;
      handlers.get(name)({ source: client, ...properties, waitUntil: (promise) => { work = promise; }, respondWith: (promise) => { work = promise; } });
      return work;
    },
    request(path, range) {
      return this.dispatch('fetch', { request: new Request(`https://game.local${path}`, range ? { headers: { Range: range } } : {}) });
    },
  };
}

test('failed install keeps verified partial assets and leaves the active version intact', async () => {
  const sw = worker({ fail: true });
  await assert.rejects(sw.dispatch('install'));
  assert(sw.stores.has('tianbao-offline-old'));
  assert.equal(sw.stores.get('tianbao-offline-new').size, 1, 'index.html was verified before the failure and is kept for resume');
  assert(!sw.messages.some((message) => message.type === 'CACHE_READY'));
  assert(sw.messages.some((message) => message.type === 'CACHE_ERROR'));
});

test('unchanged assets are copied from the previous version instead of re-downloaded', async () => {
  const sw = worker();
  const previous = sw.stores.get('tianbao-offline-old');
  previous.set('/index.html', new Response('home', { headers: { 'Content-Type': 'text/html' } }));
  previous.set('/assets/audio/bgm.mp3', new Response('0123456789', { headers: { 'Content-Type': 'audio/mpeg' } }));
  await sw.dispatch('install');
  assert.equal(sw.fetches, 0, 'verified previous assets need no network');
  assert.equal(sw.stores.get('tianbao-offline-new').size, 2);
  assert.equal(await (await sw.request('/assets/audio/bgm.mp3')).text(), '0123456789');
});

test('a previous cache entry that no longer matches the digest is re-downloaded', async () => {
  const sw = worker();
  const previous = sw.stores.get('tianbao-offline-old');
  previous.set('/index.html', new Response('home'));
  previous.set('/assets/audio/bgm.mp3', new Response('stale'));
  await sw.dispatch('install');
  assert.equal(sw.fetches, 1);
  assert.equal(await (await sw.request('/assets/audio/bgm.mp3')).text(), '0123456789');
});

test('large assets stream byte progress instead of jumping once per file', async () => {
  const big = 'x'.repeat(700000);
  const sw = worker({
    files: [
      { url: 'index.html', body: 'home', type: 'text/html' },
      {
        url: 'assets/island-backdrop.glb', body: big, type: 'model/gltf-binary',
        stream: () => new ReadableStream({
          start(controller) {
            for (let offset = 0; offset < big.length; offset += 65536) controller.enqueue(new TextEncoder().encode(big.slice(offset, offset + 65536)));
            controller.close();
          },
        }),
      },
    ],
  });
  await sw.dispatch('install');
  const progress = sw.messages.filter((message) => message.type === 'CACHE_PROGRESS').map((message) => message.bytes);
  assert.equal(progress.at(-1), 700004);
  assert(progress.length > 3, `expected byte-level ticks, saw ${progress.length} updates`);
  assert(progress.every((bytes, index) => index === 0 || bytes > progress[index - 1]), 'progress only moves forward');
  assert(progress.some((bytes) => bytes > 4 && bytes < 700004), 'the large file reports before it completes');
});

test('an integrity mismatch aborts the install without caching the file', async () => {
  const sw = worker({ files: [{ url: 'index.html', body: 'tampered', type: 'text/html', integrity: integrityOf('home') }] });
  await assert.rejects(sw.dispatch('install'), /interrupted/);
  assert.equal(sw.stores.get('tianbao-offline-new')?.size ?? 0, 0);
  assert(sw.messages.some((message) => message.type === 'CACHE_ERROR'));
  assert(!sw.messages.some((message) => message.type === 'CACHE_READY'));
});

test('complete bundle activates atomically without forcing a running game to update', async () => {
  const sw = worker();
  await sw.dispatch('install');
  assert(sw.stores.has('tianbao-offline-old'));
  assert.equal(sw.claims, 0);
  await sw.dispatch('activate');
  assert(!sw.stores.has('tianbao-offline-old'));
  assert(sw.stores.has('unrelated-cache'));
  assert.equal(sw.claims, 1);
  assert.equal(sw.messages.at(-1).type, 'CACHE_READY');
});

test('offline navigation, query strings and lazy audio never require network', async () => {
  const sw = worker();
  await sw.dispatch('install');
  const count = sw.fetches;
  assert.equal(await (await sw.request('/?from=homescreen')).text(), 'home');
  assert.equal(await (await sw.request('/assets/audio/bgm.mp3')).text(), '0123456789');
  assert.equal(sw.fetches, count);
  assert.equal(sw.request('/local-ca.cer'), undefined);
  assert.equal(sw.request('/lan-setup.json'), undefined);
});

test('audio range, open-ended range, suffix and unsatisfiable requests', async () => {
  const sw = worker();
  await sw.dispatch('install');
  for (const [range, expected] of [['bytes=2-4', '234'], ['bytes=7-', '789'], ['bytes=-3', '789']]) {
    const response = await sw.request('/assets/audio/bgm.mp3', range);
    assert.equal(response.status, 206);
    assert.equal(await response.text(), expected);
  }
  for (const range of ['bytes=20-', 'bytes=5-2', 'bytes=-', 'bytes=1-2,4-5', 'bytes=-0']) assert.equal((await sw.request('/assets/audio/bgm.mp3', range)).status, 416);
});

test('partial storage loss is detected and repair restores missing resources', async () => {
  const sw = worker();
  await sw.dispatch('install');
  sw.stores.get('tianbao-offline-new').delete('/assets/audio/bgm.mp3');
  await sw.dispatch('message', { data: { type: 'CACHE_STATUS' } });
  assert.equal(sw.messages.at(-1).type, 'CACHE_MISSING');
  assert.deepEqual([...sw.messages.at(-1).missing], ['assets/audio/bgm.mp3']);
  assert.equal(sw.messages.at(-1).origin, 'https://game.local');
  assert.equal((await sw.request('/assets/audio/bgm.mp3')).status, 503);
  await sw.dispatch('message', { data: { type: 'CACHE_REPAIR' } });
  assert.equal(sw.messages.at(-1).type, 'CACHE_READY');
  assert.equal(await (await sw.request('/assets/audio/bgm.mp3')).text(), '0123456789');
});

test('interrupted repair keeps the cached bundle and reports what is still missing', async () => {
  const sw = worker();
  await sw.dispatch('install');
  sw.stores.get('tianbao-offline-new').delete('/assets/audio/bgm.mp3');
  sw.fail = true;
  await sw.dispatch('message', { data: { type: 'CACHE_REPAIR' } });
  assert.equal(sw.messages.at(-1).type, 'CACHE_ERROR');
  assert.deepEqual([...sw.messages.at(-1).missing], ['assets/audio/bgm.mp3']);
  assert(sw.stores.get('tianbao-offline-new').has('/index.html'), 'verified assets survive a failed repair');
});

test('lost app shell still exposes recovery without any external assets', async () => {
  const sw = worker();
  await sw.dispatch('install');
  sw.stores.get('tianbao-offline-new').clear();
  const request = { url: 'https://game.local/', method: 'GET', mode: 'navigate', headers: new Headers() };
  const response = await sw.dispatch('fetch', { request });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  const html = await response.text();
  assert.match(html, /离线包需要修复/);
  assert.match(html, /CACHE_REPAIR/);
  assert.match(html, /入口 https:\/\/game\.local\/ · 版本 new · 缺失 2 \/ 2 个文件/);
  assert.match(html, /index\.html/);
  assert.match(html, /assets\/audio\/bgm\.mp3/);
  assert(!/<script[^>]*src=|<link|<img/.test(html));
  new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  await sw.dispatch('message', { data: { type: 'CACHE_REPAIR' } });
  assert.equal(await (await sw.dispatch('fetch', { request })).text(), 'home');
});

test('Retry registers again after an initial worker installation is discarded', async () => {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { classList: { toggle() {} }, handlers: new Map(), addEventListener(type, handler) { this.handlers.set(type, handler); } });
    return elements.get(id);
  };
  let registrations = 0;
  let staleUpdates = 0;
  const staleRegistration = { active: null, waiting: null, installing: null, addEventListener() {}, update() { staleUpdates++; return Promise.reject(new Error('InvalidStateError')); } };
  const pwaSource = await readFile(new URL('../js/pwa.js', import.meta.url), 'utf8');
  vm.runInNewContext(pwaSource, {
    document: { getElementById: element },
    location: { protocol: 'http:', hash: '' },
    window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
    navigator: { serviceWorker: { getRegistration: async () => undefined, register: async () => { registrations++; return staleRegistration; }, addEventListener() {} } },
    console,
  });
  await new Promise((done) => setImmediate(done));
  assert.equal(registrations, 1);
  await element('offlineRetryButton').handlers.get('click')();
  assert.equal(registrations, 2);
  assert.equal(staleUpdates, 0);
});

test('incomplete bundle auto-repairs once while online', async () => {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { classList: { toggle() {} }, addEventListener() {} });
    return elements.get(id);
  };
  const handlers = new Map();
  const posted = [];
  const controller = { postMessage: (message) => posted.push(message) };
  const registration = { active: controller, waiting: null, installing: null, addEventListener() {}, update: async () => {} };
  vm.runInNewContext(await readFile(new URL('../js/pwa.js', import.meta.url), 'utf8'), {
    document: { getElementById: element },
    location: { protocol: 'http:', hash: '' },
    window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
    navigator: { onLine: true, serviceWorker: { getRegistration: async () => registration, controller, addEventListener: (type, handler) => handlers.set(type, handler) } },
    console,
  });
  await new Promise((done) => setImmediate(done));
  handlers.get('message')({ data: { type: 'CACHE_MISSING', missing: ['/a.glb', '/b.mp3'] } });
  handlers.get('message')({ data: { type: 'CACHE_MISSING', missing: ['/a.glb', '/b.mp3'] } });
  assert.equal(posted.filter((message) => message.type === 'CACHE_REPAIR').length, 1);
  assert.match(element('offlineStatus').textContent, /缺 2 个文件.*自动补齐/);
});

test('repair errors surface the remaining count and keep retry available', async () => {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { classList: { toggle() {} }, addEventListener() {} });
    return elements.get(id);
  };
  const handlers = new Map();
  const registration = { active: { postMessage() {} }, waiting: null, installing: null, addEventListener() {}, update: async () => {} };
  vm.runInNewContext(await readFile(new URL('../js/pwa.js', import.meta.url), 'utf8'), {
    document: { getElementById: element },
    location: { protocol: 'http:', hash: '' },
    window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
    navigator: { onLine: false, serviceWorker: { getRegistration: async () => registration, addEventListener: (type, handler) => handlers.set(type, handler) } },
    console,
  });
  await new Promise((done) => setImmediate(done));
  handlers.get('message')({ data: { type: 'CACHE_ERROR', missing: ['/a.glb'] } });
  assert.match(element('offlineStatus').textContent, /还缺 1 个文件/);
  assert.equal(element('offlineRetryButton').hidden, false);
});

test('late download progress cannot overwrite the waiting update status', async () => {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { classList: { toggle() {} }, addEventListener() {} });
    return elements.get(id);
  };
  const handlers = new Map();
  const registration = { active: { postMessage() {} }, waiting: { state: 'installed' }, installing: null, addEventListener() {}, update: async () => {} };
  vm.runInNewContext(await readFile(new URL('../js/pwa.js', import.meta.url), 'utf8'), {
    document: { getElementById: element },
    location: { protocol: 'http:', hash: '' },
    window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
    navigator: { serviceWorker: { getRegistration: async () => registration, addEventListener: (type, handler) => handlers.set(type, handler) } },
    console,
  });
  await new Promise((done) => setImmediate(done));
  handlers.get('message')({ data: { type: 'CACHE_READY', totalBytes: 100 } });
  handlers.get('message')({ data: { type: 'CACHE_PROGRESS', totalBytes: 100, bytes: 100 } });
  assert.match(element('offlineStatus').textContent, /^离线已就绪.*新版已下载/);
  assert.equal(element('offlineProgress').hidden, true);
});

test('manual update check reports the newest version or an available download', async () => {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { classList: { toggle() {} }, handlers: new Map(), addEventListener(type, handler) { this.handlers.set(type, handler); } });
    return elements.get(id);
  };
  let updates = 0;
  const registration = { active: { postMessage() {} }, waiting: null, installing: null, addEventListener() {}, update: async () => { updates++; } };
  const nav = { onLine: true, serviceWorker: { getRegistration: async () => registration, addEventListener() {} } };
  vm.runInNewContext(await readFile(new URL('../js/pwa.js', import.meta.url), 'utf8'), {
    document: { getElementById: element },
    location: { protocol: 'http:', hash: '' },
    window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
    navigator: nav,
    console,
  });
  await new Promise((done) => setImmediate(done));
  const check = () => element('updateCheckButton').handlers.get('click')();
  let before = updates;
  await check();
  assert.equal(updates, before + 1);
  assert.match(element('updateHint').textContent, /已是最新版本/);
  registration.update = async () => { updates++; registration.installing = { state: 'installing' }; };
  await check();
  assert.match(element('updateHint').textContent, /发现新版本.*后台下载/);
  registration.installing = null;
  registration.waiting = { state: 'installed' };
  await check();
  assert.match(element('updateHint').textContent, /下次打开游戏会自动更新/);
  registration.waiting = null;
  nav.onLine = false;
  before = updates;
  await check();
  assert.equal(updates, before);
  assert.match(element('updateHint').textContent, /需要联网/);
  nav.onLine = true;
  registration.update = async () => { throw new Error('offline'); };
  await check();
  assert.match(element('updateHint').textContent, /检查更新失败/);
});

async function updateHarness({ waiting = null, installing = null } = {}) {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        open: false, hidden: false, textContent: '', value: 0, classList: { toggle() {} },
        handlers: new Map(),
        showModal() { this.open = true; }, close() { this.open = false; },
        addEventListener(type, handler) { this.handlers.set(type, handler); },
      });
    }
    return elements.get(id);
  };
  const posted = [];
  const controller = { postMessage() {} };
  const registration = { active: controller, waiting, installing, addEventListener() {}, update: async () => {} };
  const nav = { onLine: true, serviceWorker: { getRegistration: async () => registration, controller, addEventListener() {} } };
  vm.runInNewContext(await readFile(new URL('../js/pwa.js', import.meta.url), 'utf8'), {
    document: { getElementById: element },
    location: { protocol: 'http:', hash: '' },
    window: { isSecureContext: true, matchMedia: () => ({ matches: false }), addEventListener() {} },
    navigator: nav,
    console,
  });
  return { element, posted, registration };
}

test('a waiting update opens the forced dialog and reloads into the new version', async () => {
  const { element, posted } = await updateHarness({ waiting: { state: 'installed', postMessage: (message) => posted.push(message) } });
  await new Promise((done) => setImmediate(done));
  assert.equal(element('updateDialog').open, true);
  assert.match(element('updateStatus').textContent, /更新已就绪/);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].type, 'SKIP_WAITING');
});

test('cancelling the update dialog keeps the old version until the next launch', async () => {
  const stateHandlers = [];
  const installing = { state: 'installing', addEventListener: (type, handler) => { if (type === 'statechange') stateHandlers.push(handler); } };
  const { element, posted, registration } = await updateHarness({ installing });
  await new Promise((done) => setImmediate(done));
  for (const handler of stateHandlers) handler();
  assert.equal(element('updateDialog').open, true);
  assert.match(element('updateStatus').textContent, /正在下载更新/);
  element('updateCancelButton').handlers.get('click')();
  assert.equal(element('updateDialog').open, false);
  registration.waiting = { state: 'installed', postMessage: (message) => posted.push(message) };
  installing.state = 'installed';
  for (const handler of stateHandlers) handler();
  assert.deepEqual(posted, []);
  assert.equal(element('updateDialog').open, false);
  assert.match(element('updateHint').textContent, /已暂缓更新/);
});

test('static build matches the LAN server bundle and excludes private files', async (t) => {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), 'tianbao-build-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ['assets/audio/candidates', 'css', 'js', 'vendor']) await mkdir(resolve(root, dir), { recursive: true });
  const files = { 'index.html': '<h1>Game</h1>', 'manifest.webmanifest': '{}', 'sw.js': source, 'css/style.css': 'body{}', 'js/main.js': 'export{}', 'vendor/three.js': 'export{}', 'assets/audio/bgm.mp3': 'music', 'assets/audio/candidates/draft.mp3': 'unused' };
  for (const [name, content] of Object.entries(files)) await writeFile(resolve(root, name), content);
  const out = resolve(root, 'dist');
  const result = await buildStatic({ root, out });
  assert.equal(await readFile(resolve(out, 'index.html'), 'utf8'), '<h1>Game</h1>');
  assert.equal(await readFile(resolve(out, 'assets/audio/bgm.mp3'), 'utf8'), 'music');
  await assert.rejects(readFile(resolve(out, 'assets/audio/candidates/draft.mp3')), { code: 'ENOENT' });
  assert.equal(await readFile(resolve(out, 'robots.txt'), 'utf8'), 'User-agent: *\nDisallow: /\n');
  const built = await readFile(resolve(out, 'sw.js'), 'utf8');
  const server = createGameServer({ root });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => server.close(done)));
  const served = await (await fetch(`http://127.0.0.1:${server.address().port}/sw.js`)).text();
  assert.equal(built, served, 'static sw.js must byte-match what the LAN server generates');
  assert.match(built, new RegExp(`"version":"${result.version}"`));
  assert.equal(result.files, 8);
});

test('project subpath hosting stays scoped to its own directory', async () => {
  const sw = worker({ href: 'https://game.local/tianbao/sw.js' });
  await sw.dispatch('install');
  assert.equal(await (await sw.request('/tianbao/?from=homescreen')).text(), 'home');
  assert.equal(await (await sw.request('/tianbao/assets/audio/bgm.mp3')).text(), '0123456789');
  assert(sw.stores.get('tianbao-offline-new').has('/tianbao/index.html'), 'cache keys are scoped to the deployment directory');
  assert.equal(sw.request('/assets/audio/bgm.mp3'), undefined, 'paths outside the deployment are not intercepted');
  assert.equal(sw.request('/tianbao/robots.txt'), undefined);
});
