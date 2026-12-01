window.KasaOS = window.KasaOS || {};

(function () {
  let mode = 'unlock'; // 'unlock' | 'create' | 'recovery-created'
  let selectedVaultDir = '';
  let selectedVaultInfo = null;
  let keyfilePath = '';
  let useRecoveryUnlock = false;
  let createdResult = null;
  let clockTimer = null;
  let ghostModeChecked = null;

  function calcStrength(pw) {
    let score = 0;
    if (!pw) return { pct: 0, label: 'Boş', color: '#64748b' };
    if (pw.length >= 8) score += 25;
    if (pw.length >= 12) score += 20;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 20;
    if (/\d/.test(pw)) score += 15;
    if (/[^a-zA-Z0-9]/.test(pw)) score += 20;
    if (score < 40) return { pct: Math.max(15, score), label: 'Zayıf', color: '#ef4444' };
    if (score < 70) return { pct: score, label: 'Orta', color: '#f59e0b' };
    return { pct: Math.min(100, score), label: 'Güçlü', color: '#10b981' };
  }

  function updateClock() {
    const tEl = document.getElementById('lock-clock-big');
    const dEl = document.getElementById('lock-date-sub');
    if (!tEl || !dEl) return;
    const now = new Date();
    tEl.textContent = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    dEl.textContent = now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  async function inspectAndSelectDir(dir) {
    selectedVaultDir = dir;
    selectedVaultInfo = await window.kasaAPI.launcher.inspectVault(dir);
    render();
  }

  async function render() {
    const root = document.getElementById('lockscreen');
    if (!root) return;

    const cfg = await window.kasaAPI.launcher.getConfig();
    if (ghostModeChecked === null) {
      ghostModeChecked = Boolean(cfg.ghostMode);
    }
    const recents = cfg.recentVaults || [];
    if (!selectedVaultDir && recents.length > 0 && mode === 'unlock') {
      selectedVaultDir = recents[0].path;
      selectedVaultInfo = await window.kasaAPI.launcher.inspectVault(selectedVaultDir);
    }

    const esc = window.KasaOS.escapeHtml;

    root.innerHTML = `
      <div class="lock-container">
        <div class="lock-hero">
          <div>
            <div class="lock-brand">
              <div class="lock-logo">🔐</div>
              <div>
                <div style="font-size:18px;font-weight:700">KasaOS</div>
                <div style="font-size:12px;color:var(--text-secondary)">Şifreli Sanal Masaüstü</div>
              </div>
            </div>
            <div id="lock-clock-big" class="lock-clock-big">00:00</div>
            <div id="lock-date-sub" class="lock-date-sub">...</div>
          </div>

          <div class="lock-security-pills">
            <div class="sec-pill">🛡️ <span><strong>Scrypt / Argon2id + AES-256-GCM</strong> Kasa</span></div>
            <div class="sec-pill">🙈 <span><strong>Sıfır Açık Veri:</strong> Dizin tamamen şifreli</span></div>
            <div class="sec-pill">🌐 <span><strong>Kalıcı Oturum:</strong> Tarayıcı girişleri korunur</span></div>
            <div class="sec-pill">⚡ <span><strong>Panik Kilit:</strong> Ctrl + Shift + L</span></div>
          </div>
        </div>

        <div class="lock-card" id="lock-card-inner"></div>
      </div>
    `;

    updateClock();
    if (!clockTimer) clockTimer = setInterval(updateClock, 1000);

    const card = document.getElementById('lock-card-inner');

    if (mode === 'recovery-created' && createdResult) {
      card.innerHTML = `
        <h2 style="margin-bottom:8px">✅ Şifreli Kasanız Oluşturuldu!</h2>
        <p style="color:var(--text-secondary);font-size:13px;margin-bottom:14px">
          Depolama Dizini: <code>${esc(createdResult.vaultDir)}</code><br/>
          KDF Algoritması: <strong>${esc(createdResult.kdfAlgorithm.toUpperCase())}</strong>
        </p>

        ${createdResult.keyfilePath ? `
          <div class="form-group">
            <label>2FA Anahtar Dosyası (.kkey) — Güvenli bir yerde (ör. USB) saklayın:</label>
            <div class="recovery-box" style="font-size:12px">${esc(createdResult.keyfilePath)}</div>
          </div>
        ` : ''}

        ${createdResult.recoveryKey ? `
          <div class="form-group">
            <label>Acil Kurtarma Anahtarı (Parolanızı unutursanız sadece bununla açabilirsiniz):</label>
            <div class="recovery-box">${esc(createdResult.recoveryKey)}</div>
            <div style="display:flex;gap:8px;margin-top:8px">
              <button class="btn btn-sm" id="btn-copy-rec">📋 Kopyala</button>
              <button class="btn btn-sm" id="btn-save-rec">💾 Metin Dosyası Olarak Kaydet</button>
            </div>
          </div>
        ` : ''}

        <div style="margin-top:auto;padding-top:16px;display:flex;justify-content:flex-end">
          <button class="btn btn-primary" id="btn-enter-desktop">Masaüstüne Geç →</button>
        </div>
      `;

      document.getElementById('btn-copy-rec')?.addEventListener('click', async () => {
        await window.kasaAPI.clipboard.set(createdResult.recoveryKey, 0);
        window.KasaOS.showToast('Kurtarma anahtarı panoya kopyalandı.', 'success');
      });

      document.getElementById('btn-save-rec')?.addEventListener('click', async () => {
        const savePath = await window.kasaAPI.dialog.saveFile({
          title: 'Kurtarma Anahtarını Kaydet',
          defaultPath: `${createdResult.vaultName}-Kurtarma-Anahtari.txt`
        });
        if (savePath) {
          // Use small hidden text download or advise user; main dialog doesn't expose raw fs write for safety, so offer clipboard + notice
          await window.kasaAPI.clipboard.set(createdResult.recoveryKey, 0);
          window.KasaOS.showToast('Kurtarma anahtarı panoya kopyalandı, güvenli bir nota yapıştırın.', 'info');
        }
      });

      document.getElementById('btn-enter-desktop').onclick = () => {
        const res = createdResult;
        createdResult = null;
        mode = 'unlock';
        window.KasaOS.Boot.enterDesktop(res);
      };
      return;
    }

    const tabsHtml = `
      <div class="lock-tabs">
        <button class="lock-tab ${mode === 'unlock' ? 'active' : ''}" id="tab-unlock">🔓 Kasayı Aç</button>
        <button class="lock-tab ${mode === 'create' ? 'active' : ''}" id="tab-create">✨ Yeni Kasa Oluştur</button>
      </div>
      <div id="lock-err-box" class="lock-error hidden"></div>
    `;

    if (mode === 'unlock') {
      const recentsHtml = recents.length
        ? `<div class="form-group">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <label>Son Kullanılan Kasalar</label>
              <button class="btn btn-sm" id="btn-wipe-recents" style="padding:2px 8px;font-size:11px" title="Başlatıcı geçmiş izini sil">🧹 Geçmişi Temizle</button>
            </div>
            <div class="recent-vaults">
              ${recents
                .map(
                  (r) => `
                  <div class="recent-item ${r.path === selectedVaultDir ? 'selected' : ''}" data-path="${esc(r.path)}">
                    <div style="overflow:hidden">
                      <div style="font-weight:600;font-size:13px">${esc(r.name)}</div>
                      <div style="font-size:11px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.path)}</div>
                    </div>
                    <button class="btn btn-sm remove-recent" data-remove="${esc(r.path)}" title="Listeden Kaldır">✕</button>
                  </div>`
                )
                .join('')}
            </div>
          </div>`
        : '';

      card.innerHTML = `
        ${tabsHtml}
        ${recentsHtml}
        <div class="form-group">
          <label>Kasa Depolama Dizini</label>
          <div class="input-row">
            <input type="text" id="unlock-dir" value="${esc(selectedVaultDir)}" placeholder="Kasa klasörünü seçin..." />
            <button class="btn" id="btn-browse-unlock">📁 Gözat</button>
          </div>
          ${selectedVaultDir && selectedVaultInfo
            ? selectedVaultInfo.isVault
              ? `<span class="badge" style="margin-top:4px;width:fit-content">✓ Şifreli Kasa Doğrulandı (${esc(selectedVaultInfo.kdfAlgorithm.toUpperCase())}${selectedVaultInfo.keyfileRequired ? ' + 2FA Anahtar Dosyası' : ''})</span>`
              : `<span class="badge badge-warn" style="margin-top:4px;width:fit-content">Bu klasörde henüz kasa yok. "Yeni Kasa Oluştur" sekmesini kullanın.</span>`
            : ''}
        </div>

        ${!useRecoveryUnlock ? `
          <div class="form-group">
            <label>Ana Parola</label>
            <div class="input-row">
              <input type="password" id="unlock-pw" placeholder="Kasayı açmak için parolanızı girin..." autofocus />
              <button class="btn" id="btn-toggle-pw" title="Göster/Gizle">👁️</button>
            </div>
          </div>
          ${selectedVaultInfo?.keyfileRequired ? `
            <div class="form-group">
              <label>2FA Anahtar Dosyası (.kkey) — Zorunlu</label>
              <div class="input-row">
                <input type="text" id="unlock-kf" value="${esc(keyfilePath)}" placeholder=".kkey dosyasını seçin..." readonly />
                <button class="btn" id="btn-pick-kf">🗝️ Seç</button>
              </div>
            </div>
          ` : ''}
        ` : `
          <div class="form-group">
            <label>Acil Kurtarma Anahtarı</label>
            <input type="text" id="unlock-recovery" placeholder="XXXXXXXX-XXXXXXXX-..." />
          </div>
        `}

        <div style="margin-bottom:12px">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;color:var(--text-secondary)">
            <input type="checkbox" id="chk-ghost-mode" ${ghostModeChecked ? 'checked' : ''} />
            <span>👻 Hayalet Mod (Bu kasa yolunu ve adını bilgisayara kaydetme)</span>
          </label>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">
          <button class="btn btn-sm" id="btn-switch-recovery">
            ${useRecoveryUnlock ? '← Parola ile Giriş Yap' : '🆘 Kurtarma Anahtarı ile Aç'}
          </button>
          <button class="btn btn-primary" id="btn-do-unlock" style="padding:10px 24px">Kilidi Aç →</button>
        </div>
      `;

      card.querySelectorAll('.recent-item').forEach((item) => {
        item.onclick = (e) => {
          if (e.target.closest('.remove-recent')) return;
          inspectAndSelectDir(item.dataset.path);
        };
      });
      card.querySelectorAll('.remove-recent').forEach((btn) => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          await window.kasaAPI.launcher.removeRecent(btn.dataset.remove);
          if (selectedVaultDir === btn.dataset.remove) {
            selectedVaultDir = '';
            selectedVaultInfo = null;
          }
          render();
        };
      });

      document.getElementById('btn-wipe-recents')?.addEventListener('click', async () => {
        await window.kasaAPI.launcher.wipeTraces();
        selectedVaultDir = '';
        selectedVaultInfo = null;
        render();
      });

      document.getElementById('chk-ghost-mode')?.addEventListener('change', (e) => {
        ghostModeChecked = e.target.checked;
      });

      document.getElementById('btn-browse-unlock').onclick = async () => {
        const dir = await window.kasaAPI.dialog.pickFolder('Açılacak Kasa Klasörünü Seçin');
        if (dir) inspectAndSelectDir(dir);
      };

      document.getElementById('btn-toggle-pw')?.addEventListener('click', () => {
        const inp = document.getElementById('unlock-pw');
        inp.type = inp.type === 'password' ? 'text' : 'password';
      });

      document.getElementById('btn-pick-kf')?.addEventListener('click', async () => {
        const files = await window.kasaAPI.dialog.pickFiles({
          title: '2FA Anahtar Dosyası (.kkey)',
          filters: [{ name: 'KasaOS Keyfile', extensions: ['kkey', '*'] }]
        });
        if (files[0]) {
          keyfilePath = files[0];
          document.getElementById('unlock-kf').value = keyfilePath;
        }
      });

      document.getElementById('btn-switch-recovery').onclick = () => {
        useRecoveryUnlock = !useRecoveryUnlock;
        render();
      };

      const doUnlock = async () => {
        const errBox = document.getElementById('lock-err-box');
        errBox.classList.add('hidden');
        const dir = document.getElementById('unlock-dir').value.trim();
        const btn = document.getElementById('btn-do-unlock');
        btn.disabled = true;
        btn.textContent = 'Kasa Çözülüyor...';
        try {
          const payload = { vaultDir: dir, ghostMode: Boolean(ghostModeChecked) };
          if (useRecoveryUnlock) {
            payload.recoveryKey = document.getElementById('unlock-recovery').value.trim();
          } else {
            payload.password = document.getElementById('unlock-pw').value;
            payload.keyfilePath = keyfilePath || null;
          }
          const state = await window.kasaAPI.vault.unlock(payload);
          window.KasaOS.Boot.enterDesktop(state);
        } catch (err) {
          errBox.textContent = err.message || 'Kasa açılamadı.';
          errBox.classList.remove('hidden');
          btn.disabled = false;
          btn.textContent = 'Kilidi Aç →';
        }
      };

      document.getElementById('btn-do-unlock').onclick = doUnlock;
      document.getElementById('unlock-pw')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doUnlock();
      });
    } else {
      // Create mode
      card.innerHTML = `
        ${tabsHtml}
        <div class="form-group">
          <label>Şifreli Depolama Dizini (Bilgisayarınızda dosyaların tutulacağı klasör)</label>
          <div class="input-row">
            <input type="text" id="create-dir" value="${esc(selectedVaultDir)}" placeholder="Örn: D:\\GizliMasaustum" />
            <button class="btn" id="btn-browse-create">📁 Klasör Seç</button>
          </div>
        </div>

        <div class="form-group">
          <label>Sanal Masaüstü Adı</label>
          <input type="text" id="create-name" value="Kişisel Kasam" placeholder="Örn: İş & Özel Masaüstüm" />
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label>Ana Parola (En az 6 karakter)</label>
            <input type="password" id="create-pw1" placeholder="Güçlü bir parola belirleyin..." />
            <div class="strength-bar"><div id="pw-strength-fill" class="strength-fill"></div></div>
            <span id="pw-strength-label" style="font-size:11px;color:var(--text-secondary)">Parola gücü</span>
          </div>
          <div class="form-group">
            <label>Ana Parola (Tekrar)</label>
            <input type="password" id="create-pw2" placeholder="Parolayı doğrulayın..." />
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px">
            <input type="checkbox" id="chk-recovery" checked />
            <span>Acil Kurtarma Anahtarı Oluştur (Önerilen)</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px">
            <input type="checkbox" id="chk-keyfile" />
            <span>2FA Anahtar Dosyası (.kkey) Kullan — Hem parola hem dosya olmadan açılamaz</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px">
            <input type="checkbox" id="chk-ghost-mode" ${ghostModeChecked ? 'checked' : ''} />
            <span>👻 Hayalet Mod (Kasa yolunu ve adını bilgisayara kaydetme)</span>
          </label>
        </div>

        <div style="display:flex;justify-content:flex-end">
          <button class="btn btn-primary" id="btn-do-create" style="padding:10px 24px">🔐 Şifreli Kasa Oluştur</button>
        </div>
      `;

      document.getElementById('chk-ghost-mode')?.addEventListener('change', (e) => {
        ghostModeChecked = e.target.checked;
      });

      document.getElementById('btn-browse-create').onclick = async () => {
        const dir = await window.kasaAPI.dialog.pickFolder('Kasa Depolama Klasörünü Seçin');
        if (dir) {
          selectedVaultDir = dir;
          document.getElementById('create-dir').value = dir;
        }
      };

      document.getElementById('create-pw1').addEventListener('input', (e) => {
        const st = calcStrength(e.target.value);
        const fill = document.getElementById('pw-strength-fill');
        const lbl = document.getElementById('pw-strength-label');
        fill.style.width = `${st.pct}%`;
        fill.style.background = st.color;
        lbl.textContent = st.label;
      });

      document.getElementById('btn-do-create').onclick = async () => {
        const errBox = document.getElementById('lock-err-box');
        errBox.classList.add('hidden');
        const dir = document.getElementById('create-dir').value.trim();
        const name = document.getElementById('create-name').value.trim() || 'KasaOS Kasam';
        const pw1 = document.getElementById('create-pw1').value;
        const pw2 = document.getElementById('create-pw2').value;
        const useKeyfile = document.getElementById('chk-keyfile').checked;
        const enableRecovery = document.getElementById('chk-recovery').checked;

        if (!dir) {
          errBox.textContent = 'Lütfen depolama dizini seçin.';
          errBox.classList.remove('hidden');
          return;
        }
        if (pw1.length < 6) {
          errBox.textContent = 'Ana parola en az 6 karakter olmalıdır.';
          errBox.classList.remove('hidden');
          return;
        }
        if (pw1 !== pw2) {
          errBox.textContent = 'Parolalar birbiriyle uyuşmuyor.';
          errBox.classList.remove('hidden');
          return;
        }

        let keyfileSavePath = null;
        if (useKeyfile) {
          keyfileSavePath = await window.kasaAPI.dialog.saveFile({
            title: '2FA Anahtar Dosyasını Nereye Kaydetmek İstersiniz?',
            defaultPath: `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.kkey`,
            filters: [{ name: 'KasaOS Keyfile', extensions: ['kkey'] }]
          });
          if (!keyfileSavePath) return;
        }

        const btn = document.getElementById('btn-do-create');
        btn.disabled = true;
        btn.textContent = 'Anahtar Türetiliyor...';
        try {
          const res = await window.kasaAPI.vault.create({
            vaultDir: dir,
            vaultName: name,
            password: pw1,
            useKeyfile,
            keyfileSavePath,
            enableRecovery,
            ghostMode: Boolean(ghostModeChecked)
          });
          createdResult = res;
          mode = 'recovery-created';
          render();
        } catch (err) {
          errBox.textContent = err.message || 'Kasa oluşturulamadı.';
          errBox.classList.remove('hidden');
          btn.disabled = false;
          btn.textContent = '🔐 Şifreli Kasa Oluştur';
        }
      };
    }

    document.getElementById('tab-unlock')?.addEventListener('click', () => {
      mode = 'unlock';
      render();
    });
    document.getElementById('tab-create')?.addEventListener('click', () => {
      mode = 'create';
      render();
    });
  }

  function show() {
    document.getElementById('lockscreen').classList.remove('hidden');
    document.getElementById('desktop-shell').classList.add('hidden');
    render();
  }

  function hide() {
    document.getElementById('lockscreen').classList.add('hidden');
    document.getElementById('desktop-shell').classList.remove('hidden');
  }

  window.KasaOS.LockScreen = { show, hide, render };
})();
