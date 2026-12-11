const $ = (id) => document.getElementById(id);
const progressKeys = ['cloudhop-records', 'cloudhop-cup', 'cloudhop-island', 'cloudhop-sound'];
let registration;
let installPrompt;
let offlineReady = false;
let autoRepair = false;
let currentVersion = '';
let updateCancelled = false;
let updateApplying = false;

if (location.protocol === 'https:' && location.hash.startsWith('#progress=')) {
  try {
    const saved = JSON.parse(decodeURIComponent(location.hash.slice(10)));
    for (const key of progressKeys) {
      if (typeof saved[key] === 'string' && saved[key].length < 16000 && localStorage.getItem(key) === null) localStorage.setItem(key, saved[key]);
    }
  } catch (error) {
    console.warn('Could not transfer local game progress.', error);
  }
  history.replaceState(null, '', location.pathname + location.search);
}

function status(text) {
  $('offlineStatus').textContent = text;
  $('pwaButton').title = `安装与离线 · ${text}`;
  $('pwaButton').classList.toggle('offline-ready', offlineReady);
  $('installButton').hidden = !installPrompt || !offlineReady;
}

function installed() {
  return window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
}

function showInstallHint() {
  $('installHint').textContent = installed()
    ? '已从桌面打开。等到显示“离线已就绪”后，可以断网继续玩。'
    : '资源就绪后可安装。安卓在浏览器菜单中选择“安装应用”；iPhone / iPad 在 Safari 分享菜单中选择“添加到主屏幕”。';
}

$('pwaButton').addEventListener('click', () => {
  $('pwaDialog').showModal();
  if (offlineReady && navigator.storage?.persist) {
    navigator.storage.persist().then((persistent) => {
      $('storageHint').textContent = persistent
        ? '已获得持久存储。不要清除本应用的网站数据，否则离线包和进度也会被删除。'
        : '浏览器可能在存储空间不足时清理离线包。出门前可打开这里确认；不要清除网站数据。';
    }).catch(() => { $('storageHint').textContent = '无法申请持久存储。出门前请确认离线状态，不要清除网站数据。'; });
  }
});
$('pwaCloseButton').addEventListener('click', () => $('pwaDialog').close());

function dismissUpdate() {
  updateCancelled = true;
  $('updateNowButton').hidden = true;
  $('updateDialog').close();
  $('updateHint').textContent = '已暂缓更新，下次打开游戏时会再提醒。';
}
$('updateCancelButton').addEventListener('click', dismissUpdate);
$('updateDialog').addEventListener('cancel', (event) => {
  event.preventDefault();
  dismissUpdate();
});
$('updateNowButton').addEventListener('click', async () => {
  if (updateApplying) return;
  updateCancelled = false;
  if (registration?.waiting) return beginUpdate();
  $('updateNowButton').hidden = true;
  setUpdateText('正在重新下载更新…');
  $('updateProgress').hidden = false;
  $('updateProgress').value = 0;
  try {
    await registration?.update();
    if (!registration?.installing && !registration?.waiting) {
      $('updateProgress').hidden = true;
      setUpdateText('已是最新版本，无需更新。');
    }
  } catch (error) {
    markUpdateFailed();
    console.warn('Update retry failed.', error);
  }
});

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  $('installButton').hidden = !offlineReady;
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  $('installButton').hidden = true;
  $('installHint').textContent = '已安装到桌面，可以从桌面图标启动。';
});
$('installButton').addEventListener('click', async () => {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  $('installButton').hidden = true;
  try {
    await prompt.prompt();
  } catch (error) {
    $('installHint').textContent = '安装窗口未打开，请使用浏览器菜单中的“安装应用”或“添加到主屏幕”。';
    console.warn('PWA installation prompt failed.', error);
  }
});

function setUpdateText(text) {
  $('updateStatus').textContent = text;
}

function markUpdateFailed() {
  if (!$('updateDialog').open || updateApplying) return;
  $('updateProgress').hidden = true;
  $('updateNowButton').hidden = false;
  setUpdateText(navigator.onLine ? '更新下载中断，点「重新下载」再试。' : '没有网络，更新下载中断。连上 Wi-Fi 后点「重新下载」。');
}

function waitingUpdate() {
  const waiting = registration?.waiting;
  // During a first installation the worker can flash as "installed" while the registration has no active
  // version yet; that is not an update over an existing one.
  return waiting && waiting.state === 'installed' && registration.active ? waiting : null;
}

