const CACHE_PREFIX = 'tianbao-offline-';
const CACHE_NAME = `${CACHE_PREFIX}${OFFLINE.version}`;
const assetPaths = new Set(OFFLINE.assets.map((asset) => asset.url));
const totalBytes = OFFLINE.assets.reduce((total, asset) => total + asset.bytes, 0);
const scopeUrl = new URL('./', self.location.href);

function assetKey(url) {
  if (!url.pathname.startsWith(scopeUrl.pathname)) return null;
  const path = url.pathname.slice(scopeUrl.pathname.length);
  return path === '' || path.endsWith('/') ? 'index.html' : path;
}

function cacheKey(assetUrl) {
  return scopeUrl.pathname + assetUrl;
}

async function notify(message) {
  for (const client of await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })) {
    client.postMessage({ ...message, version: OFFLINE.version });
  }
}

const PROGRESS_STEP = 262144;

function digestMatches(buffer, integrity) {
  const digest = new Uint8Array(buffer);
  let binary = '';
  for (const byte of digest) binary += String.fromCharCode(byte);
  return `sha256-${btoa(binary)}` === integrity;
}

async function readAsset(response, onProgress) {
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    await onProgress(received);
  }
  const body = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function previousCaches() {
  const names = await caches.keys();
  return Promise.all(names.filter((name) => name !== CACHE_NAME && name.startsWith(CACHE_PREFIX)).map((name) => caches.open(name)));
}

async function reusePrevious(cachesBefore, key, integrity) {
  for (const previous of cachesBefore) {
    const response = await previous.match(key);
    if (!response) continue;
    const body = new Uint8Array(await response.arrayBuffer());
    if (digestMatches(await crypto.subtle.digest('SHA-256', body), integrity)) {
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
  }
  return null;
}

async function cacheResources() {
  const cache = await caches.open(CACHE_NAME);
  // The version hash changes on every deploy, so the fresh cache starts empty even when nearly all assets are identical;
  // re-verified copies from the previous cache keep updates from re-downloading the 19 MB backdrop.
  const older = await previousCaches();
  let bytes = 0;
  let reported = 0;
  // Byte-level progress matters: the island backdrop is 74% of the bundle, so per-file updates would leave the bar
  // frozen for most of the download.
  const report = async (current, final) => {
    if (!final && current - reported < PROGRESS_STEP) return;
    reported = current;
    await notify({ type: 'CACHE_PROGRESS', bytes: current, totalBytes });
  };
  for (const asset of OFFLINE.assets) {
    if (!await cache.match(cacheKey(asset.url))) {
      const reused = await reusePrevious(older, cacheKey(asset.url), asset.integrity);
      if (reused) {
        await cache.put(cacheKey(asset.url), reused);
      } else {
        // fetch integrity withholds the body stream until the whole file is verified, which freezes progress on large
        // assets; verify the digest ourselves instead.
        const response = await fetch(new URL(asset.url, scopeUrl), { cache: 'no-store' });
        if (!response.ok) throw new Error(`Resource unavailable: ${asset.url}`);
        const body = await readAsset(response, (received) => report(bytes + received));
        if (!digestMatches(await crypto.subtle.digest('SHA-256', body), asset.integrity)) {
          throw new Error(`Resource failed integrity check: ${asset.url}`);
        }
        await cache.put(cacheKey(asset.url), new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers }));
      }
    }
    bytes += asset.bytes;
    await report(bytes, true);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(cacheResources().catch(async () => {
    // Keep verified partial assets: a retried install resumes instead of restarting 26 MB.
    await notify({ type: 'CACHE_ERROR' });
    throw new Error('Offline bundle download interrupted.');
  }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME) await caches.delete(name);
    }
    await self.clients.claim();
    await notify({ type: 'CACHE_READY', totalBytes });
  })());
});

async function missingAssets(cache) {
  const keys = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
  return OFFLINE.assets.filter((asset) => !keys.has(cacheKey(asset.url))).map((asset) => asset.url);
}

async function cacheStatus(source) {
  const cache = await caches.open(CACHE_NAME);
  const missing = await missingAssets(cache);
  source?.postMessage({ type: missing.length ? 'CACHE_MISSING' : 'CACHE_READY', version: OFFLINE.version, totalBytes, origin: self.location.origin, missing });
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'CACHE_STATUS') event.waitUntil(cacheStatus(event.source));
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'CACHE_REPAIR') {
    // A failed repair must never delete already-verified assets; retrying resumes from what is cached.
    event.waitUntil(cacheResources().then(() => cacheStatus(event.source)).catch(async () => {
      const missing = await missingAssets(await caches.open(CACHE_NAME));
      await notify({ type: 'CACHE_ERROR', missing });
    }));
  }
});

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
}

