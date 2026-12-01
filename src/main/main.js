const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  session,
  shell,
  globalShortcut
} = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');

const ce = require('./crypto-engine');
const { VaultManager } = require('./vault-manager');
const sessionVault = require('./session-vault');
const configStore = require('./config-store');
const {
  TerminalManager,
  getSystemStats,
  ClipboardWatcher
} = require('./windows-bridge');

// Ephemeral userData root so zero Chromium cache/cookies remain outside the encrypted vault
const EPHEMERAL_DIR_NAME = `kasaos-live-${crypto.randomBytes(6).toString('hex')}`;
const EPHEMERAL_ROOT = path.join(os.tmpdir(), EPHEMERAL_DIR_NAME);
fs.mkdirSync(EPHEMERAL_ROOT, { recursive: true });
app.setPath('userData', EPHEMERAL_ROOT);

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kasa-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
      corsEnabled: true
    }
  }
]);

sessionVault.cleanupStaleRuntimeDirs(EPHEMERAL_DIR_NAME);

const vault = new VaultManager(EPHEMERAL_ROOT);
let mainWindow = null;
let sessionEpoch = 0;
let activePartitionName = null;
let isQuitting = false;
let lastSessionSavedAt = null;
let blockedAdCount = 0;
const configuredPartitions = new Set();

const AD_BLOCK_DOMAINS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'pagead2.googlesyndication.com',
  'facebook.net',
  'connect.facebook.net',
  'analytics.google.com',
  'googletagmanager.com',
  'scorecardresearch.com',
  'taboola.com',
  'outbrain.com',
  'adnxs.com',
  'criteo.com',
  'pubmatic.com',
  'rubiconproject.com',
  'doubleverify.com',
  'quantserve.com',
  'hotjar.com',
  'mixpanel.com',
  'segment.io',
  'ads.twitter.com',
  'ads.linkedin.com',
  'mc.yandex.ru',
  'adform.net',
  'amazon-adsystem.com',
  'moatads.com',
  'chartbeat.com',
  'newrelic.com',
  'sentry.io'
];

const terminalManager = new TerminalManager(
  (id, data, stream) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('terminal:data', { id, data, stream });
    }
  },
  (id, code) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('terminal:exit', { id, code });
    }
  }
);

const clipboardWatcher = new ClipboardWatcher((text) => {
  if (!vault.unlocked) return;
  if (vault.index?.settings?.clipboardMonitor === false) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('clipboard:new', {
      text,
      time: new Date().toISOString()
    });
  }
});

vault.onExternalSynced = (info) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('vfs:external-synced', info);
  }
};

function getPartitionDir(partitionName) {
  return path.join(EPHEMERAL_ROOT, 'Partitions', partitionName.replace(/^persist:/, ''));
}

function setupPartitionHooks(partitionName) {
  if (configuredPartitions.has(partitionName)) return;
  configuredPartitions.add(partitionName);

  const ses = session.fromPartition(partitionName);

  // Ad & tracker blocker controlled by vault.index.browser.adBlockEnabled
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    try {
      if (vault.unlocked && vault.index?.browser?.adBlockEnabled) {
        const host = new URL(details.url).hostname.toLowerCase();
        for (const blocked of AD_BLOCK_DOMAINS) {
          if (host === blocked || host.endsWith('.' + blocked)) {
            blockedAdCount++;
            return callback({ cancel: true });
          }
        }
      }
    } catch {}
    callback({ cancel: false });
  });

  // Intercept downloads and encrypt directly into /İndirilenler
  ses.on('will-download', (event, item) => {
    if (!vault.unlocked) {
      item.cancel();
      return;
    }
    const fileName = item.getFilename() || `indirilen-${Date.now()}`;
    const dlDir = path.join(EPHEMERAL_ROOT, 'downloads', crypto.randomBytes(4).toString('hex'));
    fs.mkdirSync(dlDir, { recursive: true });
    const tempSavePath = path.join(dlDir, fileName);
    item.setSavePath(tempSavePath);

    item.on('updated', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('browser:download-progress', {
          fileName,
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          state: 'progressing'
        });
      }
    });

    item.once('done', (_e, state) => {
      try {
        if (state === 'completed' && vault.unlocked && fs.existsSync(tempSavePath)) {
          const imported = vault.importExternalFiles([tempSavePath], 'downloads', true);
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('browser:download-progress', {
              fileName,
              state: 'completed',
              node: imported[0] || null
            });
          }
        } else {
          ce.secureDeleteDir(dlDir);
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('browser:download-progress', { fileName, state });
          }
        }
      } catch {
        ce.secureDeleteDir(dlDir);
      }
    });
  });
}

