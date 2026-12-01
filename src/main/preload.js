const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('kasaAPI', {
  launcher: {
    getConfig: () => ipcRenderer.invoke('launcher:getConfig'),
    setGhostMode: (enabled) => ipcRenderer.invoke('launcher:setGhostMode', enabled),
    wipeTraces: () => ipcRenderer.invoke('launcher:wipeTraces'),
    removeRecent: (vaultDir) => ipcRenderer.invoke('launcher:removeRecent', vaultDir),
    inspectVault: (vaultDir) => ipcRenderer.invoke('launcher:inspectVault', vaultDir)
  },
  dialog: {
    pickFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),
    pickFiles: (options) => ipcRenderer.invoke('dialog:pickFiles', options),
    saveFile: (options) => ipcRenderer.invoke('dialog:saveFile', options)
  },
  vault: {
    create: (payload) => ipcRenderer.invoke('vault:create', payload),
    unlock: (payload) => ipcRenderer.invoke('vault:unlock', payload),
    lock: () => ipcRenderer.invoke('vault:lock'),
    destroy: (payload) => ipcRenderer.invoke('vault:destroy', payload),
    quit: () => ipcRenderer.invoke('vault:quit'),
    getState: () => ipcRenderer.invoke('vault:getState'),
    updateSection: (section, value) => ipcRenderer.invoke('vault:updateSection', { section, value }),
    changePassword: (payload) => ipcRenderer.invoke('vault:changePassword', payload),
    regenerateRecovery: () => ipcRenderer.invoke('vault:regenerateRecovery'),
    setHiddenFolder: (hidden) => ipcRenderer.invoke('vault:setHiddenFolder', hidden),
    audit: () => ipcRenderer.invoke('vault:audit'),
    exportBackup: (destDir) => ipcRenderer.invoke('vault:exportBackup', destDir),
    setupDecoy: (payload) => ipcRenderer.invoke('vault:setupDecoy', payload),
    removeDecoy: () => ipcRenderer.invoke('vault:removeDecoy')
  },
  vfs: {
    listDir: (folderId) => ipcRenderer.invoke('vfs:listDir', folderId),
    getNode: (nodeId) => ipcRenderer.invoke('vfs:getNode', nodeId),
    createFolder: (parentId, name) => ipcRenderer.invoke('vfs:createFolder', { parentId, name }),
    createFile: (parentId, name, content, mimeType) =>
      ipcRenderer.invoke('vfs:createFile', { parentId, name, content, mimeType }),
    createFileBase64: (parentId, name, base64, mimeType) =>
      ipcRenderer.invoke('vfs:createFileBase64', { parentId, name, base64, mimeType }),
    readText: (fileId) => ipcRenderer.invoke('vfs:readText', fileId),
    readBase64: (fileId) => ipcRenderer.invoke('vfs:readBase64', fileId),
    writeText: (fileId, text) => ipcRenderer.invoke('vfs:writeText', { fileId, text }),
    rename: (nodeId, newName) => ipcRenderer.invoke('vfs:rename', { nodeId, newName }),
    move: (nodeId, targetParentId) => ipcRenderer.invoke('vfs:move', { nodeId, targetParentId }),
    copy: (nodeId, targetParentId) => ipcRenderer.invoke('vfs:copy', { nodeId, targetParentId }),
    delete: (nodeId, permanent = false) => ipcRenderer.invoke('vfs:delete', { nodeId, permanent }),
    restore: (nodeId) => ipcRenderer.invoke('vfs:restore', nodeId),
    emptyTrash: () => ipcRenderer.invoke('vfs:emptyTrash'),
    search: (query) => ipcRenderer.invoke('vfs:search', query),
    getMedia: (filter = 'all') => ipcRenderer.invoke('vfs:getMedia', filter),
    importFiles: (filePaths, targetFolderId = 'desktop', shredOriginals = false) =>
      ipcRenderer.invoke('vfs:importFiles', { filePaths, targetFolderId, shredOriginals }),
    exportFile: (fileId, destPath) => ipcRenderer.invoke('vfs:exportFile', { fileId, destPath }),
    openWithWindows: (fileId) => ipcRenderer.invoke('vfs:openWithWindows', fileId),
    syncExternal: (token) => ipcRenderer.invoke('vfs:syncExternal', token),
    closeExternal: (token) => ipcRenderer.invoke('vfs:closeExternal', token),
    listExternal: () => ipcRenderer.invoke('vfs:listExternal'),
    getPathForFile: (file) => {
      try {
        return webUtils ? webUtils.getPathForFile(file) : file.path;
      } catch {
        return file.path;
      }
    }
  },
  browser: {
    saveSession: () => ipcRenderer.invoke('browser:saveSession'),
    getSessionStats: () => ipcRenderer.invoke('browser:getSessionStats'),
    clearSession: () => ipcRenderer.invoke('browser:clearSession'),
    getBlockedCount: () => ipcRenderer.invoke('browser:getBlockedCount')
  },
  pkg: {
    encryptVaultFile: (payload) => ipcRenderer.invoke('package:encryptVaultFile', payload),
    encryptHostFile: (payload) => ipcRenderer.invoke('package:encryptHostFile', payload),
    decryptToVault: (payload) => ipcRenderer.invoke('package:decryptToVault', payload)
  },
  security: {
    shredHostFiles: (filePaths) => ipcRenderer.invoke('security:shredHostFiles', filePaths)
  },
  crypto: {
    totp: (secret) => ipcRenderer.invoke('crypto:totp', secret)
  },
  terminal: {
    create: (shellType = 'powershell', cwd = '') => ipcRenderer.invoke('terminal:create', { shellType, cwd }),
    write: (id, text) => ipcRenderer.invoke('terminal:write', { id, text }),
    interrupt: (id) => ipcRenderer.invoke('terminal:interrupt', id),
    kill: (id) => ipcRenderer.invoke('terminal:kill', id)
  },
  system: {
    stats: () => ipcRenderer.invoke('system:stats')
  },
  clipboard: {
    set: (text, autoClearSeconds = 0) => ipcRenderer.invoke('clipboard:set', { text, autoClearSeconds }),
    clear: () => ipcRenderer.invoke('clipboard:clear')
  },
  events: {
    on: (channel, cb) => {
      const allowed = new Set([
        'vault:prepare-lock',
        'vault:locked',
        'terminal:data',
        'terminal:exit',
        'clipboard:new',
        'browser:open-tab',
        'browser:download-progress',
        'vfs:external-synced'
      ]);
      if (!allowed.has(channel)) return () => {};
      const handler = (_event, payload) => cb(payload);
      ipcRenderer.on(channel, handler);
      return () => ipcRenderer.removeListener(channel, handler);
    }
  }
});