function recoveryPage(missing = []) {
  const missingRows = missing.slice(0, 8).map((url) => `<li><code>${escapeHtml(url)}</code></li>`).join('');
  return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>恬宝快跑! · 修复离线包</title>
<style>body{margin:24px;background:#e3edff;color:#303052;font:16px/1.7 system-ui}main{max-width:440px;margin:10vh auto;padding:24px;background:#fff;border-radius:24px}button{padding:12px 24px;border:0;border-radius:16px;background:#d63565;color:white;font:inherit}code{font-size:11px;overflow-wrap:anywhere}#meta{font-size:11px;opacity:.75}ul{padding-left:18px;margin:6px 0}</style>
<main><h1>离线包需要修复</h1><p id="status">请开启家里 Mac 上的游戏服务，并连接同一 Wi-Fi。游戏进度不会被清除。</p>
<p id="meta">入口 ${escapeHtml(scopeUrl.href)} · 版本 ${escapeHtml(OFFLINE.version)} · 缺失 ${missing.length} / ${OFFLINE.assets.length} 个文件</p>
${missingRows ? `<ul>${missingRows}</ul>` : ''}
<button id="retry">重试下载</button></main>
<script>
const status = document.getElementById('status');
const retry = document.getElementById('retry');
let registration;
function showWaiting() {
  if (!registration?.waiting) return false;
  status.textContent = '新版已下载。请关闭所有游戏标签页和桌面游戏窗口，再重新打开；正在玩的游戏不会被打断。';
  retry.disabled = false;
  return true;
}
function watch(worker) {
  worker?.addEventListener('statechange', showWaiting);
}
navigator.serviceWorker.addEventListener('message', (event) => {
  const data = event.data;
  if (data?.type === 'CACHE_READY' && event.source === navigator.serviceWorker.controller) location.reload();
  if (data?.type === 'CACHE_PROGRESS' && !showWaiting()) status.textContent = '正在修复离线包 · ' + Math.floor(data.bytes / data.totalBytes * 100) + '%';
  if (data?.type === 'CACHE_ERROR' && !showWaiting()) {
    status.textContent = '暂时无法修复。请确认 Mac 服务已开启、手机连接家里 Wi-Fi，且存储空间充足，再重试。';
    retry.disabled = false;
  }
});
async function repair() {
  retry.disabled = true;
  status.textContent = '正在检查离线包…';
  try {
    registration = await navigator.serviceWorker.getRegistration('./');
    registration.addEventListener('updatefound', () => watch(registration.installing));
    watch(registration.installing);
    registration.active.postMessage({ type: 'CACHE_REPAIR' });
    await registration.update();
    showWaiting();
  } catch {
    if (!showWaiting()) status.textContent = '暂时连不上本地服务器，请开启 Mac 服务并连接家里 Wi-Fi 后重试。';
    retry.disabled = false;
  }
}
retry.addEventListener('click', repair);
void repair();
</script></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function cachedResponse(request, key) {
  const cache = await caches.open(CACHE_NAME);
  if (request.mode === 'navigate') {
    const missing = await missingAssets(cache);
    if (missing.length) return recoveryPage(missing);
  }
  const response = await cache.match(cacheKey(key));
  if (!response) return new Response('Offline resource missing. Reconnect to the home Wi-Fi and repair the offline download.', { status: 503 });
  const range = request.headers.get('Range');
  if (!range) return response;
  const body = await response.arrayBuffer();
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  const start = match?.[1] ? Number(match[1]) : Math.max(0, body.byteLength - Number(match?.[2]));
  const end = match?.[1] && match[2] ? Math.min(Number(match[2]), body.byteLength - 1) : body.byteLength - 1;
  if (!match || (!match[1] && !match[2]) || start > end || start >= body.byteLength) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${body.byteLength}` } });
  }
  const headers = new Headers(response.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${body.byteLength}`);
  headers.set('Content-Length', String(end - start + 1));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(body.slice(start, end + 1), { status: 206, headers });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const key = assetKey(url);
  if (key && assetPaths.has(key)) event.respondWith(cachedResponse(event.request, key));
});