async function saveActiveBrowserSession() {
  if (!vault.unlocked || !activePartitionName || vault.isDecoy) return null;
  const ses = session.fromPartition(activePartitionName);
  const partDir = getPartitionDir(activePartitionName);
  const result = await sessionVault.saveSessionFromPartition(
    vault.vaultDir,
    vault.dek,
    vault.header.vaultId,
    partDir,
    ses
  );
  lastSessionSavedAt = result.savedAt;
  return result;
}

async function performFullLock(notifyRenderer = true) {
  if (!vault.unlocked) return { ok: true };

  if (notifyRenderer && mainWindow && !mainWindow.isDestroyed()) {
    // Tell renderer to unmount webviews & flush pending editor/window state
    mainWindow.webContents.send('vault:prepare-lock');
    await new Promise((r) => setTimeout(r, 250));
  }

  try {
    await saveActiveBrowserSession();
  } catch {}

  terminalManager.closeAll();
  clipboardWatcher.stop();

  const clearClip = vault.index?.settings?.clearClipboardOnLock !== false;
  if (clearClip) {
    clipboardWatcher.clear();
  }

  const oldPartDir = activePartitionName ? getPartitionDir(activePartitionName) : null;
  vault.lockVault();
  activePartitionName = null;
  lastSessionSavedAt = null;

  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.setContentProtection(false); } catch {}
    if (notifyRenderer) {
      mainWindow.webContents.send('vault:locked');
    }
  }

  if (oldPartDir) {
    setTimeout(() => {
      ce.secureDeleteDir(oldPartDir);
    }, 300);
  }

  return { ok: true };
}

function registerMediaProtocol() {
  protocol.handle('kasa-media', async (request) => {
    try {
      if (!vault.unlocked) {
        return new Response('Vault locked', { status: 403 });
      }
      const url = new URL(request.url);
      const fileId = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const node = vault.getNode(fileId);
      if (!node || node.type !== 'file') {
        return new Response('Not found', { status: 404 });
      }

      const totalSize = node.size || 0;
      const mime = node.mimeType || 'application/octet-stream';
      const rangeHeader = request.headers.get('range');

      if (rangeHeader && totalSize > 0) {
        const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
        if (match) {
          const start = parseInt(match[1], 10);
          const requestedEnd = match[2] ? parseInt(match[2], 10) : Math.min(start + 2 * 1024 * 1024 - 1, totalSize - 1);
          const end = Math.min(requestedEnd, totalSize - 1);
          if (start >= totalSize || end < start) {
            return new Response(null, {
              status: 416,
              headers: { 'Content-Range': `bytes */${totalSize}` }
            });
          }
          const { buffer } = vault.readFileRange(fileId, start, end);
          return new Response(buffer, {
            status: 206,
            headers: {
              'Content-Type': mime,
              'Content-Length': String(buffer.length),
              'Content-Range': `bytes ${start}-${end}/${totalSize}`,
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'no-store'
            }
          });
        }
      }

      const fullBuf = vault.readFileBuffer(fileId);
      return new Response(fullBuf, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Content-Length': String(fullBuf.length),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        }
      });
    } catch (err) {
      return new Response(err.message || 'Media error', { status: 500 });
    }
  });
}

