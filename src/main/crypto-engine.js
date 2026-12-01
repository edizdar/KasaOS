const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const BLOB_MAGIC = Buffer.from('KASA1\0', 'ascii'); // 6 bytes
const BLOB_HEADER_SIZE = 30; // 6 magic + 4 chunkSize + 8 originalSize + 12 baseNonce
const DEFAULT_CHUNK_SIZE = 1024 * 1024; // 1 MiB
const AUTH_TAG_SIZE = 16;

let cachedArgon2Supported = null;

function isArgon2Supported() {
  if (cachedArgon2Supported !== null) return cachedArgon2Supported;
  if (typeof crypto.argon2Sync !== 'function') {
    cachedArgon2Supported = false;
    return false;
  }
  try {
    crypto.argon2Sync('argon2id', {
      message: Buffer.from('k'),
      nonce: Buffer.alloc(16, 1),
      memory: 1024,
      passes: 1,
      parallelism: 1,
      tagLength: 16
    });
    cachedArgon2Supported = true;
  } catch {
    cachedArgon2Supported = false;
  }
  return cachedArgon2Supported;
}

const DEFAULT_KDF_PARAMS = {
  algorithm: 'scrypt',
  memory: 65536, // 64 MiB
  passes: 3,
  parallelism: 4,
  N: 131072,
  r: 8,
  p: 1
};

function getDefaultKdfParams() {
  return {
    ...DEFAULT_KDF_PARAMS,
    algorithm: isArgon2Supported() ? 'argon2id' : 'scrypt'
  };
}

/**
 * Derive a 32-byte Key Encryption Key (KEK) from master password, salt, and optional keyfile.
 */
function deriveKEK(password, saltBuf, params = {}, keyfileBuf = null) {
  if (!password || typeof password !== 'string') {
    throw new Error('Ana parola gereklidir.');
  }
  const algo = params.algorithm || (isArgon2Supported() ? 'argon2id' : 'scrypt');
  const passBuf = Buffer.from(password, 'utf8');
  let baseKey;

  try {
    if (algo === 'argon2id') {
      if (!isArgon2Supported()) {
        throw new Error('Bu kasa Argon2id ile oluşturulmuş ancak mevcut çalışma ortamı Argon2id desteklemiyor.');
      }
      baseKey = Buffer.from(
        crypto.argon2Sync('argon2id', {
          message: passBuf,
          nonce: saltBuf,
          memory: params.memory || 65536,
          passes: params.passes || 3,
          parallelism: params.parallelism || 4,
          tagLength: 32
        })
      );
    } else {
      baseKey = Buffer.from(
        crypto.scryptSync(passBuf, saltBuf, 32, {
          N: params.N || 131072,
          r: params.r || 8,
          p: params.p || 1,
          maxmem: 256 * 1024 * 1024
        })
      );
    }
  } finally {
    passBuf.fill(0);
  }

  if (keyfileBuf && Buffer.isBuffer(keyfileBuf) && keyfileBuf.length > 0) {
    const keyfileDigest = crypto.createHash('sha256').update(keyfileBuf).digest();
    const combined = Buffer.from(
      crypto.hkdfSync('sha256', baseKey, keyfileDigest, Buffer.from('kasaos-keyfile-v1', 'utf8'), 32)
    );
    baseKey.fill(0);
    keyfileDigest.fill(0);
    return combined;
  }

  return baseKey;
}

/**
 * Derive a 32-byte domain-separated subkey from DEK via HKDF-SHA256.
 */
function deriveSubkey(dek, infoString) {
  return Buffer.from(
    crypto.hkdfSync('sha256', dek, Buffer.alloc(32, 0), Buffer.from(infoString, 'utf8'), 32)
  );
}

/**
 * Single-shot AES-256-GCM encryption returning JSON-serializable envelope.
 */
function encryptBuffer(plainBuf, key, aad = '') {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) {
    cipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(String(aad), 'utf8'));
  }
  const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    data: encrypted.toString('base64')
  };
}

