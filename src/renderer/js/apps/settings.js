(function () {
  window.KasaOS.registerAppRenderer('settings', async (container) => {
    const esc = window.KasaOS.escapeHtml;
    const State = window.KasaOS.State;
    const v = State.vault;
    const s = v.settings || {};
    const cfg = await window.kasaAPI.launcher.getConfig();

    container.innerHTML = `
      <div class="app-root">
        <div class="app-main" style="display:flex;flex-direction:column;gap:16px">
          <div class="card-box">
            <h3>🎨 Görünüm & Kişiselleştirme</h3>
            <div class="grid-3" style="margin-top:12px">
              <div class="form-group">
                <label>Tema</label>
                <select id="set-theme">
                  <option value="midnight" ${s.theme === 'midnight' ? 'selected' : ''}>Gece Mavisi</option>
                  <option value="obsidian" ${s.theme === 'obsidian' ? 'selected' : ''}>Saf Karanlık</option>
                  <option value="emerald" ${s.theme === 'emerald' ? 'selected' : ''}>Zümrüt Kasa</option>
                  <option value="sunset" ${s.theme === 'sunset' ? 'selected' : ''}>Gün Batımı</option>
                </select>
              </div>
              <div class="form-group">
                <label>Duvar Kağıdı</label>
                <select id="set-wp">
                  <option value="aurora" ${s.wallpaper === 'aurora' ? 'selected' : ''}>Aurora</option>
                  <option value="cyber" ${s.wallpaper === 'cyber' ? 'selected' : ''}>Siber Neon</option>
                  <option value="forest" ${s.wallpaper === 'forest' ? 'selected' : ''}>Zümrüt Orman</option>
                  <option value="nebula" ${s.wallpaper === 'nebula' ? 'selected' : ''}>Nebula</option>
                  <option value="minimal" ${s.wallpaper === 'minimal' ? 'selected' : ''}>Minimal</option>
                </select>
              </div>
              <div class="form-group">
                <label>Vurgu Rengi</label>
                <input type="color" id="set-accent" value="${esc(s.accentColor || '#10b981')}" style="height:36px;width:100%" />
              </div>
            </div>
            <div style="display:flex;gap:16px;flex-wrap:wrap">
              <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="set-blur" ${s.blurEnabled !== false ? 'checked' : ''} /> Cam Bulanıklığı (Acrylic)</label>
              <button class="btn btn-sm" id="set-clear-custom-wp">Varsayılan Duvar Kağıdına Dön</button>
            </div>
          </div>

          <div class="card-box">
            <h3>🛡️ Güvenlik, Gizlilik & Hayalet Mod</h3>
            <div class="grid-2" style="margin-top:12px">
              <div class="form-group">
                <label>Hareketsizlik Sonrası Otomatik Kilitleme (Dakika, 0 = Kapalı)</label>
                <input type="number" id="set-autolock" min="0" max="240" value="${Number(s.autoLockMinutes ?? 10)}" />
              </div>
              <div style="display:flex;flex-direction:column;gap:8px;justify-content:center">
                <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="set-contentprot" ${s.contentProtection !== false ? 'checked' : ''} /> Ekran Görüntüsü / Kayıt Koruması (SetContentProtection)</label>
                <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="set-clipwipe" ${s.clearClipboardOnLock !== false ? 'checked' : ''} /> Kilitlenince Panoyu Temizle</label>
                <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="set-clipmon" ${s.clipboardMonitor !== false ? 'checked' : ''} /> Şifreli Pano Geçmişini Kaydet</label>
                <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="set-hiddenfolder" ${s.hideVaultFolder ? 'checked' : ''} /> Windows'ta Kasa Klasörünü Gizli Yap (+H +S)</label>
                <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="set-ghostmode" ${cfg.ghostMode ? 'checked' : ''} /> 👻 Hayalet Mod (Kasa yolunu başlatıcıya kaydetme)</label>
              </div>
            </div>
            <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">
              <button class="btn btn-primary btn-sm" id="set-save-sec">💾 Ayarları Uygula</button>
              <button class="btn btn-sm" id="set-wipe-launcher">🧹 Başlatıcı Geçmişini (%APPDATA%) Şimdi Sil</button>
            </div>
          </div>

          <div class="card-box">
            <h3>🔑 Parola, Kurtarma & Bütünlük Denetimi</h3>
            <div class="grid-2" style="margin-top:12px">
              <div>
                <div class="form-group"><label>Mevcut Parola</label><input type="password" id="cp-old" /></div>
                <div class="form-group"><label>Yeni Parola (En az 6 karakter)</label><input type="password" id="cp-new" /></div>
                <button class="btn btn-sm btn-primary" id="cp-submit">Parolayı Değiştir</button>
              </div>
              <div style="display:flex;flex-direction:column;gap:8px">
                <button class="btn btn-sm" id="set-regen-rec">🆘 Yeni Kurtarma Anahtarı Oluştur</button>
                <button class="btn btn-sm" id="set-audit">🔍 Kasa GCM Bütünlük Denetimi Yap</button>
                <button class="btn btn-sm" id="set-backup">💾 Şifreli Kasayı Yedekle (USB/Klasör)</button>
                <button class="btn btn-danger btn-sm" id="set-clear-sess">🌐 Kayıtlı Tarayıcı Oturumunu Sıfırla</button>
              </div>
            </div>
            <div id="set-audit-out" class="hidden" style="margin-top:12px"></div>
          </div>

          ${!v.isDecoy ? `
          <div class="card-box">
            <h3>🎭 Tuzak Parola (Sahte Kasa — Plausible Deniability)</h3>
            <p style="font-size:12.5px;color:var(--text-secondary);margin-top:6px;line-height:1.5">
              Kilit ekranına <strong>asıl parolanızı</strong> girdiğinizde gerçek kasanız açılır; baskı altında <strong>tuzak parolanızı</strong> girdiğinizde içinde yalnızca sıradan notlar bulunan sahte bir masaüstü açılır ve gerçek kasanız gizli kalır.
            </p>
            <div style="margin-top:8px;font-size:12.5px">Durum: <strong>${v.hasDecoy ? '✅ Tuzak Kasa Aktif' : '⚪ Tanımlı Değil'}</strong></div>
            <div class="grid-2" style="margin-top:10px">
              <div class="form-group"><label>Sahte Kasa Adı</label><input id="decoy-name" value="Günlük Notlar" /></div>
              <div class="form-group"><label>Tuzak Parola (En az 6 karakter, ana paroladan farklı)</label><input type="password" id="decoy-pw" /></div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn btn-primary btn-sm" id="set-save-decoy">🎭 Tuzak Kasayı Oluştur / Güncelle</button>
              ${v.hasDecoy ? '<button class="btn btn-danger btn-sm" id="set-del-decoy">🗑️ Tuzak Kasayı Kaldır</button>' : ''}
            </div>
          </div>` : ''}

          <div class="card-box" style="border-color:rgba(239,68,68,0.55);background:rgba(239,68,68,0.07)">
            <h3 style="color:#fca5a5">🔥 Tehlikeli Bölge — Kasayı İz Bırakmadan İmha Et</h3>
            <p style="font-size:12.5px;color:var(--text-secondary);margin-top:6px;line-height:1.5">
              Bu işlem <code>${esc(v.vaultDir)}</code> içindeki anahtar başlığını, tüm şifreli dosyaları, izole uygulamaları, tarayıcı oturumunu ve
              <code>%APPDATA%</code> başlatıcı izini <strong>Geri Dönüşüm Kutusu'na atmadan</strong> rastgele veriyle üzerine yazarak kalıcı olarak yok eder.<br/>
              <strong>KasaOS programı silinmez;</strong> daha sonra istediğiniz zaman yeni bir kasa oluşturabilirsiniz.
            </p>
            <div class="input-row" style="margin-top:12px">
              <input type="password" id="destroy-pw" placeholder="Onaylamak için ana parolanızı girin..." />
              <button class="btn btn-danger" id="btn-destroy-vault">🔥 Kasayı Kalıcı Olarak İmha Et</button>
            </div>
          </div>

          <div class="card-box">
            <h3>ℹ️ Hakkında</h3>
            <p style="font-size:13px;color:var(--text-secondary);margin-top:8px;line-height:1.7">
              <strong>KasaOS v2.0.0</strong> — Şifreli Sanal Masaüstü (Argon2id + AES-256-GCM)<br/>
              <strong>Geliştirici:</strong> Erol Dizdar<br/>
              <strong>Web:</strong> <a href="https://www.eroldizdar.tr" target="_blank" rel="noopener" style="color:var(--accent)">https://www.eroldizdar.tr</a><br/>
              <strong>GitHub:</strong> <a href="https://github.com/edizdar/KasaOS" target="_blank" rel="noopener" style="color:var(--accent)">https://github.com/edizdar/KasaOS</a>
            </p>
          </div>
        </div>
      </div>`;

    container.querySelector('#set-clear-custom-wp').onclick = async () => {
      const next = { ...State.vault.settings, customWallpaperFileId: null };
      await State.saveSection('settings', next);
      window.KasaOS.Desktop.applyThemeAndWallpaper();
      window.KasaOS.showToast('Varsayılan duvar kağıdına dönüldü.', 'info');
    };

    container.querySelector('#set-save-sec').onclick = async () => {
      const next = {
        ...State.vault.settings,
        theme: container.querySelector('#set-theme').value,
        wallpaper: container.querySelector('#set-wp').value,
        accentColor: container.querySelector('#set-accent').value,
        blurEnabled: container.querySelector('#set-blur').checked,
        autoLockMinutes: Number(container.querySelector('#set-autolock').value || 0),
        contentProtection: container.querySelector('#set-contentprot').checked,
        clearClipboardOnLock: container.querySelector('#set-clipwipe').checked,
        clipboardMonitor: container.querySelector('#set-clipmon').checked,
        hideVaultFolder: container.querySelector('#set-hiddenfolder').checked
      };
      const ghostEnabled = container.querySelector('#set-ghostmode').checked;
      await window.kasaAPI.launcher.setGhostMode(ghostEnabled);
      await State.saveSection('settings', next);
      await window.kasaAPI.vault.setHiddenFolder(next.hideVaultFolder);
      window.KasaOS.Desktop.applyThemeAndWallpaper();
      window.KasaOS.showToast('Ayarlar şifreli kasaya kaydedildi.', 'success');
    };

    container.querySelector('#set-wipe-launcher').onclick = async () => {
      await window.kasaAPI.launcher.wipeTraces();
      window.KasaOS.showToast('Başlatıcı geçmişi (%APPDATA%\\KasaOS-Launcher) parçalanarak silindi.', 'success');
    };

    container.querySelector('#cp-submit').onclick = async () => {
      const currentPassword = container.querySelector('#cp-old').value;
      const newPassword = container.querySelector('#cp-new').value;
      try {
        let currentKeyfilePath = null;
        if (State.vault.keyfileRequired) {
          const files = await window.kasaAPI.dialog.pickFiles({ title: 'Mevcut 2FA Anahtar Dosyanızı (.kkey) Seçin' });
          currentKeyfilePath = files[0] || null;
        }
        await window.kasaAPI.vault.changePassword({ currentPassword, newPassword, currentKeyfilePath });
        container.querySelector('#cp-old').value = '';
        container.querySelector('#cp-new').value = '';
        window.KasaOS.showToast('Ana parola başarıyla değiştirildi!', 'success');
      } catch (err) {
        window.KasaOS.showToast(err.message, 'error');
      }
    };

    container.querySelector('#set-regen-rec').onclick = async () => {
      const res = await window.kasaAPI.vault.regenerateRecovery();
      const box = container.querySelector('#set-audit-out');
      box.classList.remove('hidden');
      box.innerHTML = `<div class="recovery-box">Yeni Kurtarma Anahtarı (Eski anahtar geçersizdir):<br/><strong>${esc(res.recoveryKey)}</strong></div>`;
    };

    container.querySelector('#set-audit').onclick = async () => {
      const box = container.querySelector('#set-audit-out');
      box.classList.remove('hidden');
      box.innerHTML = 'AES-256-GCM etiketleri doğrulanıyor...';
      const rep = await window.kasaAPI.vault.audit();
      box.innerHTML = `
        <div class="card-box" style="border-color:${rep.ok ? 'var(--accent)' : 'var(--danger)'}">
          <strong>${rep.ok ? '✅ Tüm Şifreli Dosyalar Bütün ve Sağlam' : '⚠️ Bütünlük Sorunu Tespit Edildi'}</strong><br/>
          Doğrulanan: ${rep.verified} / ${rep.totalFiles} · Bozuk: ${rep.corrupted.length} · Eksik: ${rep.missing.length} · Sahipsiz Blob: ${rep.orphaned.length} · Toplam Şifreli Boyut: ${window.KasaOS.formatBytes(rep.totalEncryptedBytes)}
        </div>`;
    };

    container.querySelector('#set-backup').onclick = async () => {
      const dir = await window.kasaAPI.dialog.pickFolder('Şifreli Yedeğin Kopyalanacağı Klasör');
      if (!dir) return;
      await window.kasaAPI.vault.exportBackup(dir);
      window.KasaOS.showToast(`Şifreli kasa yedeği kopyalandı: ${dir}`, 'success');
    };

    container.querySelector('#set-clear-sess').onclick = async () => {
      if (confirm('Kayıtlı tarayıcı çerezleri ve oturumları tamamen silinsin mi?')) {
        await window.kasaAPI.browser.clearSession();
        window.KasaOS.showToast('Kayıtlı tarayıcı oturumu sıfırlandı.', 'info');
      }
    };

    const saveDecoyBtn = container.querySelector('#set-save-decoy');
    if (saveDecoyBtn) {
      saveDecoyBtn.onclick = async () => {
        const decoyPassword = container.querySelector('#decoy-pw').value;
        const decoyName = container.querySelector('#decoy-name').value.trim() || 'Günlük Notlar';
        if (decoyPassword.length < 6) {
          return window.KasaOS.showToast('Tuzak parola en az 6 karakter olmalıdır.', 'warn');
        }
        try {
          await window.kasaAPI.vault.setupDecoy({ decoyPassword, decoyName });
          State.vault.hasDecoy = true;
          container.querySelector('#decoy-pw').value = '';
          window.KasaOS.showToast('Tuzak kasa başarıyla oluşturuldu! Kilit ekranında tuzak parolayı girerek test edebilirsiniz.', 'success');
        } catch (err) {
          window.KasaOS.showToast(err.message, 'error');
        }
      };
    }

    const delDecoyBtn = container.querySelector('#set-del-decoy');
    if (delDecoyBtn) {
      delDecoyBtn.onclick = async () => {
        if (!confirm('Tuzak kasa kalıcı olarak kaldırılsın mı?')) return;
        await window.kasaAPI.vault.removeDecoy();
        State.vault.hasDecoy = false;
        window.KasaOS.showToast('Tuzak kasa kaldırıldı.', 'info');
      };
    }

    container.querySelector('#btn-destroy-vault').onclick = async () => {
      const pw = container.querySelector('#destroy-pw').value;
      if (!pw) {
        return window.KasaOS.showToast('İmha işlemi için ana parolanızı girmelisiniz.', 'warn');
      }
      if (!confirm(`DİKKAT! "${v.vaultName}" (${v.vaultDir}) kasası ve içindeki TÜM veriler geri döndürülemez şekilde parçalanıp imha edilecek. Devam edilsin mi?`)) {
        return;
      }
      try {
        let kf = null;
        if (State.vault.keyfileRequired) {
          const files = await window.kasaAPI.dialog.pickFiles({ title: 'Onay İçin 2FA Anahtar Dosyanızı (.kkey) Seçin' });
          kf = files[0] || null;
        }
        await window.kasaAPI.vault.destroy({ password: pw, keyfilePath: kf });
        window.KasaOS.showToast('Kasa ve başlatıcı izleri kalıcı olarak imha edildi.', 'info');
      } catch (err) {
        window.KasaOS.showToast(err.message, 'error');
      }
    };
  });
})();