function createWindow() {
  const cfg = configStore.loadLauncherConfig();
  const bounds = cfg.windowBounds || { width: 1380, height: 860 };

  mainWindow = new BrowserWindow({
    width: bounds.width || 1380,
    height: bounds.height || 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#070b14',
    title: 'KasaOS — Şifreli Sanal Masaüstü',
    icon: path.join(__dirname, '../../assets/kasaos.ico'),
    autoHideMenuBar: true,
    show: process.env.KASAOS_SMOKE_TEST !== '1',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('resize', () => {
    if (!mainWindow.isMaximized()) {
      const b = mainWindow.getBounds();
      configStore.saveWindowBounds({ width: b.width, height: b.height });
    }
  });

  mainWindow.on('focus', () => {
    try {
      globalShortcut.register('CommandOrControl+Shift+L', () => {
        if (vault.unlocked) performFullLock(true);
      });
    } catch {}
  });

  mainWindow.on('blur', () => {
    try {
      globalShortcut.unregister('CommandOrControl+Shift+L');
    } catch {}
  });

  mainWindow.on('close', async (e) => {
    if (vault.unlocked && !isQuitting) {
      e.preventDefault();
      isQuitting = true;
      await performFullLock(true);
      app.exit(0);
    }
  });

  if (process.env.KASAOS_SMOKE_TEST === '1') {
    const errors = [];
    mainWindow.webContents.on('console-message', (details) => {
      if (details && details.level >= 3) errors.push(details.message);
    });
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const hasAPI = await mainWindow.webContents.executeJavaScript('Boolean(window.kasaAPI && window.kasaAPI.vault)');
        if (!hasAPI) {
          console.error('SMOKE_TEST_FAIL: window.kasaAPI missing');
          app.exit(1);
          return;
        }
        if (errors.length > 0) {
          console.error('SMOKE_TEST_FAIL:', errors.join('; '));
          app.exit(1);
          return;
        }
        // Verify real Vault create/write/lock/unlock inside Electron's crypto runtime
        const smokeVaultDir = path.join(EPHEMERAL_ROOT, 'smoke-vault');
        const smokeVm = new VaultManager(EPHEMERAL_ROOT);
        smokeVm.createVault({
          vaultDir: smokeVaultDir,
          vaultName: 'SmokeTest',
          password: 'SmokePassword#2026',
          useKeyfile: false,
          enableRecovery: true
        });
        const f = smokeVm.createFile('documents', 'smoke.txt', 'kasaos-electron-ok');
        smokeVm.lockVault();
        smokeVm.unlockVault({ vaultDir: smokeVaultDir, password: 'SmokePassword#2026' });
        const readBack = smokeVm.readFileText(f.id);
        smokeVm.lockVault();
        if (readBack !== 'kasaos-electron-ok') {
          console.error('SMOKE_TEST_FAIL: Vault round-trip mismatch');
          app.exit(1);
          return;
        }
        console.log('SMOKE_TEST_OK');
        app.exit(0);
      } catch (err) {
        console.error('SMOKE_TEST_FAIL:', err.message);
        app.exit(1);
      }
    });
  }
}

