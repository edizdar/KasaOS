const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const ce = require('./crypto-engine');

const CANARY_PLAINTEXT = 'KASAOS_VERIFIED_CANARY_V1';
const PKG_MAGIC = Buffer.from('KPKG1\0', 'ascii');

const MIME_MAP = {
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ts': 'text/typescript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip'
};

function guessMime(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

function getFailedDelayMs(failCount) {
  if (failCount <= 1) return 0;
  if (failCount === 2) return 1000;
  if (failCount === 3) return 2000;
  if (failCount === 4) return 5000;
  if (failCount === 5) return 15000;
  return 30000;
}

class VaultManager {
  constructor(ephemeralTempRoot = null) {
    this.ephemeralTempRoot = ephemeralTempRoot;
    this.unlocked = false;
    this.isDecoy = false;
    this.activeVaultId = null;
    this.vaultDir = null;
    this.header = null;
    this.dek = null;
    this.indexKey = null;
    this.fileKey = null;
    this.index = null;
    this.failedAttempts = new Map(); // vaultDir -> { count, nextAllowedAt }
    this.externalOpenMap = new Map(); // token -> { fileId, tempPath, lastMtimeMs, name, watcher }
    this.onExternalSynced = null;
  }

  setEphemeralTempRoot(root) {
    this.ephemeralTempRoot = root;
  }

  requireUnlocked() {
    if (!this.unlocked || !this.dek || !this.index) {
      throw new Error('Kasa kilitli. İşlem yapmak için önce kilidi açın.');
    }
  }

  getHeaderPath(vaultDir) {
    return path.join(vaultDir, 'vault.header.json');
  }

  getIndexPath(vaultDir, forceDecoy = null) {
    const decoy = forceDecoy !== null ? forceDecoy : this.isDecoy;
    return path.join(vaultDir, decoy ? 'vault.decoy.enc' : 'vault.index.enc');
  }

  getIndexBackupPath(vaultDir, forceDecoy = null) {
    const decoy = forceDecoy !== null ? forceDecoy : this.isDecoy;
    return path.join(vaultDir, decoy ? 'vault.decoy.bak.enc' : 'vault.index.bak.enc');
  }

  getBlobsDir(vaultDir) {
    return path.join(vaultDir, 'blobs');
  }

  getBlobPath(blobId) {
    return path.join(this.vaultDir, 'blobs', `${blobId}.vblob`);
  }

  inspectVaultDir(vaultDir) {
    if (!vaultDir || !fs.existsSync(vaultDir)) {
      return { exists: false, isVault: false };
    }
    const headerPath = this.getHeaderPath(vaultDir);
    if (!fs.existsSync(headerPath)) {
      return { exists: true, isVault: false };
    }
    try {
      const header = JSON.parse(fs.readFileSync(headerPath, 'utf8'));
      return {
        exists: true,
        isVault: Boolean(header && header.vaultId && header.wrappedDEK),
        vaultId: header.vaultId,
        vaultName: header.vaultName || path.basename(vaultDir),
        keyfileRequired: Boolean(header.keyfileRequired),
        hasRecovery: Boolean(header.recoveryWrappedDEK),
        kdfAlgorithm: header.kdf?.algorithm || 'argon2id',
        createdAt: header.createdAt
      };
    } catch {
      return { exists: true, isVault: false };
    }
  }

  _writeIndex() {
    this.requireUnlocked();
    this.index.updatedAt = new Date().toISOString();
    const jsonBuf = Buffer.from(JSON.stringify(this.index), 'utf8');
    const aadId = this.activeVaultId || this.header.vaultId;
    const encrypted = ce.encryptBinary(jsonBuf, this.indexKey, aadId);
    const primary = this.getIndexPath(this.vaultDir);
    const backup = this.getIndexBackupPath(this.vaultDir);
    if (fs.existsSync(primary)) {
      try { fs.copyFileSync(primary, backup); } catch {}
    }
    ce.writeFileAtomic(primary, encrypted);
  }

  _writeHeader() {
    ce.writeFileAtomic(this.getHeaderPath(this.vaultDir), JSON.stringify(this.header, null, 2));
  }

  _createInitialIndex(vaultName) {
    const now = new Date().toISOString();
    const welcomeId = crypto.randomUUID();
    const nodes = {
      root: {
        id: 'root',
        parentId: null,
        name: vaultName || 'KasaOS',
        type: 'folder',
        system: true,
        children: ['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music', 'notes'],
        createdAt: now,
        updatedAt: now
      },
      desktop: { id: 'desktop', parentId: 'root', name: 'Masaüstü', type: 'folder', system: true, children: [], createdAt: now, updatedAt: now },
      documents: { id: 'documents', parentId: 'root', name: 'Belgeler', type: 'folder', system: true, children: [welcomeId], createdAt: now, updatedAt: now },
      downloads: { id: 'downloads', parentId: 'root', name: 'İndirilenler', type: 'folder', system: true, children: [], createdAt: now, updatedAt: now },
      pictures: { id: 'pictures', parentId: 'root', name: 'Resimler', type: 'folder', system: true, children: [], createdAt: now, updatedAt: now },
      videos: { id: 'videos', parentId: 'root', name: 'Videolar', type: 'folder', system: true, children: [], createdAt: now, updatedAt: now },
      music: { id: 'music', parentId: 'root', name: 'Müzik', type: 'folder', system: true, children: [], createdAt: now, updatedAt: now },
      notes: { id: 'notes', parentId: 'root', name: 'Notlar', type: 'folder', system: true, children: [], createdAt: now, updatedAt: now }
    };

    const welcomeBlobId = crypto.randomUUID();
    const welcomeText = `# KasaOS Şifreli Sanal Masaüstüne Hoş Geldiniz!

Bu dosya gerçekte diskinizde **AES-256-GCM** ile şifrelenmiş \`blobs/${welcomeBlobId}.vblob\` olarak saklanmaktadır.
Windows Gezgini ile kasa klasörüne bakan hiç kimse dosya adlarını, klasör yapısını, notlarınızı veya tarayıcı oturumunuzu göremez.

## Hızlı İpuçları
- **Panik Kilit:** \`Ctrl + Shift + L\` tuşlarına basarak masaüstünü anında kilitleyin.
- **Genel Arama:** \`Ctrl + Space\` ile tüm şifreli dosyalar, notlar, şifreler ve Windows uygulamaları arasında arayın.
- **Sürükle & Bırak:** Windows'tan herhangi bir dosyayı masaüstüne veya Dosya Gezginine sürükleyip otomatik şifreleyin.
- **Güvenli Tarayıcı:** Oturumlarınız (Google, YouTube, WhatsApp vb.) her kilitleme ve çıkışta şifreli olarak kasaya gömülür.
`;
    const welcomeBuf = Buffer.from(welcomeText, 'utf8');
    ce.encryptBufferToBlob(welcomeBuf, this.getBlobPath(welcomeBlobId), this.fileKey, welcomeId);

    nodes[welcomeId] = {
      id: welcomeId,
      parentId: 'documents',
      name: 'HoşGeldiniz.md',
      type: 'file',
      mimeType: 'text/markdown; charset=utf-8',
      size: welcomeBuf.length,
      blobId: welcomeBlobId,
      createdAt: now,
      updatedAt: now
    };

    return {
      version: 1,
      vaultName: vaultName || 'KasaOS',
      updatedAt: now,
      nodes,
      trash: {}, // nodeId -> { node subtree snapshot, originalParentId, deletedAt }
      passwords: [],
      calendarEvents: [],
      todos: [],
      clipboardHistory: [],
      stickyNotes: [
        {
          id: crypto.randomUUID(),
          title: 'Şifreli Hızlı Not',
          content: 'Buraya yazdığınız her şey AES-256-GCM ile şifrelenir.',
          color: 'emerald',
          updatedAt: now
        }
      ],
      pinnedWinApps: [],
      browser: {
        adBlockEnabled: true,
        searchEngine: 'https://www.google.com/search?q=',
        bookmarks: [
          { id: 'bm-1', title: 'Google', url: 'https://www.google.com' },
          { id: 'bm-2', title: 'YouTube', url: 'https://www.youtube.com' },
          { id: 'bm-3', title: 'GitHub', url: 'https://github.com' },
          { id: 'bm-4', title: 'WhatsApp Web', url: 'https://web.whatsapp.com' },
          { id: 'bm-5', title: 'Telegram Web', url: 'https://web.telegram.org' }
        ],
        history: [],
        tabs: [
          { id: 'tab-home', title: 'Yeni Sekme', url: 'kasa://home' }
        ],
        activeTabId: 'tab-home'
      },
      desktopLayout: {
        iconPositions: {},
        widgets: { clock: true, telemetry: true, sticky: true }
      },
      windowLayout: [],
      settings: {
        theme: 'midnight',
        accentColor: '#10b981',
        wallpaper: 'aurora',
        customWallpaperFileId: null,
        blurEnabled: true,
        autoLockMinutes: 10,
        contentProtection: true,
        clearClipboardOnLock: true,
        clipboardMonitor: true,
        hideVaultFolder: false
      }
    };
  }

  /**
   * Create a brand new encrypted vault at vaultDir.
   */
  createVault({ vaultDir, vaultName = 'KasaOS Kasam', password, useKeyfile = false, keyfileSavePath = null, enableRecovery = true }) {
    if (!vaultDir) throw new Error('Depolama dizini seçilmedi.');
    if (!password || password.length < 6) throw new Error('Ana parola en az 6 karakter olmalıdır.');
    if (this.inspectVaultDir(vaultDir).isVault) {
      throw new Error('Seçilen dizinde zaten bir KasaOS kasası bulunuyor.');
    }

    fs.mkdirSync(vaultDir, { recursive: true });
    fs.mkdirSync(this.getBlobsDir(vaultDir), { recursive: true });

    let keyfileBuf = null;
    let finalKeyfilePath = null;
    if (useKeyfile) {
      const kfContent = ce.generateKeyfileContent();
      finalKeyfilePath = keyfileSavePath || path.join(path.dirname(vaultDir), `${vaultName.replace(/[^a-zA-Z0-9_-]/g, '_')}.kkey`);
      ce.writeFileAtomic(finalKeyfilePath, kfContent);
      keyfileBuf = Buffer.from(kfContent, 'utf8');
    }

    const vaultId = crypto.randomUUID();
    const kdf = ce.getDefaultKdfParams();
    const salt = crypto.randomBytes(16);
    const dek = crypto.randomBytes(32);
    const kek = ce.deriveKEK(password, salt, kdf, keyfileBuf);

    let wrappedDEK;
    let canary;
    let recoveryKey = null;
    let recoveryWrappedDEK = null;

    try {
      wrappedDEK = ce.encryptBuffer(dek, kek, `${vaultId}:dek`);
      canary = ce.encryptBuffer(Buffer.from(CANARY_PLAINTEXT, 'utf8'), dek, `${vaultId}:canary`);

      if (enableRecovery) {
        recoveryKey = ce.generateRecoveryKey();
        const recSalt = crypto.randomBytes(16);
        const recKek = ce.deriveRecoveryKEK(recoveryKey, recSalt);
        try {
          recoveryWrappedDEK = {
            salt: recSalt.toString('hex'),
            wrapped: ce.encryptBuffer(dek, recKek, `${vaultId}:recovery`)
          };
        } finally {
          recKek.fill(0);
        }
      }
    } finally {
      kek.fill(0);
      if (keyfileBuf) keyfileBuf.fill(0);
    }

    const now = new Date().toISOString();
    const header = {
      version: 1,
      vaultId,
      vaultName,
      createdAt: now,
      updatedAt: now,
      kdf,
      salt: salt.toString('hex'),
      keyfileRequired: Boolean(useKeyfile),
      wrappedDEK,
      recoveryWrappedDEK,
      canary
    };

    // Write README notice so user knows this dir is encrypted
    fs.writeFileSync(
      path.join(vaultDir, 'README_SIFRELI_KASA.txt'),
      `[KasaOS Şifreli Sanal Masaüstü Deposu]\r\n` +
      `Bu klasördeki tüm dosyalar, klasörler ve tarayıcı oturumu Argon2id + AES-256-GCM ile şifrelenmiştir.\r\n` +
      `KasaOS başlatıcısı ve parolanız olmadan buradaki hiçbir veriye erişilemez.\r\n`,
      'utf8'
    );

    this.vaultDir = vaultDir;
    this.header = header;
    this.dek = dek;
    this.indexKey = ce.deriveSubkey(dek, 'kasaos-index-v1');
    this.fileKey = ce.deriveSubkey(dek, 'kasaos-file-v1');
    this.isDecoy = false;
    this.activeVaultId = vaultId;
    this.unlocked = true;

    this._writeHeader();
    this.index = this._createInitialIndex(vaultName);
    this._writeIndex();

    return {
      vaultId,
      vaultName,
      vaultDir,
      recoveryKey,
      keyfilePath: finalKeyfilePath,
      kdfAlgorithm: kdf.algorithm
    };
  }

  /**
   * Unlock an existing vault via password (+ optional keyfile) OR recoveryKey.
   */
  unlockVault({ vaultDir, password = '', keyfilePath = null, recoveryKey = '' }) {
    if (!vaultDir || !fs.existsSync(this.getHeaderPath(vaultDir))) {
      throw new Error('Geçerli bir KasaOS kasa dizini bulunamadı.');
    }

    const attemptState = this.failedAttempts.get(vaultDir) || { count: 0, nextAllowedAt: 0 };
    const nowMs = Date.now();
    if (nowMs < attemptState.nextAllowedAt) {
      const waitSec = Math.ceil((attemptState.nextAllowedAt - nowMs) / 1000);
      throw new Error(`Çok fazla hatalı deneme. Lütfen ${waitSec} saniye bekleyin.`);
    }

    const header = JSON.parse(fs.readFileSync(this.getHeaderPath(vaultDir), 'utf8'));
    let dek = null;
    let openedAsDecoy = false;
    let activeVaultId = header.vaultId;

    try {
      if (recoveryKey && recoveryKey.trim()) {
        if (!header.recoveryWrappedDEK) {
          throw new Error('Bu kasada kurtarma anahtarı etkin değil.');
        }
        const recSalt = Buffer.from(header.recoveryWrappedDEK.salt, 'hex');
        const recKek = ce.deriveRecoveryKEK(recoveryKey.trim(), recSalt);
        try {
          dek = ce.decryptBuffer(header.recoveryWrappedDEK.wrapped, recKek, `${header.vaultId}:recovery`);
        } finally {
          recKek.fill(0);
        }
        const canaryOut = ce.decryptBuffer(header.canary, dek, `${header.vaultId}:canary`).toString('utf8');
        if (canaryOut !== CANARY_PLAINTEXT) {
          throw new Error('Kasa doğrulama imzası uyuşmuyor.');
        }
      } else {
        if (!password) {
          throw new Error('Ana parola gereklidir.');
        }
        let keyfileBuf = null;
        if (header.keyfileRequired) {
          if (!keyfilePath || !fs.existsSync(keyfilePath)) {
            throw new Error('Bu kasa için 2FA Anahtar Dosyası (.kkey) seçmelisiniz.');
          }
          keyfileBuf = fs.readFileSync(keyfilePath);
        }
        const saltBuf = Buffer.from(header.salt, 'hex');
        const kek = ce.deriveKEK(password, saltBuf, header.kdf || {}, keyfileBuf);
        try {
          dek = ce.decryptBuffer(header.wrappedDEK, kek, `${header.vaultId}:dek`);
          const canaryOut = ce.decryptBuffer(header.canary, dek, `${header.vaultId}:canary`).toString('utf8');
          if (canaryOut !== CANARY_PLAINTEXT) {
            throw new Error('Kasa doğrulama imzası uyuşmuyor.');
          }
        } catch (primaryAuthErr) {
          if (dek) { dek.fill(0); dek = null; }
          if (header.decoy && header.decoy.wrappedDEK && header.decoy.vaultId) {
            const dSalt = Buffer.from(header.decoy.salt, 'hex');
            const dKek = ce.deriveKEK(password, dSalt, header.decoy.kdf || {}, null);
            try {
              dek = ce.decryptBuffer(header.decoy.wrappedDEK, dKek, `${header.decoy.vaultId}:dek`);
              const dCanary = ce.decryptBuffer(header.decoy.canary, dek, `${header.decoy.vaultId}:canary`).toString('utf8');
              if (dCanary !== CANARY_PLAINTEXT) {
                throw new Error('Tuzak imza uyuşmuyor.');
              }
              openedAsDecoy = true;
              activeVaultId = header.decoy.vaultId;
            } finally {
              dKek.fill(0);
            }
          } else {
            throw primaryAuthErr;
          }
        } finally {
          kek.fill(0);
          if (keyfileBuf) keyfileBuf.fill(0);
        }
      }
    } catch (err) {
      if (dek) dek.fill(0);
      const nextCount = attemptState.count + 1;
      const delayMs = getFailedDelayMs(nextCount);
      this.failedAttempts.set(vaultDir, {
        count: nextCount,
        nextAllowedAt: Date.now() + delayMs
      });
      if (err.message.includes('Anahtar Dosyası') || err.message.includes('kurtarma')) {
        throw err;
      }
      throw new Error(
        delayMs > 0
          ? `Parola veya anahtar hatalı! (${Math.ceil(delayMs / 1000)} sn bekleme)`
          : 'Parola veya anahtar hatalı!'
      );
    }

    // Success -> reset backoff
    this.failedAttempts.delete(vaultDir);

    const indexKey = ce.deriveSubkey(dek, 'kasaos-index-v1');
    const fileKey = ce.deriveSubkey(dek, 'kasaos-file-v1');

    let indexObj;
    const primary = this.getIndexPath(vaultDir, openedAsDecoy);
    const backup = this.getIndexBackupPath(vaultDir, openedAsDecoy);
    try {
      const encIndex = fs.readFileSync(primary);
      indexObj = JSON.parse(ce.decryptBinary(encIndex, indexKey, activeVaultId).toString('utf8'));
    } catch (primaryErr) {
      if (fs.existsSync(backup)) {
        const encBak = fs.readFileSync(backup);
        indexObj = JSON.parse(ce.decryptBinary(encBak, indexKey, activeVaultId).toString('utf8'));
      } else {
        dek.fill(0);
        indexKey.fill(0);
        fileKey.fill(0);
        throw new Error(`Kasa indeksi çözülemedi: ${primaryErr.message}`);
      }
    }

    this.vaultDir = vaultDir;
    this.header = header;
    this.dek = dek;
    this.indexKey = indexKey;
    this.fileKey = fileKey;
    this.index = indexObj;
    this.isDecoy = openedAsDecoy;
    this.activeVaultId = activeVaultId;
    this.unlocked = true;

    return this.getPublicState();
  }

  /**
   * Lock vault: sync external files, persist index, zero all keys in RAM.
   */
  lockVault() {
    if (!this.unlocked) return { ok: true };

    try {
      this.syncAndCleanupAllExternalFiles();
    } catch {}

    try {
      this._writeIndex();
    } catch {}

    if (this.dek) this.dek.fill(0);
    if (this.indexKey) this.indexKey.fill(0);
    if (this.fileKey) this.fileKey.fill(0);

    this.dek = null;
    this.indexKey = null;
    this.fileKey = null;
    this.index = null;
    this.header = null;
    this.vaultDir = null;
    this.isDecoy = false;
    this.activeVaultId = null;
    this.unlocked = false;
    return { ok: true };
  }

  verifyMasterPassword(password, keyfilePath = null) {
    this.requireUnlocked();
    if (!password) {
      throw new Error('Ana parola gereklidir.');
    }
    let curKf = null;
    if (this.header.keyfileRequired) {
      if (!keyfilePath || !fs.existsSync(keyfilePath)) {
        throw new Error('Mevcut 2FA anahtar dosyası gereklidir.');
      }
      curKf = fs.readFileSync(keyfilePath);
    }
    const curKek = ce.deriveKEK(password, Buffer.from(this.header.salt, 'hex'), this.header.kdf, curKf);
    try {
      const testDek = ce.decryptBuffer(this.header.wrappedDEK, curKek, `${this.header.vaultId}:dek`);
      testDek.fill(0);
      return true;
    } catch {
      throw new Error('Mevcut parola doğrulanamadı.');
    } finally {
      curKek.fill(0);
      if (curKf) curKf.fill(0);
    }
  }

  /**
   * Cryptographically shred and permanently destroy the unlocked vault directory.
   */
  destroyVault({ password, keyfilePath = null }) {
    this.requireUnlocked();
    this.verifyMasterPassword(password, keyfilePath);

    const targetDir = this.vaultDir;
    const headerPath = this.getHeaderPath(targetDir);

    // Stop any external file watchers and shred their temp dirs without syncing back
    for (const [token, rec] of this.externalOpenMap.entries()) {
      if (rec.interval) clearInterval(rec.interval);
      ce.secureDeleteDir(rec.dir);
      this.externalOpenMap.delete(token);
    }

    if (this.dek) this.dek.fill(0);
    if (this.indexKey) this.indexKey.fill(0);
    if (this.fileKey) this.fileKey.fill(0);

    this.dek = null;
    this.indexKey = null;
    this.fileKey = null;
    this.index = null;
    this.header = null;
    this.vaultDir = null;
    this.isDecoy = false;
    this.activeVaultId = null;
    this.unlocked = false;

    if (process.platform === 'win32') {
      try {
        execFileSync('attrib', ['-H', '-S', targetDir], { windowsHide: true });
      } catch {}
    }

    // Shred key-wrapping header first, then overwrite & remove all files in targetDir
    ce.secureDeleteFile(headerPath);
    ce.secureDeleteDir(targetDir);

    return { ok: true, destroyedDir: targetDir };
  }

  changePassword({ currentPassword, newPassword, currentKeyfilePath = null, enableKeyfile = null, newKeyfileSavePath = null, bypassCurrentCheck = false }) {
    this.requireUnlocked();
    if (!newPassword || newPassword.length < 6) {
      throw new Error('Yeni parola en az 6 karakter olmalıdır.');
    }

    if (!bypassCurrentCheck) {
      this.verifyMasterPassword(currentPassword, currentKeyfilePath);
    }

    const useKf = enableKeyfile !== null ? Boolean(enableKeyfile) : this.header.keyfileRequired;
    let newKfBuf = null;
    let savedKfPath = null;
    if (useKf) {
      const kfContent = ce.generateKeyfileContent();
      savedKfPath = newKeyfileSavePath || path.join(path.dirname(this.vaultDir), `${(this.header.vaultName || 'KasaOS').replace(/[^a-zA-Z0-9_-]/g, '_')}.kkey`);
      ce.writeFileAtomic(savedKfPath, kfContent);
      newKfBuf = Buffer.from(kfContent, 'utf8');
    }

    const newSalt = crypto.randomBytes(16);
    const newKdf = ce.getDefaultKdfParams();
    const newKek = ce.deriveKEK(newPassword, newSalt, newKdf, newKfBuf);
    try {
      this.header.wrappedDEK = ce.encryptBuffer(this.dek, newKek, `${this.header.vaultId}:dek`);
      this.header.salt = newSalt.toString('hex');
      this.header.kdf = newKdf;
      this.header.keyfileRequired = useKf;
      this.header.updatedAt = new Date().toISOString();
      this._writeHeader();
    } finally {
      newKek.fill(0);
      if (newKfBuf) newKfBuf.fill(0);
    }

    return { ok: true, keyfileRequired: useKf, keyfilePath: savedKfPath };
  }

  regenerateRecoveryKey() {
    this.requireUnlocked();
    const recoveryKey = ce.generateRecoveryKey();
    const recSalt = crypto.randomBytes(16);
    const recKek = ce.deriveRecoveryKEK(recoveryKey, recSalt);
    try {
      this.header.recoveryWrappedDEK = {
        salt: recSalt.toString('hex'),
        wrapped: ce.encryptBuffer(this.dek, recKek, `${this.header.vaultId}:recovery`)
      };
      this.header.updatedAt = new Date().toISOString();
      this._writeHeader();
    } finally {
      recKek.fill(0);
    }
    return { recoveryKey };
  }

  setFolderHiddenAttribute(hidden) {
    this.requireUnlocked();
    if (process.platform === 'win32') {
      const flags = hidden ? ['+H', '+S', this.vaultDir] : ['-H', '-S', this.vaultDir];
      execFileSync('attrib', flags, { windowsHide: true });
    }
    this.index.settings.hideVaultFolder = Boolean(hidden);
    this._writeIndex();
    return { hidden: Boolean(hidden) };
  }

  getPublicState() {
    this.requireUnlocked();
    const fileCount = Object.values(this.index.nodes).filter((n) => n.type === 'file').length;
    const folderCount = Object.values(this.index.nodes).filter((n) => n.type === 'folder').length;
    return {
      vaultId: this.header.vaultId,
      vaultName: this.index.vaultName || this.header.vaultName,
      vaultDir: this.vaultDir,
      kdfAlgorithm: this.header.kdf?.algorithm || 'argon2id',
      keyfileRequired: Boolean(this.header.keyfileRequired),
      hasRecovery: Boolean(this.header.recoveryWrappedDEK),
      hasDecoy: Boolean(!this.isDecoy && this.header.decoy),
      isDecoy: Boolean(this.isDecoy),
      createdAt: this.header.createdAt,
      fileCount,
      folderCount,
      settings: this.index.settings,
      desktopLayout: this.index.desktopLayout,
      browser: this.index.browser,
      passwords: this.index.passwords,
      calendarEvents: this.index.calendarEvents,
      todos: this.index.todos,
      clipboardHistory: this.index.clipboardHistory,
      stickyNotes: this.index.stickyNotes,
      pinnedWinApps: this.index.pinnedWinApps,
      sandboxApps: this.index.sandboxApps || [],
      yandexSync: {
        endpoint: this.index.yandexSync?.endpoint || 'https://webdav.yandex.com',
        username: this.index.yandexSync?.username || '',
        connected: Boolean(this.index.yandexSync?.username && this.index.yandexSync?.appPassword),
        selectedPaths: this.index.yandexSync?.selectedPaths || [],
        syncDirection: this.index.yandexSync?.syncDirection || 'two-way',
        autoSyncMinutes: this.index.yandexSync?.autoSyncMinutes ?? 5,
        lastSyncAt: this.index.yandexSync?.lastSyncAt || null,
        quotaUsed: this.index.yandexSync?.quotaUsed || 0,
        quotaAvailable: this.index.yandexSync?.quotaAvailable || 0
      },
      windowLayout: this.index.windowLayout
    };
  }

  updateVaultSection(section, value) {
    this.requireUnlocked();
    const allowed = new Set([
      'settings',
      'desktopLayout',
      'browser',
      'passwords',
      'calendarEvents',
      'todos',
      'clipboardHistory',
      'stickyNotes',
      'pinnedWinApps',
      'sandboxApps',
      'yandexSync',
      'windowLayout',
      'vaultName'
    ]);
    if (!allowed.has(section)) {
      throw new Error(`Bilinmeyen kasa bölümü: ${section}`);
    }
    this.index[section] = value;
    if (section === 'vaultName') {
      this.header.vaultName = value;
      this._writeHeader();
    }
    this._writeIndex();
    return { ok: true };
  }

  // ==================== VFS Operations ====================

  _getBreadcrumbs(folderId) {
    const chain = [];
    let cur = this.index.nodes[folderId];
    const guard = new Set();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      chain.unshift({ id: cur.id, name: cur.name });
      cur = cur.parentId ? this.index.nodes[cur.parentId] : null;
    }
    return chain;
  }

  _uniqueName(parentId, desiredName, excludeId = null) {
    const parent = this.index.nodes[parentId];
    if (!parent) return desiredName;
    const existingNames = new Set(
      (parent.children || [])
        .filter((cid) => cid !== excludeId)
        .map((cid) => this.index.nodes[cid]?.name?.toLowerCase())
        .filter(Boolean)
    );
    if (!existingNames.has(desiredName.toLowerCase())) return desiredName;
    const ext = path.extname(desiredName);
    const base = ext ? desiredName.slice(0, -ext.length) : desiredName;
    let i = 2;
    while (existingNames.has(`${base} (${i})${ext}`.toLowerCase())) {
      i++;
    }
    return `${base} (${i})${ext}`;
  }

  listDir(folderId = 'root') {
    this.requireUnlocked();
    if (folderId === 'trash') {
      const items = Object.entries(this.index.trash).map(([id, entry]) => ({
        ...entry.rootNode,
        id,
        deletedAt: entry.deletedAt,
        originalParentId: entry.originalParentId,
        inTrash: true
      }));
      return {
        folder: { id: 'trash', name: 'Çöp Kutusu', type: 'trash' },
        breadcrumbs: [{ id: 'root', name: this.index.vaultName }, { id: 'trash', name: 'Çöp Kutusu' }],
        items
      };
    }

    const folder = this.index.nodes[folderId];
    if (!folder || folder.type !== 'folder') {
      throw new Error('Klasör bulunamadı.');
    }
    const items = (folder.children || [])
      .map((cid) => this.index.nodes[cid])
      .filter(Boolean)
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name, 'tr');
      });
    return {
      folder,
      breadcrumbs: this._getBreadcrumbs(folderId),
      items
    };
  }

  getNode(nodeId) {
    this.requireUnlocked();
    return this.index.nodes[nodeId] || null;
  }

  createFolder(parentId, name) {
    this.requireUnlocked();
    const parent = this.index.nodes[parentId];
    if (!parent || parent.type !== 'folder') throw new Error('Hedef klasör bulunamadı.');
    const safeName = this._uniqueName(parentId, String(name || 'Yeni Klasör').trim() || 'Yeni Klasör');
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const node = {
      id,
      parentId,
      name: safeName,
      type: 'folder',
      system: false,
      children: [],
      createdAt: now,
      updatedAt: now
    };
    this.index.nodes[id] = node;
    parent.children.push(id);
    parent.updatedAt = now;
    this._writeIndex();
    return node;
  }

  createFile(parentId, name, content = '', mimeType = null) {
    this.requireUnlocked();
    const parent = this.index.nodes[parentId];
    if (!parent || parent.type !== 'folder') throw new Error('Hedef klasör bulunamadı.');
    const safeName = this._uniqueName(parentId, String(name || 'YeniDosya.txt').trim() || 'YeniDosya.txt');
    const id = crypto.randomUUID();
    const blobId = crypto.randomUUID();
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
    ce.encryptBufferToBlob(buf, this.getBlobPath(blobId), this.fileKey, id);

    const now = new Date().toISOString();
    const node = {
      id,
      parentId,
      name: safeName,
      type: 'file',
      mimeType: mimeType || guessMime(safeName),
      size: buf.length,
      blobId,
      createdAt: now,
      updatedAt: now
    };
    this.index.nodes[id] = node;
    parent.children.push(id);
    parent.updatedAt = now;
    this._writeIndex();
    return node;
  }

  createFileFromBase64(parentId, name, base64Data, mimeType = null) {
    const clean = String(base64Data || '').replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(clean, 'base64');
    return this.createFile(parentId, name, buf, mimeType);
  }

  readFileBuffer(fileId) {
    this.requireUnlocked();
    const node = this.index.nodes[fileId];
    if (!node || node.type !== 'file') throw new Error('Dosya bulunamadı.');
    return ce.decryptBlobToBuffer(this.getBlobPath(node.blobId), this.fileKey, node.id);
  }

  readFileText(fileId) {
    return this.readFileBuffer(fileId).toString('utf8');
  }

  readFileRange(fileId, start, end) {
    this.requireUnlocked();
    const node = this.index.nodes[fileId];
    if (!node || node.type !== 'file') throw new Error('Dosya bulunamadı.');
    const res = ce.readBlobRange(this.getBlobPath(node.blobId), this.fileKey, node.id, start, end);
    return { ...res, mimeType: node.mimeType || guessMime(node.name), name: node.name };
  }

  writeFileBuffer(fileId, buf) {
    this.requireUnlocked();
    const node = this.index.nodes[fileId];
    if (!node || node.type !== 'file') throw new Error('Dosya bulunamadı.');
    const dataBuf = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), 'utf8');
    ce.encryptBufferToBlob(dataBuf, this.getBlobPath(node.blobId), this.fileKey, node.id);
    node.size = dataBuf.length;
    node.updatedAt = new Date().toISOString();
    this._writeIndex();
    return node;
  }

  writeFileText(fileId, text) {
    return this.writeFileBuffer(fileId, Buffer.from(String(text), 'utf8'));
  }

  renameNode(nodeId, newName) {
    this.requireUnlocked();
    const node = this.index.nodes[nodeId];
    if (!node || node.system) throw new Error('Bu öğe yeniden adlandırılamaz.');
    const clean = String(newName || '').trim();
    if (!clean) throw new Error('Geçersiz ad.');
    node.name = this._uniqueName(node.parentId, clean, node.id);
    if (node.type === 'file') node.mimeType = guessMime(node.name);
    node.updatedAt = new Date().toISOString();
    this._writeIndex();
    return node;
  }

  moveNode(nodeId, targetParentId) {
    this.requireUnlocked();
    const node = this.index.nodes[nodeId];
    const targetParent = this.index.nodes[targetParentId];
    if (!node || node.system) throw new Error('Bu öğe taşınamaz.');
    if (!targetParent || targetParent.type !== 'folder') throw new Error('Hedef klasör geçersiz.');
    if (nodeId === targetParentId) throw new Error('Klasör kendi içine taşınamaz.');

    // Prevent cycle
    let check = targetParent;
    while (check) {
      if (check.id === nodeId) throw new Error('Klasör alt klasörüne taşınamaz.');
      check = check.parentId ? this.index.nodes[check.parentId] : null;
    }

    const oldParent = this.index.nodes[node.parentId];
    if (oldParent) {
      oldParent.children = oldParent.children.filter((cid) => cid !== nodeId);
    }
    node.name = this._uniqueName(targetParentId, node.name, nodeId);
    node.parentId = targetParentId;
    node.updatedAt = new Date().toISOString();
    targetParent.children.push(nodeId);
    this._writeIndex();
    return node;
  }

  copyNode(nodeId, targetParentId) {
    this.requireUnlocked();
    const src = this.index.nodes[nodeId];
    const targetParent = this.index.nodes[targetParentId];
    if (!src || !targetParent || targetParent.type !== 'folder') throw new Error('Kopyalama hedefi geçersiz.');

    const cloneSubtree = (item, destParentId) => {
      const newId = crypto.randomUUID();
      const now = new Date().toISOString();
      const safeName = this._uniqueName(destParentId, item.name);
      if (item.type === 'file') {
        const newBlobId = crypto.randomUUID();
        const plain = ce.decryptBlobToBuffer(this.getBlobPath(item.blobId), this.fileKey, item.id);
        ce.encryptBufferToBlob(plain, this.getBlobPath(newBlobId), this.fileKey, newId);
        const copy = {
          id: newId,
          parentId: destParentId,
          name: safeName,
          type: 'file',
          mimeType: item.mimeType,
          size: plain.length,
          blobId: newBlobId,
          createdAt: now,
          updatedAt: now
        };
        this.index.nodes[newId] = copy;
        this.index.nodes[destParentId].children.push(newId);
        return copy;
      } else {
        const copy = {
          id: newId,
          parentId: destParentId,
          name: safeName,
          type: 'folder',
          system: false,
          children: [],
          createdAt: now,
          updatedAt: now
        };
        this.index.nodes[newId] = copy;
        this.index.nodes[destParentId].children.push(newId);
        for (const childId of item.children || []) {
          const child = this.index.nodes[childId];
          if (child) cloneSubtree(child, newId);
        }
        return copy;
      }
    };

    const res = cloneSubtree(src, targetParentId);
    this._writeIndex();
    return res;
  }

  deleteNode(nodeId, permanent = false) {
    this.requireUnlocked();
    if (this.index.trash[nodeId]) {
      // Already in trash -> permanent delete
      const entry = this.index.trash[nodeId];
      for (const n of Object.values(entry.subtree)) {
        if (n.type === 'file' && n.blobId) {
          ce.secureDeleteFile(this.getBlobPath(n.blobId));
        }
      }
      delete this.index.trash[nodeId];
      this._writeIndex();
      return { ok: true, permanent: true };
    }

    const node = this.index.nodes[nodeId];
    if (!node || node.system) throw new Error('Sistem klasörü silinemez.');

    const parent = this.index.nodes[node.parentId];
    if (parent) {
      parent.children = parent.children.filter((cid) => cid !== nodeId);
    }

    const collectSubtree = (id, acc = {}) => {
      const n = this.index.nodes[id];
      if (!n) return acc;
      acc[id] = n;
      if (n.type === 'folder') {
        for (const cid of n.children || []) collectSubtree(cid, acc);
      }
      return acc;
    };

    const subtree = collectSubtree(nodeId);
    for (const id of Object.keys(subtree)) {
      delete this.index.nodes[id];
    }

    if (permanent) {
      for (const n of Object.values(subtree)) {
        if (n.type === 'file' && n.blobId) {
          ce.secureDeleteFile(this.getBlobPath(n.blobId));
        }
      }
    } else {
      this.index.trash[nodeId] = {
        rootNode: node,
        subtree,
        originalParentId: node.parentId,
        deletedAt: new Date().toISOString()
      };
    }

    this._writeIndex();
    return { ok: true, permanent };
  }

  restoreNode(nodeId) {
    this.requireUnlocked();
    const entry = this.index.trash[nodeId];
    if (!entry) throw new Error('Öğe çöp kutusunda bulunamadı.');
    const targetParentId = this.index.nodes[entry.originalParentId] ? entry.originalParentId : 'root';
    const parent = this.index.nodes[targetParentId];

    for (const [id, n] of Object.entries(entry.subtree)) {
      this.index.nodes[id] = n;
    }
    entry.rootNode.parentId = targetParentId;
    entry.rootNode.name = this._uniqueName(targetParentId, entry.rootNode.name, nodeId);
    parent.children.push(nodeId);
    delete this.index.trash[nodeId];
    this._writeIndex();
    return entry.rootNode;
  }

  emptyTrash() {
    this.requireUnlocked();
    for (const entry of Object.values(this.index.trash)) {
      for (const n of Object.values(entry.subtree)) {
        if (n.type === 'file' && n.blobId) {
          ce.secureDeleteFile(this.getBlobPath(n.blobId));
        }
      }
    }
    this.index.trash = {};
    this._writeIndex();
    return { ok: true };
  }

  searchNodes(query) {
    this.requireUnlocked();
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const results = [];
    for (const node of Object.values(this.index.nodes)) {
      if (node.id === 'root') continue;
      if (node.name.toLowerCase().includes(q)) {
        results.push({
          ...node,
          pathText: this._getBreadcrumbs(node.id).map((b) => b.name).join(' / ')
        });
      }
    }
    return results.slice(0, 100);
  }

  getAllMedia(typeFilter = 'all') {
    this.requireUnlocked();
    const items = [];
    for (const node of Object.values(this.index.nodes)) {
      if (node.type !== 'file') continue;
      const mime = node.mimeType || '';
      if (typeFilter === 'image' && !mime.startsWith('image/')) continue;
      if (typeFilter === 'video' && !mime.startsWith('video/')) continue;
      if (typeFilter === 'audio' && !mime.startsWith('audio/')) continue;
      if (typeFilter === 'media' && !mime.startsWith('video/') && !mime.startsWith('audio/')) continue;
      items.push(node);
    }
    return items.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  }

  /**
   * Import external files or directories from Windows into the encrypted vault.
   */
  importExternalFiles(filePaths, targetFolderId = 'desktop', shredOriginals = false) {
    this.requireUnlocked();
    const imported = [];

    const importOne = (srcPath, parentId) => {
      if (!fs.existsSync(srcPath)) return;
      const stat = fs.lstatSync(srcPath);
      const baseName = path.basename(srcPath);

      if (stat.isDirectory()) {
        const folder = this.createFolder(parentId, baseName);
        imported.push(folder);
        for (const entry of fs.readdirSync(srcPath)) {
          importOne(path.join(srcPath, entry), folder.id);
        }
        if (shredOriginals) {
          ce.secureDeleteDir(srcPath);
        }
      } else if (stat.isFile()) {
        const parent = this.index.nodes[parentId];
        if (!parent || parent.type !== 'folder') return;
        const safeName = this._uniqueName(parentId, baseName);
        const id = crypto.randomUUID();
        const blobId = crypto.randomUUID();
        const size = ce.encryptFileToBlob(srcPath, this.getBlobPath(blobId), this.fileKey, id);
        const now = new Date().toISOString();
        const node = {
          id,
          parentId,
          name: safeName,
          type: 'file',
          mimeType: guessMime(safeName),
          size,
          blobId,
          createdAt: now,
          updatedAt: now
        };
        this.index.nodes[id] = node;
        parent.children.push(id);
        imported.push(node);
        if (shredOriginals) {
          ce.secureDeleteFile(srcPath);
        }
      }
    };

    for (const p of filePaths) {
      importOne(p, targetFolderId);
    }
    this._writeIndex();
    return imported;
  }

  exportFile(fileId, destPath) {
    this.requireUnlocked();
    const node = this.index.nodes[fileId];
    if (!node || node.type !== 'file') throw new Error('Dosya bulunamadı.');
    ce.decryptBlobToFile(this.getBlobPath(node.blobId), destPath, this.fileKey, node.id);
    return { ok: true, destPath };
  }

  /**
   * Decrypt a file into ephemeral temp dir for opening with a native Windows app.
   * Watches mtime so changes can be synced back into the encrypted vault.
   */
  prepareExternalOpen(fileId) {
    this.requireUnlocked();
    if (!this.ephemeralTempRoot) throw new Error('Geçici çalışma dizini hazır değil.');
    const node = this.index.nodes[fileId];
    if (!node || node.type !== 'file') throw new Error('Dosya bulunamadı.');

    const token = crypto.randomUUID();
    const dir = path.join(this.ephemeralTempRoot, 'ext-open', token);
    fs.mkdirSync(dir, { recursive: true });
    const tempPath = path.join(dir, node.name);
    ce.decryptBlobToFile(this.getBlobPath(node.blobId), tempPath, this.fileKey, node.id);
    const stat = fs.statSync(tempPath);

    const record = {
      token,
      fileId: node.id,
      name: node.name,
      tempPath,
      dir,
      lastMtimeMs: stat.mtimeMs,
      interval: null
    };

    record.interval = setInterval(() => {
      try {
        if (!this.unlocked || !fs.existsSync(tempPath)) return;
        const st = fs.statSync(tempPath);
        if (st.mtimeMs > record.lastMtimeMs + 50) {
          record.lastMtimeMs = st.mtimeMs;
          this.syncExternalFile(token);
        }
      } catch {}
    }, 2000);

    this.externalOpenMap.set(token, record);
    return { token, tempPath, name: node.name, fileId: node.id };
  }

  syncExternalFile(token) {
    this.requireUnlocked();
    const rec = this.externalOpenMap.get(token);
    if (!rec || !fs.existsSync(rec.tempPath)) return { ok: false };
    const node = this.index.nodes[rec.fileId];
    if (!node) return { ok: false };
    const size = ce.encryptFileToBlob(rec.tempPath, this.getBlobPath(node.blobId), this.fileKey, node.id);
    node.size = size;
    node.updatedAt = new Date().toISOString();
    rec.lastMtimeMs = fs.statSync(rec.tempPath).mtimeMs;
    this._writeIndex();
    if (this.onExternalSynced) {
      this.onExternalSynced({ token, fileId: node.id, name: node.name, size });
    }
    return { ok: true, fileId: node.id, name: node.name, size };
  }

  closeExternalFile(token) {
    const rec = this.externalOpenMap.get(token);
    if (!rec) return { ok: true };
    if (rec.interval) clearInterval(rec.interval);
    try {
      if (this.unlocked && fs.existsSync(rec.tempPath)) {
        const st = fs.statSync(rec.tempPath);
        if (st.mtimeMs > rec.lastMtimeMs + 50) {
          this.syncExternalFile(token);
        }
      }
    } catch {}
    ce.secureDeleteDir(rec.dir);
    this.externalOpenMap.delete(token);
    return { ok: true };
  }

  syncAndCleanupAllExternalFiles() {
    for (const token of Array.from(this.externalOpenMap.keys())) {
      this.closeExternalFile(token);
    }
  }

  listActiveExternalFiles() {
    return Array.from(this.externalOpenMap.values()).map((r) => ({
      token: r.token,
      fileId: r.fileId,
      name: r.name,
      tempPath: r.tempPath
    }));
  }

  /**
   * Verify AES-256-GCM integrity of every encrypted file in the vault.
   */
  auditVault() {
    this.requireUnlocked();
    const allNodes = [
      ...Object.values(this.index.nodes),
      ...Object.values(this.index.trash).flatMap((t) => Object.values(t.subtree))
    ];
    const fileNodes = allNodes.filter((n) => n.type === 'file');
    const referencedBlobs = new Set();

    let verified = 0;
    let totalEncryptedBytes = 0;
    const corrupted = [];
    const missing = [];

    for (const node of fileNodes) {
      referencedBlobs.add(`${node.blobId}.vblob`);
      const blobPath = this.getBlobPath(node.blobId);
      if (!fs.existsSync(blobPath)) {
        missing.push({ id: node.id, name: node.name, blobId: node.blobId });
        continue;
      }
      totalEncryptedBytes += fs.statSync(blobPath).size;
      const check = ce.verifyBlobIntegrity(blobPath, this.fileKey, node.id);
      if (check.ok) {
        verified++;
      } else {
        corrupted.push({ id: node.id, name: node.name, blobId: node.blobId, error: check.error });
      }
    }

    const blobsDir = this.getBlobsDir(this.vaultDir);
    const orphaned = [];
    if (fs.existsSync(blobsDir)) {
      for (const fname of fs.readdirSync(blobsDir)) {
        if (!referencedBlobs.has(fname)) {
          orphaned.push(fname);
        }
      }
    }

    return {
      totalFiles: fileNodes.length,
      verified,
      corrupted,
      missing,
      orphaned,
      totalEncryptedBytes,
      ok: corrupted.length === 0 && missing.length === 0
    };
  }

  /**
   * Copy entire encrypted vault folder (already encrypted) to a backup location.
   */
  exportEncryptedBackup(destDir) {
    this.requireUnlocked();
    this._writeIndex();
    fs.mkdirSync(destDir, { recursive: true });
    const copyRecursive = (src, dst) => {
      fs.mkdirSync(dst, { recursive: true });
      for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, entry.name);
        const d = path.join(dst, entry.name);
        if (entry.isDirectory()) {
          copyRecursive(s, d);
        } else if (entry.isFile() && !entry.name.endsWith('.tmp')) {
          fs.copyFileSync(s, d);
        }
      }
    };
    copyRecursive(this.vaultDir, destDir);
    return { ok: true, destDir };
  }

  /**
   * Setup a plausible-deniability Decoy Vault unlocked by a separate decoy password.
   */
  setupDecoyVault({ decoyPassword, decoyName = 'Günlük Notlar' }) {
    this.requireUnlocked();
    if (this.isDecoy) throw new Error('Tuzak oturumda bu işlem yapılamaz.');
    if (!decoyPassword || decoyPassword.length < 6) {
      throw new Error('Tuzak parola en az 6 karakter olmalıdır.');
    }
    const decoyVaultId = crypto.randomUUID();
    const kdf = ce.getDefaultKdfParams();
    const salt = crypto.randomBytes(16);
    const decoyDek = crypto.randomBytes(32);
    const kek = ce.deriveKEK(decoyPassword, salt, kdf, null);
    let wrappedDEK;
    let canary;
    try {
      wrappedDEK = ce.encryptBuffer(decoyDek, kek, `${decoyVaultId}:dek`);
      canary = ce.encryptBuffer(Buffer.from(CANARY_PLAINTEXT, 'utf8'), decoyDek, `${decoyVaultId}:canary`);
    } finally {
      kek.fill(0);
    }

    const decoyIndexKey = ce.deriveSubkey(decoyDek, 'kasaos-index-v1');
    const decoyFileKey = ce.deriveSubkey(decoyDek, 'kasaos-file-v1');
    try {
      const now = new Date().toISOString();
      const noteId = crypto.randomUUID();
      const blobId = crypto.randomUUID();
      const noteText = Buffer.from(
        `# ${decoyName}\n\n- Market alışverişi: süt, ekmek, kahve\n- Hafta sonu yürüyüş planı\n- Kitap okuma listesi\n`,
        'utf8'
      );
      ce.encryptBufferToBlob(noteText, this.getBlobPath(blobId), decoyFileKey, noteId);

      const decoyIdx = this._createInitialIndex(decoyName);
      decoyIdx.nodes.notes.children = [noteId];
      decoyIdx.nodes[noteId] = {
        id: noteId,
        parentId: 'notes',
        name: 'Haftalik-Plan.md',
        type: 'file',
        blobId,
        size: noteText.length,
        mimeType: 'text/markdown; charset=utf-8',
        inTrash: false,
        createdAt: now,
        updatedAt: now
      };
      const encDecoy = ce.encryptBinary(Buffer.from(JSON.stringify(decoyIdx), 'utf8'), decoyIndexKey, decoyVaultId);
      ce.writeFileAtomic(this.getIndexPath(this.vaultDir, true), encDecoy);
    } finally {
      decoyDek.fill(0);
      decoyIndexKey.fill(0);
      decoyFileKey.fill(0);
    }

    this.header.decoy = {
      vaultId: decoyVaultId,
      vaultName: decoyName,
      kdf,
      salt: salt.toString('hex'),
      wrappedDEK,
      canary,
      createdAt: new Date().toISOString()
    };
    this.header.updatedAt = new Date().toISOString();
    this._writeHeader();
    return { ok: true, decoyName };
  }

  removeDecoyVault() {
    this.requireUnlocked();
    if (this.isDecoy) throw new Error('Tuzak oturumda bu işlem yapılamaz.');
    if (this.header.decoy) {
      delete this.header.decoy;
      this.header.updatedAt = new Date().toISOString();
      this._writeHeader();
    }
    for (const p of [this.getIndexPath(this.vaultDir, true), this.getIndexBackupPath(this.vaultDir, true)]) {
      if (fs.existsSync(p)) {
        try { ce.secureDeleteFile(p); } catch {}
      }
    }
    return { ok: true };
  }

  _buildEncryptedPackageBuffer(fileName, mimeType, rawBuf, sharePassword) {
    if (!sharePassword || sharePassword.length < 6) {
      throw new Error('Paylaşım parolası en az 6 karakter olmalıdır.');
    }
    const salt = crypto.randomBytes(16);
    const kdf = ce.getDefaultKdfParams();
    const kek = ce.deriveKEK(sharePassword, salt, kdf, null);
    try {
      const payload = zlib.gzipSync(
        Buffer.from(
          JSON.stringify({
            name: fileName,
            mimeType: mimeType || guessMime(fileName),
            size: rawBuf.length,
            createdAt: new Date().toISOString(),
            dataBase64: rawBuf.toString('base64')
          }),
          'utf8'
        )
      );
      const enc = ce.encryptBinary(payload, kek, 'kasaos-pkg-v1');
      const kdfBuf = Buffer.from(JSON.stringify(kdf), 'utf8');
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeUInt32BE(kdfBuf.length, 0);
      return Buffer.concat([PKG_MAGIC, salt, lenBuf, kdfBuf, enc]);
    } finally {
      kek.fill(0);
    }
  }

  exportEncryptedPackage({ fileId, destPath, sharePassword }) {
    this.requireUnlocked();
    const node = this.getNode(fileId);
    if (!node || node.type !== 'file') throw new Error('Geçerli bir dosya seçilmedi.');
    const raw = this.readFileBuffer(fileId);
    const pkgBuf = this._buildEncryptedPackageBuffer(node.name, node.mimeType, raw, sharePassword);
    ce.writeFileAtomic(destPath, pkgBuf);
    return { ok: true, destPath, size: pkgBuf.length, name: node.name };
  }

  encryptHostFileToPackage({ sourcePath, destPath, sharePassword }) {
    this.requireUnlocked();
    if (!sourcePath || !fs.existsSync(sourcePath)) throw new Error('Kaynak dosya bulunamadı.');
    const raw = fs.readFileSync(sourcePath);
    const name = path.basename(sourcePath);
    const pkgBuf = this._buildEncryptedPackageBuffer(name, guessMime(name), raw, sharePassword);
    ce.writeFileAtomic(destPath, pkgBuf);
    return { ok: true, destPath, size: pkgBuf.length, name };
  }

  importEncryptedPackage({ packagePath, sharePassword, targetFolderId = 'downloads' }) {
    this.requireUnlocked();
    if (!packagePath || !fs.existsSync(packagePath)) throw new Error('Paket dosyası bulunamadı.');
    if (!sharePassword) throw new Error('Paket parolası gereklidir.');
    const buf = fs.readFileSync(packagePath);
    if (buf.length < 26 || !buf.subarray(0, 6).equals(PKG_MAGIC)) {
      throw new Error('Geçersiz .kasa şifreli paket dosyası.');
    }
    const salt = buf.subarray(6, 22);
    const kdfLen = buf.readUInt32BE(22);
    if (26 + kdfLen >= buf.length) throw new Error('Bozuk paket başlığı.');
    const kdf = JSON.parse(buf.subarray(26, 26 + kdfLen).toString('utf8'));
    const enc = buf.subarray(26 + kdfLen);
    const kek = ce.deriveKEK(sharePassword, salt, kdf, null);
    let obj;
    try {
      const gz = ce.decryptBinary(enc, kek, 'kasaos-pkg-v1');
      obj = JSON.parse(zlib.gunzipSync(gz).toString('utf8'));
    } catch {
      throw new Error('Paket parolası hatalı veya dosya bozulmuş.');
    } finally {
      kek.fill(0);
    }
    const raw = Buffer.from(obj.dataBase64, 'base64');
    return this.createFile(targetFolderId, obj.name || 'paket-dosya.bin', raw, obj.mimeType || guessMime(obj.name));
  }

  shredHostFiles(filePaths) {
    this.requireUnlocked();
    if (!Array.isArray(filePaths) || filePaths.length === 0) throw new Error('Dosya seçilmedi.');
    const shredded = [];
    for (const fp of filePaths) {
      if (!fp || !fs.existsSync(fp)) continue;
      const st = fs.statSync(fp);
      if (st.isDirectory()) {
        ce.secureDeleteDir(fp);
      } else {
        // 3-pass cryptographic overwrite + unlink
        const len = st.size;
        if (len > 0) {
          const fd = fs.openSync(fp, 'r+');
          try {
            const chunkSize = Math.min(len, 1024 * 1024);
            for (let pass = 0; pass < 3; pass++) {
              let pos = 0;
              while (pos < len) {
                const toWrite = Math.min(chunkSize, len - pos);
                const rnd = crypto.randomBytes(toWrite);
                fs.writeSync(fd, rnd, 0, toWrite, pos);
                pos += toWrite;
              }
              fs.fsyncSync(fd);
            }
            fs.ftruncateSync(fd, 0);
          } finally {
            fs.closeSync(fd);
          }
        }
        fs.unlinkSync(fp);
      }
      shredded.push(path.basename(fp));
    }
    return { count: shredded.length, files: shredded };
  }
}

module.exports = {
  VaultManager,
  guessMime
};