/**
 * Single-shot AES-256-GCM decryption from envelope.
 */
function decryptBuffer(payloadObj, key, aad = '') {
  if (!payloadObj || !payloadObj.iv || !payloadObj.tag || typeof payloadObj.data !== 'string') {
    throw new Error('Geçersiz şifreli veri formatı.');
  }
  const iv = Buffer.from(payloadObj.iv, 'hex');
  const tag = Buffer.from(payloadObj.tag, 'hex');
  const ciphertext = Buffer.from(payloadObj.data, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  if (aad) {
    decipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(String(aad), 'utf8'));
  }
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/**
 * Compact binary AES-256-GCM: [12B IV][16B AuthTag][Ciphertext]
 */
function encryptBinary(plainBuf, key, aad = '') {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) {
    cipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(String(aad), 'utf8'));
  }
  const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

function decryptBinary(binBuf, key, aad = '') {
  if (!Buffer.isBuffer(binBuf) || binBuf.length < 28) {
    throw new Error('Şifreli ikili veri bozuk veya eksik.');
  }
  const iv = binBuf.subarray(0, 12);
  const tag = binBuf.subarray(12, 28);
  const ciphertext = binBuf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  if (aad) {
    decipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(String(aad), 'utf8'));
  }
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function makeChunkNonce(baseNonce, chunkIndex) {
  const nonce = Buffer.from(baseNonce);
  let idx = BigInt(chunkIndex);
  for (let i = 11; i >= 4; i--) {
    nonce[i] ^= Number(idx & 0xffn);
    idx >>= 8n;
  }
  return nonce;
}

function makeChunkAAD(fileId, chunkIndex, chunkPlainLen) {
  const idBuf = Buffer.from(String(fileId), 'utf8');
  const metaBuf = Buffer.alloc(12);
  metaBuf.writeBigUInt64BE(BigInt(chunkIndex), 0);
  metaBuf.writeUInt32BE(chunkPlainLen >>> 0, 8);
  return Buffer.concat([idBuf, metaBuf]);
}

function encodeBlobHeader(chunkSize, originalSize, baseNonce) {
  const header = Buffer.alloc(BLOB_HEADER_SIZE);
  BLOB_MAGIC.copy(header, 0);
  header.writeUInt32BE(chunkSize >>> 0, 6);
  header.writeBigUInt64BE(BigInt(originalSize), 10);
  baseNonce.copy(header, 18);
  return header;
}

function parseBlobHeader(headerBuf) {
  if (!Buffer.isBuffer(headerBuf) || headerBuf.length < BLOB_HEADER_SIZE) {
    throw new Error('Şifreli blob başlığı eksik.');
  }
  if (!headerBuf.subarray(0, 6).equals(BLOB_MAGIC)) {
    throw new Error('Geçersiz KasaOS blob imzası.');
  }
  const chunkSize = headerBuf.readUInt32BE(6);
  const originalSize = Number(headerBuf.readBigUInt64BE(10));
  const baseNonce = Buffer.from(headerBuf.subarray(18, 30));
  if (chunkSize < 1024 || chunkSize > 64 * 1024 * 1024) {
    throw new Error('Geçersiz chunk boyutu.');
  }
  return { chunkSize, originalSize, baseNonce };
}

function readBlobHeader(blobPath) {
  const fd = fs.openSync(blobPath, 'r');
  try {
    const buf = Buffer.alloc(BLOB_HEADER_SIZE);
    const bytesRead = fs.readSync(fd, buf, 0, BLOB_HEADER_SIZE, 0);
    if (bytesRead < BLOB_HEADER_SIZE) {
      throw new Error('Blob başlığı okunamadı.');
    }
    return parseBlobHeader(buf);
  } finally {
    fs.closeSync(fd);
  }
}

