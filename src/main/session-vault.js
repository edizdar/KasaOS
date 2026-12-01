const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const ce = require('./crypto-engine');

const ARCHIVE_MAGIC = Buffer.from('KSES1\0', 'ascii'); // 6 bytes
const SKIP_DIR_NAMES = new Set([
  'cache',
  'code cache',
  'gpucache',
  'dawngraphitecache',
  'dawnwebgpucache',
  'grshadercache',
  'shadercache',
  'cachestorage',
  'blob_storage',
  'crashpad',
  'optimization_guide_hint_cache_store',
  'component_crx_cache'
]);

const SKIP_FILE_PREFIXES = ['singleton', 'lock', '.com.google.chrome'];

function shouldSkipEntry(name, relPath, isDir) {
  const lower = name.toLowerCase();
  const relLower = relPath.toLowerCase();
  if (isDir) {
    if (SKIP_DIR_NAMES.has(lower)) return true;
    if (relLower.includes('service worker/cachestorage') || relLower.includes('service worker\\cachestorage')) {
      return true;
    }
    return false;
  }
  if (lower === 'lock' || lower === 'log' || lower === 'log.old' || lower.endsWith('.tmp')) return true;
  for (const pref of SKIP_FILE_PREFIXES) {
    if (lower.startsWith(pref)) return true;
  }
  return false;
}

/**
 * Pack a directory tree into a single binary buffer:
 * [6B magic 'KSES1\0'][4B count][(2B pathLen)(path utf8)(4B dataLen)(bytes)]...
 */
function packDirectory(rootDir) {
  const files = [];
  if (fs.existsSync(rootDir)) {
    const walk = (dir, relBase) => {
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!shouldSkipEntry(entry.name, rel, true)) {
            walk(full, rel);
          }
        } else if (entry.isFile()) {
          if (!shouldSkipEntry(entry.name, rel, false)) {
            try {
              const data = fs.readFileSync(full);
              files.push({ rel, data });
            } catch {
              // Skip transient locked files (e.g. Chromium LOCK)
            }
          }
        }
      }
    };
    walk(rootDir, '');
  }

  const chunks = [];
  const header = Buffer.alloc(10);
  ARCHIVE_MAGIC.copy(header, 0);
  header.writeUInt32BE(files.length, 6);
  chunks.push(header);

  for (const f of files) {
    const relBuf = Buffer.from(f.rel, 'utf8');
    const meta = Buffer.alloc(6);
    meta.writeUInt16BE(relBuf.length, 0);
    // write dataLen after relBuf
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(f.data.length, 0);
    chunks.push(meta.subarray(0, 2), relBuf, lenBuf, f.data);
  }

  return { archive: Buffer.concat(chunks), fileCount: files.length };
}

/**
 * Unpack binary archive buffer into targetDir safely (prevents path traversal).
 */
function unpackDirectory(archiveBuf, targetDir) {
  if (!Buffer.isBuffer(archiveBuf) || archiveBuf.length < 10) {
    throw new Error('Geçersiz oturum arşivi.');
  }
  if (!archiveBuf.subarray(0, 6).equals(ARCHIVE_MAGIC)) {
    throw new Error('Oturum arşivi imzası geçersiz.');
  }
  const count = archiveBuf.readUInt32BE(6);
  let pos = 10;
  const resolvedRoot = path.resolve(targetDir);
  fs.mkdirSync(resolvedRoot, { recursive: true });

  let restored = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 2 > archiveBuf.length) break;
    const relLen = archiveBuf.readUInt16BE(pos);
    pos += 2;
    const rel = archiveBuf.subarray(pos, pos + relLen).toString('utf8');
    pos += relLen;
    const dataLen = archiveBuf.readUInt32BE(pos);
    pos += 4;
    const data = archiveBuf.subarray(pos, pos + dataLen);
    pos += dataLen;

    const outPath = path.resolve(resolvedRoot, rel);
    if (!outPath.startsWith(resolvedRoot + path.sep) && outPath !== resolvedRoot) {
      continue;
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, data);
    restored++;
  }
  return restored;
}

function getSessionEncPath(vaultDir) {
  return path.join(vaultDir, 'browser-session.enc');
}

function getCookiesEncPath(vaultDir) {
  return path.join(vaultDir, 'cookies-jar.enc');
}

/**
 * Restore encrypted Chromium partition directory and return decrypted cookie jar (if any).
 */