function registerIpcHandlers() {
  // ---- Launcher & Dialogs ----
  ipcMain.handle('launcher:getConfig', () => configStore.loadLauncherConfig());
  ipcMain.handle('launcher:setGhostMode', (_e, enabled) => configStore.setGhostMode(enabled));
  ipcMain.handle('launcher:wipeTraces', () => configStore.wipeLauncherTraces());
  ipcMain.handle('launcher:removeRecent', (_e, vaultDir) => configStore.removeRecentVault(vaultDir));
  ipcMain.handle('launcher:inspectVault', (_e, vaultDir) => vault.inspectVaultDir(vaultDir));

  ipcMain.handle('dialog:pickFolder', async (_e, title = 'Kasa Depolama Klasörü Seçin') => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title,
      properties: ['openDirectory', 'createDirectory']
    });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:pickFiles', async (_e, options = {}) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: options.title || 'Dosya Seçin',
      filters: options.filters || undefined,
      properties: options.multi ? ['openFile', 'multiSelections'] : ['openFile']
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:saveFile', async (_e, options = {}) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: options.title || 'Farklı Kaydet',
      defaultPath: options.defaultPath || undefined,
      filters: options.filters || undefined
    });
    return res.canceled ? null : res.filePath;
  });

  // ---- Vault Lifecycle ----
  ipcMain.handle('vault:create', async (_e, payload) => {
    const created = vault.createVault(payload);
    if (!payload?.ghostMode && !configStore.loadLauncherConfig().ghostMode) {
      configStore.addRecentVault(created.vaultDir, created.vaultName);
    }

    sessionEpoch++;
    activePartitionName = `persist:kasa-browser-${sessionEpoch}`;
    setupPartitionHooks(activePartitionName);
    fs.mkdirSync(getPartitionDir(activePartitionName), { recursive: true });

    if (vault.index.settings.contentProtection !== false) {
      try { mainWindow.setContentProtection(true); } catch {}
    }
    clipboardWatcher.start();

    return {
      ...vault.getPublicState(),
      recoveryKey: created.recoveryKey,
      keyfilePath: created.keyfilePath,
      browserPartition: activePartitionName
    };
  });

  ipcMain.handle('vault:unlock', async (_e, payload) => {
    const state = vault.unlockVault(payload);
    if (!payload?.ghostMode && !configStore.loadLauncherConfig().ghostMode) {
      configStore.addRecentVault(state.vaultDir, state.vaultName);
    }

    sessionEpoch++;
    blockedAdCount = 0;
    activePartitionName = `persist:kasa-browser-${sessionEpoch}`;
    const partDir = getPartitionDir(activePartitionName);
    const restored = vault.isDecoy
      ? { restoredFiles: 0, cookies: [] }
      : sessionVault.restoreSessionToPartition(
          vault.vaultDir,
          vault.dek,
          vault.header.vaultId,
          partDir
        );
    setupPartitionHooks(activePartitionName);

    const ses = session.fromPartition(activePartitionName);
    if (restored.cookies && restored.cookies.length > 0) {
      await sessionVault.applyCookiesToElectronSession(ses, restored.cookies);
    }

    if (state.settings?.contentProtection !== false) {
      try { mainWindow.setContentProtection(true); } catch {}
    } else {
      try { mainWindow.setContentProtection(false); } catch {}
    }

    clipboardWatcher.start();
    const sessStats = sessionVault.getSessionStats(vault.vaultDir);
    lastSessionSavedAt = sessStats.updatedAt;

    return {
      ...state,
      browserPartition: activePartitionName,
      sessionStats: sessStats
    };
  });

  ipcMain.handle('vault:lock', async () => {
    return await performFullLock(true);
  });

  ipcMain.handle('vault:destroy', async (_e, { password, keyfilePath = null }) => {
    vault.verifyMasterPassword(password, keyfilePath);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('vault:prepare-lock');
      await new Promise((r) => setTimeout(r, 200));
    }

    terminalManager.closeAll();
    clipboardWatcher.stop();
    clipboardWatcher.clear();

    const oldPartDir = activePartitionName ? getPartitionDir(activePartitionName) : null;
    const res = vault.destroyVault({ password, keyfilePath });
    activePartitionName = null;
    lastSessionSavedAt = null;

    const cfg = configStore.loadLauncherConfig();
    const remaining = configStore.removeRecentVault(res.destroyedDir);
    if (remaining.length === 0 && !cfg.ghostMode) {
      configStore.wipeLauncherTraces();
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.setContentProtection(false); } catch {}
      mainWindow.webContents.send('vault:locked');
    }

    if (oldPartDir) {
      setTimeout(() => {
        ce.secureDeleteDir(oldPartDir);
      }, 300);
    }

    return { ok: true };
  });

  ipcMain.handle('vault:quit', async () => {
    isQuitting = true;
    await performFullLock(false);
    ce.secureDeleteDir(EPHEMERAL_ROOT);
    app.exit(0);
  });

  ipcMain.handle('vault:getState', () => {
    if (!vault.unlocked) return { unlocked: false };
    return {
      unlocked: true,
      ...vault.getPublicState(),
      browserPartition: activePartitionName,
      sessionStats: sessionVault.getSessionStats(vault.vaultDir),
      lastSessionSavedAt
    };
  });

  ipcMain.handle('vault:updateSection', (_e, { section, value }) => {
    const res = vault.updateVaultSection(section, value);
    if (section === 'settings' && mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.setContentProtection(value.contentProtection !== false);
      } catch {}
    }
    return res;
  });

  ipcMain.handle('vault:changePassword', (_e, payload) => vault.changePassword(payload));
  ipcMain.handle('vault:regenerateRecovery', () => vault.regenerateRecoveryKey());
  ipcMain.handle('vault:setHiddenFolder', (_e, hidden) => vault.setFolderHiddenAttribute(hidden));
  ipcMain.handle('vault:audit', () => vault.auditVault());
  ipcMain.handle('vault:exportBackup', (_e, destDir) => vault.exportEncryptedBackup(destDir));

  // ---- Encrypted VFS ----
  ipcMain.handle('vfs:listDir', (_e, folderId) => vault.listDir(folderId));
  ipcMain.handle('vfs:getNode', (_e, nodeId) => vault.getNode(nodeId));
  ipcMain.handle('vfs:createFolder', (_e, { parentId, name }) => vault.createFolder(parentId, name));
  ipcMain.handle('vfs:createFile', (_e, { parentId, name, content, mimeType }) =>
    vault.createFile(parentId, name, content, mimeType)
  );
  ipcMain.handle('vfs:createFileBase64', (_e, { parentId, name, base64, mimeType }) =>
    vault.createFileFromBase64(parentId, name, base64, mimeType)
  );
  ipcMain.handle('vfs:readText', (_e, fileId) => vault.readFileText(fileId));
  ipcMain.handle('vfs:readBase64', (_e, fileId) => {
    const node = vault.getNode(fileId);
    const buf = vault.readFileBuffer(fileId);
    return { name: node.name, mimeType: node.mimeType, base64: buf.toString('base64'), size: buf.length };
  });
  ipcMain.handle('vfs:writeText', (_e, { fileId, text }) => vault.writeFileText(fileId, text));
  ipcMain.handle('vfs:rename', (_e, { nodeId, newName }) => vault.renameNode(nodeId, newName));
  ipcMain.handle('vfs:move', (_e, { nodeId, targetParentId }) => vault.moveNode(nodeId, targetParentId));
  ipcMain.handle('vfs:copy', (_e, { nodeId, targetParentId }) => vault.copyNode(nodeId, targetParentId));
  ipcMain.handle('vfs:delete', (_e, { nodeId, permanent }) => vault.deleteNode(nodeId, permanent));
  ipcMain.handle('vfs:restore', (_e, nodeId) => vault.restoreNode(nodeId));
  ipcMain.handle('vfs:emptyTrash', () => vault.emptyTrash());
  ipcMain.handle('vfs:search', (_e, query) => vault.searchNodes(query));
  ipcMain.handle('vfs:getMedia', (_e, filter) => vault.getAllMedia(filter));
  ipcMain.handle('vfs:importFiles', (_e, { filePaths, targetFolderId, shredOriginals }) =>
    vault.importExternalFiles(filePaths, targetFolderId, shredOriginals)
  );
  ipcMain.handle('vfs:exportFile', (_e, { fileId, destPath }) => vault.exportFile(fileId, destPath));

  ipcMain.handle('vfs:openWithWindows', async (_e, fileId) => {
    const info = vault.prepareExternalOpen(fileId);
    const err = await shell.openPath(info.tempPath);
    if (err) {
      vault.closeExternalFile(info.token);
      throw new Error(err);
    }
    return info;
  });
  ipcMain.handle('vfs:syncExternal', (_e, token) => vault.syncExternalFile(token));
  ipcMain.handle('vfs:closeExternal', (_e, token) => vault.closeExternalFile(token));
  ipcMain.handle('vfs:listExternal', () => vault.listActiveExternalFiles());

  // ---- Browser Session ----
  ipcMain.handle('browser:saveSession', async () => {
    return await saveActiveBrowserSession();
  });
  ipcMain.handle('browser:getSessionStats', () => {
    if (!vault.unlocked) return null;
    return sessionVault.getSessionStats(vault.vaultDir);
  });
  ipcMain.handle('browser:clearSession', async () => {
    if (!vault.unlocked) throw new Error('Kasa kilitli.');
    if (activePartitionName) {
      const ses = session.fromPartition(activePartitionName);
      try { await ses.clearStorageData(); } catch {}
    }
    return sessionVault.clearSavedSession(vault.vaultDir);
  });

  // ---- Crypto Utilities (TOTP) & Decoy / Packages / Shredder ----
  ipcMain.handle('crypto:totp', (_e, secret) => ce.generateTOTP(secret));
  ipcMain.handle('vault:setupDecoy', (_e, payload) => vault.setupDecoyVault(payload));
  ipcMain.handle('vault:removeDecoy', () => vault.removeDecoyVault());
  ipcMain.handle('package:encryptVaultFile', (_e, payload) => vault.exportEncryptedPackage(payload));
  ipcMain.handle('package:encryptHostFile', (_e, payload) => vault.encryptHostFileToPackage(payload));
  ipcMain.handle('package:decryptToVault', (_e, payload) => vault.importEncryptedPackage(payload));
  ipcMain.handle('security:shredHostFiles', (_e, filePaths) => vault.shredHostFiles(filePaths));
  ipcMain.handle('browser:getBlockedCount', () => ({ count: blockedAdCount }));

  // ---- Windows Terminal ----
  ipcMain.handle('terminal:create', (_e, { shellType, cwd }) => {
    vault.requireUnlocked();
    return terminalManager.create(shellType, cwd);
  });
  ipcMain.handle('terminal:write', (_e, { id, text }) => terminalManager.write(id, text));
  ipcMain.handle('terminal:interrupt', (_e, id) => terminalManager.interrupt(id));
  ipcMain.handle('terminal:kill', (_e, id) => terminalManager.kill(id));

  // ---- System & Clipboard ----
  ipcMain.handle('system:stats', () => getSystemStats());
  ipcMain.handle('clipboard:set', (_e, { text, autoClearSeconds }) => {
    clipboardWatcher.setText(text, autoClearSeconds || 0);
    return { ok: true };
  });
  ipcMain.handle('clipboard:clear', () => {
    clipboardWatcher.clear();
    return { ok: true };
  });
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      try {
        const host = new URL(url).hostname.toLowerCase();
        const isAuthPopup =
          host.includes('passport.yandex') ||
          host.includes('oauth.yandex') ||
          host.includes('accounts.google') ||
          host.includes('login.microsoftonline') ||
          host.includes('login.live') ||
          url.includes('github.com/login');
        if (isAuthPopup) {
          return {
            action: 'allow',
            overrideBrowserWindowOptions: {
              width: 540,
              height: 680,
              autoHideMenuBar: true,
              parent: mainWindow || undefined
            }
          };
        }
      } catch {}
      if (mainWindow && !mainWindow.isDestroyed() && url && url !== 'about:blank') {
        mainWindow.webContents.send('browser:open-tab', url);
      }
      return { action: 'deny' };
    });
  }
});

app.whenReady().then(() => {
  registerMediaProtocol();
  registerIpcHandlers();
  createWindow();
});

app.on('window-all-closed', async () => {
  if (vault.unlocked) {
    await performFullLock(false);
  }
  ce.secureDeleteDir(EPHEMERAL_ROOT);
  app.quit();
});

app.on('will-quit', () => {
  try { globalShortcut.unregisterAll(); } catch {}
  try { ce.secureDeleteDir(EPHEMERAL_ROOT); } catch {}
});