function beginUpdate() {
  const waiting = waitingUpdate();
  if (!waiting || updateCancelled || updateApplying) return;
  updateApplying = true;
  const dialog = $('updateDialog');
  if (!dialog.open) dialog.showModal();
  $('updateProgress').hidden = true;
  $('updateNowButton').hidden = true;
  setUpdateText('更新已就绪，正在重新打开游戏…');
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

function showWaiting() {
  if (!waitingUpdate()) return;
  $('offlineProgress').hidden = true;
  if (offlineReady) status('离线已就绪 · 新版已下载。');
  $('updateHint').textContent = updateCancelled
    ? '已暂缓更新，下次打开游戏时会再提醒。'
    : '新版已下载，下次打开游戏会自动更新；点「检查更新」也可以立即更新。';
  if (navigator.serviceWorker.controller) beginUpdate();
}

function promptUpdateDownload() {
  if (!navigator.serviceWorker.controller || updateCancelled || updateApplying) return;
  const dialog = $('updateDialog');
  if (!dialog.open) dialog.showModal();
  $('updateProgress').hidden = false;
  $('updateProgress').value = 0;
  $('updateNowButton').hidden = true;
  setUpdateText('发现新版本，正在下载更新…');
}

function watchWorker(worker) {
  if (!worker) return;
  // The listener can attach after the download already started, so mirror the current state once.
  if (worker.state === 'installing') promptUpdateDownload();
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installing') promptUpdateDownload();
    if (worker.state === 'installed') showWaiting();
    if (worker.state === 'activated') worker.postMessage({ type: 'CACHE_STATUS' });
    if (worker.state === 'redundant') {
      if (!offlineReady) {
        status('离线下载未完成，请连接家里 Wi-Fi 后重试。');
        $('offlineRetryButton').hidden = false;
      }
      markUpdateFailed();
    }
  });
}

async function registerOffline() {
  try {
    registration = await navigator.serviceWorker.getRegistration('./') || await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    registration.addEventListener('updatefound', () => watchWorker(registration.installing));
    watchWorker(registration.installing);
    showWaiting();
    registration.active?.postMessage({ type: 'CACHE_STATUS' });
    if (registration.active && !registration.installing) {
      registration.update().catch(() => { $('updateHint').textContent = '暂时连不上本地服务器，继续使用已下载的版本。'; });
    }
  } catch (error) {
    status('离线功能未启动，请确认已信任本地证书，并连接家里 Wi-Fi 后重试。');
    $('offlineRetryButton').hidden = false;
    console.warn('Offline registration failed.', error);
  }
}