function encryptChunk(plainChunk, fileKey, fileId, chunkIndex, baseNonce) {
  const nonce = makeChunkNonce(baseNonce, chunkIndex);
  const aad = makeChunkAAD(fileId, chunkIndex, plainChunk.length);
  const cipher = crypto.createCipheriv('aes-256-gcm', fileKey, nonce);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(plainChunk), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([tag, encrypted]);
}

function decryptChunk(encryptedChunkWithTag, fileKey, fileId, chunkIndex, baseNonce) {
  if (encryptedChunkWithTag.length < AUTH_TAG_SIZE) {
    throw new Error(`Chunk ${chunkIndex} doğrulama etiketi eksik.`);
  }
  const tag = encryptedChunkWithTag.subarray(0, AUTH_TAG_SIZE);
  const ciphertext = encryptedChunkWithTag.subarray(AUTH_TAG_SIZE);
  const nonce = makeChunkNonce(baseNonce, chunkIndex);
  const aad = makeChunkAAD(fileId, chunkIndex, ciphertext.length);
  const decipher = crypto.createDecipheriv('aes-256-gcm', fileKey, nonce);
  decipher.setAuthTag(tag);
  decipher.setAAD(aad);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function atomicRenameSync(tmpPath, finalPath) {
  fs.mkdirSync(path.dirname(finalPath), { recursive: true });
  fs.renameSync(tmpPath, finalPath);
}

/**
 * Encrypt an arbitrary Buffer to a chunked .vblob file atomically.
 */
function encryptBufferToBlob(plainBuf, dstBlobPath, fileKey, fileId, chunkSize = DEFAULT_CHUNK_SIZE) {
  const buf = Buffer.isBuffer(plainBuf) ? plainBuf : Buffer.from(plainBuf);
  const tmpPath = `${dstBlobPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const baseNonce = crypto.randomBytes(12);
  fs.mkdirSync(path.dirname(dstBlobPath), { recursive: true });

  const fd = fs.openSync(tmpPath, 'w');
  try {
    const header = encodeBlobHeader(chunkSize, buf.length, baseNonce);
    fs.writeSync(fd, header, 0, header.length, null);

    let offset = 0;
    let chunkIndex = 0;
    while (offset < buf.length) {
      const end = Math.min(offset + chunkSize, buf.length);
      const chunk = buf.subarray(offset, end);
      const out = encryptChunk(chunk, fileKey, fileId, chunkIndex, baseNonce);
      fs.writeSync(fd, out, 0, out.length, null);
      offset = end;
      chunkIndex++;
    }
    fs.fsyncSync(fd);
  } catch (err) {
    try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
  fs.closeSync(fd);
  atomicRenameSync(tmpPath, dstBlobPath);
}

/**
 * Stream-encrypt a source file on disk into a chunked .vblob file atomically.
 */
function encryptFileToBlob(srcPath, dstBlobPath, fileKey, fileId, chunkSize = DEFAULT_CHUNK_SIZE) {
  const stat = fs.statSync(srcPath);
  const originalSize = stat.size;
  const tmpPath = `${dstBlobPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const baseNonce = crypto.randomBytes(12);
  fs.mkdirSync(path.dirname(dstBlobPath), { recursive: true });

  const srcFd = fs.openSync(srcPath, 'r');
  const dstFd = fs.openSync(tmpPath, 'w');
  try {
    const header = encodeBlobHeader(chunkSize, originalSize, baseNonce);
    fs.writeSync(dstFd, header, 0, header.length, null);

    const readBuf = Buffer.allocUnsafe(chunkSize);
    let chunkIndex = 0;
    let totalRead = 0;
    while (totalRead < originalSize) {
      const bytesRead = fs.readSync(srcFd, readBuf, 0, chunkSize, totalRead);
      if (bytesRead <= 0) break;
      const chunk = readBuf.subarray(0, bytesRead);
      const out = encryptChunk(chunk, fileKey, fileId, chunkIndex, baseNonce);
      fs.writeSync(dstFd, out, 0, out.length, null);
      totalRead += bytesRead;
      chunkIndex++;
    }
    fs.fsyncSync(dstFd);
  } catch (err) {
    try { fs.closeSync(srcFd); } catch {}
    try { fs.closeSync(dstFd); } catch {}
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
  fs.closeSync(srcFd);
  fs.closeSync(dstFd);
  atomicRenameSync(tmpPath, dstBlobPath);
  return originalSize;
}

/**
 * Decrypt entire .vblob to an in-memory Buffer.
 */
function decryptBlobToBuffer(blobPath, fileKey, fileId) {
  const fd = fs.openSync(blobPath, 'r');
  try {
    const headerBuf = Buffer.alloc(BLOB_HEADER_SIZE);
    if (fs.readSync(fd, headerBuf, 0, BLOB_HEADER_SIZE, 0) < BLOB_HEADER_SIZE) {
      throw new Error('Blob başlığı okunamadı.');
    }
    const { chunkSize, originalSize, baseNonce } = parseBlobHeader(headerBuf);
    if (originalSize === 0) return Buffer.alloc(0);

    const totalChunks = Math.ceil(originalSize / chunkSize);
    const parts = [];
    let filePos = BLOB_HEADER_SIZE;

    for (let i = 0; i < totalChunks; i++) {
      const plainLen = i === totalChunks - 1 ? originalSize - i * chunkSize : chunkSize;
      const encLen = AUTH_TAG_SIZE + plainLen;
      const encBuf = Buffer.allocUnsafe(encLen);
      const bytesRead = fs.readSync(fd, encBuf, 0, encLen, filePos);
      if (bytesRead !== encLen) {
        throw new Error(`Chunk ${i} eksik okundu (${bytesRead}/${encLen}).`);
      }
      parts.push(decryptChunk(encBuf, fileKey, fileId, i, baseNonce));
      filePos += encLen;
    }
    return Buffer.concat(parts, originalSize);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Stream-decrypt .vblob directly to a destination file.
 */
function decryptBlobToFile(blobPath, dstPath, fileKey, fileId) {
  const fd = fs.openSync(blobPath, 'r');
  const tmpPath = `${dstPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.mkdirSync(path.dirname(dstPath), { recursive: true });
  const dstFd = fs.openSync(tmpPath, 'w');
  try {
    const headerBuf = Buffer.alloc(BLOB_HEADER_SIZE);
    if (fs.readSync(fd, headerBuf, 0, BLOB_HEADER_SIZE, 0) < BLOB_HEADER_SIZE) {
      throw new Error('Blob başlığı okunamadı.');
    }
    const { chunkSize, originalSize, baseNonce } = parseBlobHeader(headerBuf);
    const totalChunks = originalSize === 0 ? 0 : Math.ceil(originalSize / chunkSize);
    let filePos = BLOB_HEADER_SIZE;

    for (let i = 0; i < totalChunks; i++) {
      const plainLen = i === totalChunks - 1 ? originalSize - i * chunkSize : chunkSize;
      const encLen = AUTH_TAG_SIZE + plainLen;
      const encBuf = Buffer.allocUnsafe(encLen);
      const bytesRead = fs.readSync(fd, encBuf, 0, encLen, filePos);
      if (bytesRead !== encLen) {
        throw new Error(`Chunk ${i} eksik okundu.`);
      }
      const plain = decryptChunk(encBuf, fileKey, fileId, i, baseNonce);
      fs.writeSync(dstFd, plain, 0, plain.length, null);
      filePos += encLen;
    }
    fs.fsyncSync(dstFd);
  } catch (err) {
    try { fs.closeSync(fd); } catch {}
    try { fs.closeSync(dstFd); } catch {}
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
  fs.closeSync(fd);
  fs.closeSync(dstFd);
  atomicRenameSync(tmpPath, dstPath);
}

/**
 * O(1) random-access byte-range decryption (inclusive start..end).
 * Only reads & decrypts the overlapping chunks.
 */
function readBlobRange(blobPath, fileKey, fileId, start, end) {
  const fd = fs.openSync(blobPath, 'r');
  try {
    const headerBuf = Buffer.alloc(BLOB_HEADER_SIZE);
    if (fs.readSync(fd, headerBuf, 0, BLOB_HEADER_SIZE, 0) < BLOB_HEADER_SIZE) {
      throw new Error('Blob başlığı okunamadı.');
    }
    const { chunkSize, originalSize, baseNonce } = parseBlobHeader(headerBuf);
    if (originalSize === 0 || start >= originalSize || end < start) {
      return { buffer: Buffer.alloc(0), originalSize };
    }
    const clampedStart = Math.max(0, start);
    const clampedEnd = Math.min(originalSize - 1, end);
    const startChunk = Math.floor(clampedStart / chunkSize);
    const endChunk = Math.floor(clampedEnd / chunkSize);
    const totalChunks = Math.ceil(originalSize / chunkSize);

    const parts = [];
    for (let i = startChunk; i <= endChunk; i++) {
      const plainLen = i === totalChunks - 1 ? originalSize - i * chunkSize : chunkSize;
      const encLen = AUTH_TAG_SIZE + plainLen;
      const fileOffset = BLOB_HEADER_SIZE + i * (AUTH_TAG_SIZE + chunkSize);
      const encBuf = Buffer.allocUnsafe(encLen);
      const bytesRead = fs.readSync(fd, encBuf, 0, encLen, fileOffset);
      if (bytesRead !== encLen) {
        throw new Error(`Chunk ${i} aralık okuması başarısız.`);
      }
      const plain = decryptChunk(encBuf, fileKey, fileId, i, baseNonce);
      const sliceStart = i === startChunk ? clampedStart - i * chunkSize : 0;
      const sliceEnd = i === endChunk ? clampedEnd - i * chunkSize + 1 : plain.length;
      parts.push(plain.subarray(sliceStart, sliceEnd));
    }

    return {
      buffer: Buffer.concat(parts),
      originalSize
    };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Verify every chunk's AES-256-GCM authentication tag without outputting plaintext.
 */
function verifyBlobIntegrity(blobPath, fileKey, fileId) {
  let fd;
  try {
    fd = fs.openSync(blobPath, 'r');
    const stat = fs.fstatSync(fd);
    if (stat.size < BLOB_HEADER_SIZE) {
      return { ok: false, error: 'Blob boyutu başlıktan küçük.' };
    }
    const headerBuf = Buffer.alloc(BLOB_HEADER_SIZE);
    fs.readSync(fd, headerBuf, 0, BLOB_HEADER_SIZE, 0);
    const { chunkSize, originalSize, baseNonce } = parseBlobHeader(headerBuf);
    const totalChunks = originalSize === 0 ? 0 : Math.ceil(originalSize / chunkSize);
    const expectedBlobSize = BLOB_HEADER_SIZE + originalSize + totalChunks * AUTH_TAG_SIZE;
    if (stat.size !== expectedBlobSize) {
      return { ok: false, error: `Boyut uyuşmazlığı (beklenen ${expectedBlobSize}, gerçek ${stat.size}).` };
    }

    let filePos = BLOB_HEADER_SIZE;
    for (let i = 0; i < totalChunks; i++) {
      const plainLen = i === totalChunks - 1 ? originalSize - i * chunkSize : chunkSize;
      const encLen = AUTH_TAG_SIZE + plainLen;
      const encBuf = Buffer.allocUnsafe(encLen);
      const bytesRead = fs.readSync(fd, encBuf, 0, encLen, filePos);
      if (bytesRead !== encLen) {
        return { ok: false, error: `Chunk ${i} eksik.` };
      }
      decryptChunk(encBuf, fileKey, fileId, i, baseNonce);
      filePos += encLen;
    }
    return { ok: true, size: originalSize, chunks: totalChunks };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

/**
 * Generate a 256-bit recovery key formatted into 8 dash-separated 8-hex-char groups.
 */
function generateRecoveryKey() {
  const raw = crypto.randomBytes(32);
  const hex = raw.toString('hex').toUpperCase();
  const groups = [];
  for (let i = 0; i < hex.length; i += 8) {
    groups.push(hex.slice(i, i + 8));
  }
  return groups.join('-');
}

function normalizeRecoveryKey(input) {
  return String(input || '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
}

function deriveRecoveryKEK(recoveryKey, saltBuf) {
  const normalized = normalizeRecoveryKey(recoveryKey);
  if (normalized.length !== 64) {
    throw new Error('Kurtarma anahtarı 64 hex karakter olmalıdır.');
  }
  const keyBytes = Buffer.from(normalized, 'hex');
  return Buffer.from(
    crypto.hkdfSync('sha256', keyBytes, saltBuf, Buffer.from('kasaos-recovery-v1', 'utf8'), 32)
  );
}

/**
 * Generate a 2FA Keyfile payload (.kkey).
 */
function generateKeyfileContent() {
  return JSON.stringify(
    {
      format: 'KasaOS-Keyfile-v1',
      createdAt: new Date().toISOString(),
      secret: crypto.randomBytes(64).toString('base64')
    },
    null,
    2
  );
}

/**
 * Securely overwrite and unlink a file.
 */
function secureDeleteFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const stat = fs.lstatSync(filePath);
    if (stat.isFile() && stat.size > 0) {
      const fd = fs.openSync(filePath, 'r+');
      try {
        const maxOverwrite = Math.min(stat.size, 16 * 1024 * 1024);
        const chunk = 65536;
        let pos = 0;
        while (pos < maxOverwrite) {
          const len = Math.min(chunk, maxOverwrite - pos);
          fs.writeSync(fd, crypto.randomBytes(len), 0, len, pos);
          pos += len;
        }
        fs.ftruncateSync(fd, 0);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
    fs.unlinkSync(filePath);
  } catch {
    try { fs.unlinkSync(filePath); } catch {}
  }
}

/**
 * Recursively shred and remove a directory.
 */
function secureDeleteDir(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      secureDeleteDir(full);
    } else {
      secureDeleteFile(full);
    }
  }
  try {
    fs.rmdirSync(dirPath);
  } catch {
    try { fs.rmSync(dirPath, { recursive: true, force: true }); } catch {}
  }
}

/**
 * RFC 6238 TOTP generator for 2FA codes.
 */
function base32ToBuffer(base32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(base32 || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) {
    const val = alphabet.indexOf(ch);
    if (val >= 0) bits += val.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function generateTOTP(base32Secret, period = 30, digits = 6, nowMs = Date.now()) {
  const key = base32ToBuffer(base32Secret);
  if (key.length === 0) {
    return { code: '------', remaining: period, period };
  }
  const epochSec = Math.floor(nowMs / 1000);
  const counter = Math.floor(epochSec / period);
  const remaining = period - (epochSec % period);

  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = Math.pow(10, digits);
  const code = String(binCode % mod).padStart(digits, '0');
  return { code, remaining, period };
}

/**
 * Atomic JSON or binary file write via temp file + rename.
 */
function writeFileAtomic(targetPath, data) {
  const tmpPath = `${targetPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, targetPath);
}

module.exports = {
  DEFAULT_CHUNK_SIZE,
  isArgon2Supported,
  getDefaultKdfParams,
  deriveKEK,
  deriveSubkey,
  encryptBuffer,
  decryptBuffer,
  encryptBinary,
  decryptBinary,
  encryptBufferToBlob,
  encryptFileToBlob,
  decryptBlobToBuffer,
  decryptBlobToFile,
  readBlobHeader,
  readBlobRange,
  verifyBlobIntegrity,
  generateRecoveryKey,
  normalizeRecoveryKey,
  deriveRecoveryKEK,
  generateKeyfileContent,
  secureDeleteFile,
  secureDeleteDir,
  generateTOTP,
  writeFileAtomic
};
