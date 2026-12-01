const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ce = require('../src/main/crypto-engine');
const { VaultManager } = require('../src/main/vault-manager');
const sessionVault = require('../src/main/session-vault');

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

async function runTests() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kasaos-test-'));
  const vaultDir = path.join(tmpRoot, 'MyEncryptedVault');
  const tempEphemeral = path.join(tmpRoot, 'ephemeral');
  fs.mkdirSync(tempEphemeral, { recursive: true });

  console.log('1) Creating encrypted vault (Argon2id + Recovery Key)...');
  const vm = new VaultManager(tempEphemeral);
  const created = vm.createVault({
    vaultDir,
    vaultName: 'TestKasam',
    password: 'StrongMasterPassword!2026',
    useKeyfile: false,
    enableRecovery: true
  });
  assert.ok(created.recoveryKey && created.recoveryKey.length > 30, 'Recovery key must be generated');
  const expectedKdf = ce.isArgon2Supported() ? 'argon2id' : 'scrypt';
  assert.strictEqual(created.kdfAlgorithm, expectedKdf, 'KDF algorithm mismatch');

  const secretFilename = 'COK_GIZLI_BELGE_998877.txt';
  const secretContent = 'BU_ICERIK_DISKTE_ASLA_ACIK_GORUNMEMELI_XYZZY_12345';
  const secretNoteTitle = 'KIRMIZI_DOSYA_BASLIGI';
  const createdFile = vm.createFile('documents', secretFilename, secretContent);
  vm.updateVaultSection('passwords', [
    { id: 'pw1', title: secretNoteTitle, username: 'gizli@kullanici.com', password: 'SuperSecretValue!99' }
  ]);

  console.log('2) Testing chunked .vblob encryption & byte-range decryption (>2.5 MiB)...');
  const largeBuf = crypto.randomBytes(2 * 1024 * 1024 + 600 * 1024 + 123);
  const largeNode = vm.createFile('videos', 'buyuk-video.bin', largeBuf);
  const sliceStart = 1024 * 1024 - 500;
  const sliceEnd = 2 * 1024 * 1024 + 700;
  const rangeRes = vm.readFileRange(largeNode.id, sliceStart, sliceEnd);
  assert.strictEqual(rangeRes.originalSize, largeBuf.length, 'Original size mismatch');
  assert.ok(
    rangeRes.buffer.equals(largeBuf.subarray(sliceStart, sliceEnd + 1)),
    'Byte-range decryption across chunk boundaries must match exactly'
  );

  console.log('3) Locking vault and verifying zero-plaintext on disk...');
  vm.lockVault();
  assert.strictEqual(vm.unlocked, false);

  const diskFiles = walkFiles(vaultDir);
  assert.ok(diskFiles.length >= 4, 'Vault directory should contain header, index, and blobs');
  for (const f of diskFiles) {
    assert.ok(!f.includes(secretFilename), `Secret filename leaked in path: ${f}`);
    const raw = fs.readFileSync(f);
    assert.strictEqual(raw.indexOf(Buffer.from(secretFilename, 'utf8')), -1, `Secret filename leaked inside ${f}`);
    assert.strictEqual(raw.indexOf(Buffer.from(secretContent, 'utf8')), -1, `Secret content leaked inside ${f}`);
    assert.strictEqual(raw.indexOf(Buffer.from(secretNoteTitle, 'utf8')), -1, `Secret password title leaked inside ${f}`);
    assert.strictEqual(raw.indexOf(Buffer.from('SuperSecretValue!99', 'utf8')), -1, `Secret password leaked inside ${f}`);
  }

  console.log('4) Testing wrong password rejection...');
  assert.throws(() => vm.unlockVault({ vaultDir, password: 'WrongPassword!' }), /hatalı/i);

  console.log('5) Testing unlock with correct password & reading encrypted files...');
  vm.unlockVault({ vaultDir, password: 'StrongMasterPassword!2026' });
  assert.strictEqual(vm.readFileText(createdFile.id), secretContent);

  console.log('6) Testing GCM integrity audit & tamper detection...');
  const auditOk = vm.auditVault();
  assert.strictEqual(auditOk.ok, true, 'Audit must pass before tampering');

  // Flip 1 byte in the encrypted blob
  const blobPath = vm.getBlobPath(createdFile.blobId);
  const tampered = fs.readFileSync(blobPath);
  tampered[tampered.length - 3] ^= 0xff;
  fs.writeFileSync(blobPath, tampered);

  assert.throws(() => vm.readFileText(createdFile.id), /unable to authenticate|Unsupported state/i);
  const auditFail = vm.auditVault();
  assert.strictEqual(auditFail.ok, false, 'Audit must detect tampered blob');
  assert.strictEqual(auditFail.corrupted.length, 1);

  // Restore valid content so subsequent tests pass cleanly
  vm.writeFileText(createdFile.id, secretContent);

  console.log('7) Testing Recovery Key unlock & Password Change + Keyfile 2FA...');
  vm.lockVault();
  vm.unlockVault({ vaultDir, recoveryKey: created.recoveryKey });
  const kfPath = path.join(tmpRoot, 'mykey.kkey');
  vm.changePassword({
    newPassword: 'NewMasterPassword#2026',
    enableKeyfile: true,
    newKeyfileSavePath: kfPath,
    bypassCurrentCheck: true
  });
  vm.lockVault();

  // Old password must fail (attempt 1)
  assert.throws(() => vm.unlockVault({ vaultDir, password: 'StrongMasterPassword!2026', keyfilePath: kfPath }));
  // New password without keyfile must fail (attempt 2 -> sets 1s brute-force cooldown)
  assert.throws(() => vm.unlockVault({ vaultDir, password: 'NewMasterPassword#2026' }), /Anahtar Dosyası/i);
  // Immediate retry during cooldown must be blocked by brute-force protection
  assert.throws(() => vm.unlockVault({ vaultDir, password: 'NewMasterPassword#2026', keyfilePath: kfPath }), /bekleyin/i);
  await new Promise((r) => setTimeout(r, 1150));
  // New password + keyfile must succeed after cooldown
  vm.unlockVault({ vaultDir, password: 'NewMasterPassword#2026', keyfilePath: kfPath });
  assert.strictEqual(vm.readFileText(createdFile.id), secretContent);

  console.log('8) Testing Encrypted Browser Session pack/encrypt/decrypt/unpack round-trip...');
  const srcPart = path.join(tmpRoot, 'part-src');
  const dstPart = path.join(tmpRoot, 'part-dst');
  fs.mkdirSync(path.join(srcPart, 'Local Storage', 'leveldb'), { recursive: true });
  fs.mkdirSync(path.join(srcPart, 'Cache'), { recursive: true });
  fs.writeFileSync(path.join(srcPart, 'Cookies'), Buffer.from('SQLite-Cookies-Data-123'));
  fs.writeFileSync(path.join(srcPart, 'Local Storage', 'leveldb', '000003.log'), Buffer.from('session-token=abc'));
  fs.writeFileSync(path.join(srcPart, 'Cache', 'junk.bin'), Buffer.from('should-be-skipped'));

  const saveRes = await sessionVault.saveSessionFromPartition(vaultDir, vm.dek, vm.header.vaultId, srcPart, null);
  assert.strictEqual(saveRes.ok, true);
  assert.strictEqual(saveRes.fileCount, 2, 'Cache directory should be skipped');

  const restoreRes = sessionVault.restoreSessionToPartition(vaultDir, vm.dek, vm.header.vaultId, dstPart);
  assert.strictEqual(restoreRes.restoredFiles, 2);
  assert.strictEqual(fs.readFileSync(path.join(dstPart, 'Cookies'), 'utf8'), 'SQLite-Cookies-Data-123');
  assert.strictEqual(
    fs.readFileSync(path.join(dstPart, 'Local Storage', 'leveldb', '000003.log'), 'utf8'),
    'session-token=abc'
  );
  assert.strictEqual(fs.existsSync(path.join(dstPart, 'Cache', 'junk.bin')), false);

  console.log('9) Testing RFC 6238 TOTP generator...');
  const totp = ce.generateTOTP('JBSWY3DPEHPK3PXP');
  assert.match(totp.code, /^\d{6}$/, 'TOTP must be 6 digits');

  console.log('10) Testing Decoy Vault (Plausible Deniability) isolation...');
  vm.setupDecoyVault({ decoyPassword: 'DecoyPassword#99', decoyName: 'Market Listesi' });
  vm.lockVault();
  const decoyState = vm.unlockVault({ vaultDir, password: 'DecoyPassword#99', keyfilePath: kfPath });
  assert.strictEqual(decoyState.isDecoy, true, 'Decoy password must open decoy session');
  assert.strictEqual(decoyState.hasDecoy, false, 'Decoy session must not expose hasDecoy');
  assert.strictEqual(decoyState.vaultName, 'Market Listesi');
  vm.lockVault();
  const realAgain = vm.unlockVault({ vaultDir, password: 'NewMasterPassword#2026', keyfilePath: kfPath });
  assert.strictEqual(realAgain.isDecoy, false, 'Master password must open real vault');
  assert.strictEqual(realAgain.hasDecoy, true);

  console.log('11) Testing standalone .kasa encrypted share package round-trip...');
  const hostSrc = path.join(tmpRoot, 'secret-doc.txt');
  const pkgOut = path.join(tmpRoot, 'secret-doc.txt.kasa');
  fs.writeFileSync(hostSrc, 'Gizli sozlesme metni 2026', 'utf8');
  const pkgRes = vm.encryptHostFileToPackage({ sourcePath: hostSrc, destPath: pkgOut, sharePassword: 'SharePass!77' });
  assert.strictEqual(pkgRes.ok, true);
  assert.throws(
    () => vm.importEncryptedPackage({ packagePath: pkgOut, sharePassword: 'WrongSharePass' }),
    /hatalı/i
  );
  const importedNode = vm.importEncryptedPackage({ packagePath: pkgOut, sharePassword: 'SharePass!77', targetFolderId: 'downloads' });
  assert.strictEqual(vm.readFileText(importedNode.id), 'Gizli sozlesme metni 2026');

  console.log('12) Testing 3-Pass Host File Crypto-Shredder...');
  const shredRes = vm.shredHostFiles([hostSrc, pkgOut]);
  assert.strictEqual(shredRes.count, 2);
  assert.strictEqual(fs.existsSync(hostSrc), false);
  assert.strictEqual(fs.existsSync(pkgOut), false);

  console.log('13) Testing Crypto-Shred vault destruction (destroyVault)...');
  assert.throws(
    () => vm.destroyVault({ password: 'WrongPassword!', keyfilePath: kfPath }),
    /doğrulanamadı/i
  );
  assert.strictEqual(fs.existsSync(vaultDir), true, 'Vault dir must remain intact if password wrong');

  const destroyRes = vm.destroyVault({ password: 'NewMasterPassword#2026', keyfilePath: kfPath });
  assert.strictEqual(destroyRes.ok, true);
  assert.strictEqual(vm.unlocked, false);
  assert.strictEqual(fs.existsSync(vaultDir), false, 'Vault dir must be completely shredded and removed');

  fs.rmSync(tmpRoot, { recursive: true, force: true });
  console.log('ALL_TESTS_PASSED');
}

runTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