async function initialize() {
  showInstallHint();
  $('offlineOrigin').textContent = `本机入口：${location.origin}（主屏幕图标必须用同一个入口才能离线）`;
  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    status('当前地址不能离线安装，需要受信任的 HTTPS。');
    try {
      const response = await fetch('./lan-setup.json');
      if (!response.ok) return;
      const setup = await response.json();
      const origin = new URL(setup.origin);
      if (origin.protocol !== 'https:' || origin.hostname !== location.hostname) return;
      $('lanSetup').hidden = false;
      $('certificateFingerprint').textContent = setup.fingerprint;
      $('secureGameLink').href = `${origin.origin}/`;
      $('secureGameLink').addEventListener('click', () => {
        try {
          const saved = Object.fromEntries(progressKeys.map((key) => [key, localStorage.getItem(key)]));
          $('secureGameLink').href = `${origin.origin}/#progress=${encodeURIComponent(JSON.stringify(saved))}`;
        } catch (error) {
          console.warn('Could not attach local game progress.', error);
        }
      });
    } catch (error) {
      console.warn('LAN certificate instructions are unavailable.', error);
    }
    return;
  }
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data;
    if (data?.type === 'CACHE_PROGRESS') {
      const percent = Math.floor(data.bytes / data.totalBytes * 100);
      $('offlineProgress').hidden = false;
      $('offlineProgress').value = percent;
      $('offlineRetryButton').hidden = true;
      status(`${offlineReady ? '更新离线包' : '正在准备完整离线包'} · ${percent}%（${(data.totalBytes / 1048576).toFixed(1)} MB）${offlineReady ? '，原版本仍可离线玩' : ''}`);
      showWaiting();
      if (registration?.installing && !updateApplying && $('updateDialog').open) {
        $('updateProgress').hidden = false;
        $('updateProgress').value = percent;
        setUpdateText(`正在下载新版本 · ${percent}%`);
      }
    } else if (data?.type === 'CACHE_READY') {
      offlineReady = true;
      currentVersion = data.version || currentVersion;
      $('offlineProgress').hidden = true;
      $('offlineRetryButton').hidden = true;
      status(`离线已就绪 · ${(data.totalBytes / 1048576).toFixed(1)} MB，全部关卡、场景和声音已保存。`);
      if (updateApplying) setUpdateText('更新完成，正在打开新版本…');
      showWaiting();
    } else if (data?.type === 'CACHE_MISSING') {
      offlineReady = false;
      const missing = data.missing?.length ?? 0;
      status(navigator.onLine
        ? `离线包不完整（缺 ${missing} 个文件），正在联网自动补齐…`
        : `离线包不完整（缺 ${missing} 个文件），先连接家里 Wi-Fi，再修复下载。`);
      $('offlineRetryButton').hidden = navigator.onLine;
      if (navigator.onLine && navigator.serviceWorker.controller && !autoRepair) {
        autoRepair = true;
        navigator.serviceWorker.controller.postMessage({ type: 'CACHE_REPAIR' });
      }
    } else if (data?.type === 'CACHE_ERROR') {
      $('offlineProgress').hidden = true;
      const missing = data.missing?.length;
      status(offlineReady
        ? '更新下载未完成，原版本仍可离线玩。'
        : typeof missing === 'number'
          ? `补下载中断（还缺 ${missing} 个文件），已保留已下载部分；联网重试即可续传。`
          : '下载失败或存储空间不足，尚不能保证离线玩；腾出空间并联网重试。');
      $('offlineRetryButton').hidden = false;
      markUpdateFailed();
    }
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updateApplying) {
      location.reload();
      return;
    }
    navigator.serviceWorker.controller?.postMessage({ type: 'CACHE_STATUS' });
  });
  $('offlineRetryButton').addEventListener('click', async () => {
    $('offlineRetryButton').hidden = true;
    status('正在重新准备离线资源…');
    if (!registration?.active && !registration?.installing && !registration?.waiting) return registerOffline();
    try {
      await registration.update();
      if (!registration.installing && !registration.waiting) registration.active?.postMessage({ type: 'CACHE_REPAIR' });
      showWaiting();
    } catch (error) {
      status('暂时连不上本地服务器。请开启 Mac 上的服务，连接同一 Wi-Fi 后重试。');
      $('offlineRetryButton').hidden = false;
      console.warn('Offline update failed.', error);
    }
  });
  $('updateCheckButton').addEventListener('click', async () => {
    if (!registration) {
      $('updateHint').textContent = '离线功能还没启动；等首页显示“离线已就绪”后再检查更新。';
      return;
    }
    if (registration.waiting) {
      updateCancelled = false;
      return showWaiting();
    }
    if (registration.installing) {
      $('updateHint').textContent = '正在后台下载离线包；下载完成后退出所有游戏窗口，再打开即可更新。';
      return;
    }
    if (!navigator.onLine) {
      $('updateHint').textContent = '检查更新需要联网：连上 Wi-Fi 或移动网络后再点一次。';
      return;
    }
    $('updateCheckButton').disabled = true;
    $('updateHint').textContent = '正在检查新版本…';
    try {
      await registration.update();
      if (registration.installing || registration.waiting) {
        $('updateHint').textContent = '发现新版本，正在后台下载；下载完成后退出所有游戏窗口，再打开即可更新。';
      } else {
        $('updateHint').textContent = currentVersion
          ? `已是最新版本（${currentVersion}）。联网打开时会自动检查，也可以随时手动检查。`
          : '已是最新版本。联网打开时会自动检查，也可以随时手动检查。';
      }
    } catch (error) {
      $('updateHint').textContent = navigator.onLine ? '检查更新失败，稍后再试。' : '检查更新需要联网：连上 Wi-Fi 或移动网络后再点一次。';
      console.warn('Manual update check failed.', error);
    } finally {
      $('updateCheckButton').disabled = false;
    }
  });
  await registerOffline();
}

void initialize();