function restoreSessionToPartition(vaultDir, dek, vaultId, targetPartitionDir) {
  const sessionKey = ce.deriveSubkey(dek, 'kasaos-session-v1');
  let restoredFiles = 0;
  let cookies = [];

  try {
    fs.mkdirSync(targetPartitionDir, { recursive: true });
    const sessionPath = getSessionEncPath(vaultDir);
    if (fs.existsSync(sessionPath)) {
      const enc = fs.readFileSync(sessionPath);
      const gz = ce.decryptBinary(enc, sessionKey, `${vaultId}:session`);
      const archive = zlib.gunzipSync(gz);
      restoredFiles = unpackDirectory(archive, targetPartitionDir);
    }

    const cookiesPath = getCookiesEncPath(vaultDir);
    if (fs.existsSync(cookiesPath)) {
      const encCookies = fs.readFileSync(cookiesPath);
      const plain = ce.decryptBinary(encCookies, sessionKey, `${vaultId}:cookies`);
      cookies = JSON.parse(plain.toString('utf8'));
    }
  } finally {
    sessionKey.fill(0);
  }

  return { restoredFiles, cookies };
}

/**
 * Apply stored cookies into Electron session as backup for session cookies / edge cases.
 */
async function applyCookiesToElectronSession(electronSession, cookies) {
  if (!electronSession || !Array.isArray(cookies) || cookies.length === 0) return 0;
  let applied = 0;
  for (const c of cookies) {
    try {
      const domainClean = String(c.domain || '').replace(/^\./, '');
      if (!domainClean) continue;
      const scheme = c.secure ? 'https' : 'http';
      const url = `${scheme}://${domainClean}${c.path || '/'}`;
      const details = {
        url,
        name: c.name,
        value: c.value,
        path: c.path || '/',
        secure: Boolean(c.secure),
        httpOnly: Boolean(c.httpOnly)
      };
      if (c.domain && c.domain.startsWith('.')) {
        details.domain = c.domain;
      }
      if (c.expirationDate) {
        details.expirationDate = c.expirationDate;
      }
      if (c.sameSite) {
        details.sameSite = c.sameSite;
      }
      await electronSession.cookies.set(details);
      applied++;
    } catch {
      // Ignore invalid/expired cookie
    }
  }
  return applied;
}

/**
 * Flush Electron session and encrypt both Chromium profile directory and cookie jar into vaultDir.
 */
async function saveSessionFromPartition(vaultDir, dek, vaultId, sourcePartitionDir, electronSession = null) {
  const sessionKey = ce.deriveSubkey(dek, 'kasaos-session-v1');
  try {
    let cookieCount = 0;
    if (electronSession) {
      try {
        electronSession.flushStorageData();
      } catch {}
      try {
        const allCookies = await electronSession.cookies.get({});
        cookieCount = allCookies.length;
        const cookiesBuf = Buffer.from(JSON.stringify(allCookies), 'utf8');
        const encCookies = ce.encryptBinary(cookiesBuf, sessionKey, `${vaultId}:cookies`);
        ce.writeFileAtomic(getCookiesEncPath(vaultDir), encCookies);
      } catch {}
      try {
        await electronSession.clearCache();
      } catch {}
    }

    const { archive, fileCount } = packDirectory(sourcePartitionDir);
    const gz = zlib.gzipSync(archive, { level: 6 });
    const encArchive = ce.encryptBinary(gz, sessionKey, `${vaultId}:session`);
    ce.writeFileAtomic(getSessionEncPath(vaultDir), encArchive);

    return {
      ok: true,
      fileCount,
      cookieCount,
      encryptedBytes: encArchive.length,
      savedAt: new Date().toISOString()
    };
  } finally {
    sessionKey.fill(0);
  }
}

function getSessionStats(vaultDir) {
  const sp = getSessionEncPath(vaultDir);
  const cp = getCookiesEncPath(vaultDir);
  return {
    hasSession: fs.existsSync(sp),
    sessionBytes: fs.existsSync(sp) ? fs.statSync(sp).size : 0,
    cookiesBytes: fs.existsSync(cp) ? fs.statSync(cp).size : 0,
    updatedAt: fs.existsSync(sp) ? fs.statSync(sp).mtime.toISOString() : null
  };
}

function clearSavedSession(vaultDir) {
  ce.secureDeleteFile(getSessionEncPath(vaultDir));
  ce.secureDeleteFile(getCookiesEncPath(vaultDir));
  return { ok: true };
}

/**
 * Clean up any stale kasaos-live-* ephemeral runtime directories from crashes.
 */
function cleanupStaleRuntimeDirs(currentDirName) {
  const tmp = os.tmpdir();
  let entries;
  try {
    entries = fs.readdirSync(tmp, { withFileTypes: true });
  } catch {
    return 0;
  }
  let cleaned = 0;
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.startsWith('kasaos-live-') && entry.name !== currentDirName) {
      try {
        ce.secureDeleteDir(path.join(tmp, entry.name));
        cleaned++;
      } catch {}
    }
  }
  return cleaned;
}

module.exports = {
  packDirectory,
  unpackDirectory,
  restoreSessionToPartition,
  applyCookiesToElectronSession,
  saveSessionFromPartition,
  getSessionStats,
  clearSavedSession,
  cleanupStaleRuntimeDirs
};
