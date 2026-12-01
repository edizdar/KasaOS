(function () {
  window.KasaOS.registerAppRenderer('privacy', (container) => {
    const esc = window.KasaOS.escapeHtml;
    let activeTab = 'exif';
    let exifImgData = null; // { name, origSize, cleanBase64, cleanSize, width, height }
    let wmSourceImg = null; // { img, name }

    container.innerHTML = `
      <div class="app-root">
        <div class="app-toolbar" style="gap:6px;flex-wrap:wrap">
          <button class="btn btn-sm btn-primary" data-ptab="exif">🧼 EXIF/GPS Temizle</button>
          <button class="btn btn-sm" data-ptab="watermark">🪪 Belge Filigranı</button>
          <button class="btn btn-sm" data-ptab="share">📦 Şifreli Paket (.kasa)</button>
          <button class="btn btn-sm" data-ptab="shred">🔥 Dosya Öğütücü</button>
          <span class="badge" style="margin-left:auto">%100 Çevrimdışı • Sıfır Bulut</span>
        </div>
        <div class="app-main" id="priv-body" style="overflow-y:auto"></div>
      </div>
    `;

    const body = container.querySelector('#priv-body');
    const tabBtns = container.querySelectorAll('[data-ptab]');

    function setTab(t) {
      activeTab = t;
      tabBtns.forEach((b) => {
        b.classList.toggle('btn-primary', b.dataset.ptab === t);
      });
      render();
    }
    tabBtns.forEach((b) => (b.onclick = () => setTab(b.dataset.ptab)));

    function renderExif() {
      body.innerHTML = `
        <div class="card-box" style="display:flex;flex-direction:column;gap:12px">
          <h3>🧼 Fotoğraf EXIF, GPS Konum ve Kamera Bilgisi Temizleyici</h3>
          <p style="font-size:12.5px;color:var(--text-secondary);line-height:1.5">
            Telefon ve kameraların fotoğraflara gizlediği <strong>GPS koordinatları, çekim tarihi, cihaz modeli ve seri numarası</strong>
            gibi tüm EXIF meta verilerini tamamen çevrimdışı olarak siler.
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <label class="btn btn-primary btn-sm" style="cursor:pointer">
              🖼️ Fotoğraf Seç (JPG / PNG / WebP)
              <input type="file" id="exif-file" accept="image/jpeg,image/png,image/webp" style="display:none" />
            </label>
          </div>
          <div id="exif-result"></div>
        </div>
      `;

      const inp = body.querySelector('#exif-file');
      const resEl = body.querySelector('#exif-result');

      function drawExifResult() {
        if (!exifImgData) return;
        const saved = Math.max(0, exifImgData.origSize - exifImgData.cleanSize);
        resEl.innerHTML = `
          <div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap;margin-top:8px">
            <img src="data:image/jpeg;base64,${exifImgData.cleanBase64}" style="max-width:220px;max-height:180px;border-radius:8px;border:1px solid var(--border)" />
            <div style="display:flex;flex-direction:column;gap:8px;flex:1">
              <div class="badge" style="align-self:flex-start;background:rgba(16,185,129,0.16);color:#6ee7b7">✅ Tüm EXIF / GPS verileri temizlendi</div>
              <div style="font-size:12.5px;color:var(--text-secondary)">
                <strong>Dosya:</strong> ${esc(exifImgData.name)}<br/>
                <strong>Çözünürlük:</strong> ${exifImgData.width} × ${exifImgData.height}<br/>
                <strong>Orijinal:</strong> ${window.KasaOS.formatBytes(exifImgData.origSize)} →
                <strong>Temiz:</strong> ${window.KasaOS.formatBytes(exifImgData.cleanSize)}
                ${saved > 0 ? `(${window.KasaOS.formatBytes(saved)} metadata temizlendi)` : ''}
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-primary btn-sm" id="exif-save-vault">🔐 Şifreli Kasaya (/Resimler) Kaydet</button>
                <button class="btn btn-sm" id="exif-download">💾 Temiz Fotoğrafı İndir</button>
              </div>
            </div>
          </div>`;

        resEl.querySelector('#exif-save-vault').onclick = async () => {
          const cleanName = exifImgData.name.replace(/\.[^.]+$/, '') + '_temiz.jpg';
          await window.kasaAPI.vfs.createFileBase64('pictures', cleanName, exifImgData.cleanBase64, 'image/jpeg');
          window.KasaOS.State.emit('vfs:changed');
          window.KasaOS.showToast(`${cleanName} şifreli kasaya kaydedildi.`, 'success');
        };
        resEl.querySelector('#exif-download').onclick = () => {
          const a = document.createElement('a');
          a.href = 'data:image/jpeg;base64,' + exifImgData.cleanBase64;
          a.download = exifImgData.name.replace(/\.[^.]+$/, '') + '_temiz.jpg';
          a.click();
        };
      }

      inp.onchange = () => {
        const f = inp.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
            const b64 = dataUrl.split(',')[1];
            exifImgData = {
              name: f.name,
              origSize: f.size,
              cleanBase64: b64,
              cleanSize: Math.floor((b64.length * 3) / 4),
              width: img.naturalWidth,
              height: img.naturalHeight
            };
            drawExifResult();
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(f);
      };
      drawExifResult();
    }

    function renderWatermark() {
      const today = new Date().toLocaleDateString('tr-TR');
      body.innerHTML = `
        <div class="card-box" style="display:flex;flex-direction:column;gap:12px">
          <h3>🪪 Kimlik / Belge Güvenlik Filigranı (Watermark)</h3>
          <p style="font-size:12.5px;color:var(--text-secondary)">
            Kimlik fotokopisi, tapu, fatura veya sözleşme görsellerine internete yüklemeden çapraz koruma yazısı basın.
          </p>
          <div class="grid-2">
            <div class="form-group">
              <label>Filigran Metni</label>
              <input id="wm-text" value="SADECE BANKA İŞLEMİ İÇİNDİR — ${today}" />
            </div>
            <div class="form-group">
              <label>Opaklık (%15–%60)</label>
              <input id="wm-opacity" type="range" min="15" max="60" value="32" />
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <label class="btn btn-primary btn-sm" style="cursor:pointer">
              📄 Belge / Kimlik Görseli Seç
              <input type="file" id="wm-file" accept="image/*" style="display:none" />
            </label>
            <button class="btn btn-sm" id="wm-save-vault" disabled>🔐 Kasaya (/Belgeler) Kaydet</button>
            <button class="btn btn-sm" id="wm-download" disabled>💾 Dışa İndir</button>
          </div>
          <canvas id="wm-canvas" style="max-width:100%;max-height:360px;border:1px solid var(--border);border-radius:8px;background:#090d16;display:none"></canvas>
        </div>
      `;

      const txtEl = body.querySelector('#wm-text');
      const opEl = body.querySelector('#wm-opacity');
      const fileEl = body.querySelector('#wm-file');
      const canvas = body.querySelector('#wm-canvas');
      const saveBtn = body.querySelector('#wm-save-vault');
      const dlBtn = body.querySelector('#wm-download');

      function drawWm() {
        if (!wmSourceImg) return;
        const { img } = wmSourceImg;
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.style.display = 'block';
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        const label = txtEl.value.trim() || 'KORUMALI BELGE';
        const alpha = Number(opEl.value) / 100;
        const fontSize = Math.max(18, Math.round(canvas.width / 26));
        ctx.save();
        ctx.font = `700 ${fontSize}px "Segoe UI", sans-serif`;
        ctx.fillStyle = `rgba(220, 38, 38, ${alpha})`;
        ctx.textAlign = 'center';
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(-Math.PI / 6);
        const stepY = fontSize * 4.2;
        const stepX = Math.max(ctx.measureText(label).width + 90, canvas.width * 0.65);
        for (let y = -canvas.height; y <= canvas.height; y += stepY) {
          for (let x = -canvas.width; x <= canvas.width; x += stepX) {
            ctx.fillText(label, x, y);
          }
        }
        ctx.restore();
        saveBtn.disabled = false;
        dlBtn.disabled = false;
      }

      fileEl.onchange = () => {
        const f = fileEl.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            wmSourceImg = { img, name: f.name };
            drawWm();
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(f);
      };
      txtEl.oninput = drawWm;
      opEl.oninput = drawWm;

      saveBtn.onclick = async () => {
        if (!wmSourceImg) return;
        const b64 = canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
        const outName = wmSourceImg.name.replace(/\.[^.]+$/, '') + '_filigranli.jpg';
        await window.kasaAPI.vfs.createFileBase64('documents', outName, b64, 'image/jpeg');
        window.KasaOS.State.emit('vfs:changed');
        window.KasaOS.showToast(`${outName} şifreli /Belgeler klasörüne kaydedildi.`, 'success');
      };
      dlBtn.onclick = () => {
        if (!wmSourceImg) return;
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/jpeg', 0.92);
        a.download = wmSourceImg.name.replace(/\.[^.]+$/, '') + '_filigranli.jpg';
        a.click();
      };
      drawWm();
    }

    function renderShare() {
      body.innerHTML = `
        <div class="grid-2">
          <div class="card-box" style="display:flex;flex-direction:column;gap:10px">
            <h3>📤 Şifreli Paylaşım Paketi (.kasa) Oluştur</h3>
            <p style="font-size:12px;color:var(--text-secondary)">
              Bilgisayarınızdaki herhangi bir dosyayı <strong>Argon2id + AES-256-GCM</strong> ile tek bir <code>.kasa</code> dosyasına şifreleyip WhatsApp, e-posta veya USB ile güvenle gönderin.
            </p>
            <div class="form-group">
              <label>Paylaşım Parolası (En az 6 karakter)</label>
              <input type="password" id="pkg-enc-pw" placeholder="Alıcıya vereceğiniz parola..." />
            </div>
            <button class="btn btn-primary btn-sm" id="pkg-enc-btn">🔐 Dosya Seç & .kasa Paketi Üret</button>
          </div>

          <div class="card-box" style="display:flex;flex-direction:column;gap:10px">
            <h3>📥 Gelen .kasa Paketini Çöz & Kasaya Al</h3>
            <p style="font-size:12px;color:var(--text-secondary)">
              Size gönderilen şifreli bir <code>.kasa</code> dosyasını doğrudan KasaOS içindeki şifreli <code>/İndirilenler</code> klasörüne çözer.
            </p>
            <div class="form-group">
              <label>Paket Parolası</label>
              <input type="password" id="pkg-dec-pw" placeholder="Gönderenin verdiği parola..." />
            </div>
            <button class="btn btn-primary btn-sm" id="pkg-dec-btn">🔓 .kasa Dosyası Seç & Kasaya Çöz</button>
          </div>
        </div>
      `;

      body.querySelector('#pkg-enc-btn').onclick = async () => {
        const pw = body.querySelector('#pkg-enc-pw').value;
        if (pw.length < 6) return window.KasaOS.showToast('Parola en az 6 karakter olmalı.', 'warning');
        const files = await window.kasaAPI.dialog.pickFiles({ title: 'Şifrelenecek Dosyayı Seç' });
        if (!files || !files.length) return;
        const src = files[0];
        const base = src.split(/[\\/]/).pop();
        const dest = await window.kasaAPI.dialog.saveFile({ title: 'Şifreli .kasa Paketini Kaydet', defaultPath: `${base}.kasa` });
        if (!dest) return;
        try {
          const r = await window.kasaAPI.pkg.encryptHostFile({ sourcePath: src, destPath: dest, sharePassword: pw });
          body.querySelector('#pkg-enc-pw').value = '';
          window.KasaOS.showToast(`Şifreli paket oluşturuldu (${window.KasaOS.formatBytes(r.size)}).`, 'success');
        } catch (err) {
          window.KasaOS.showToast(err.message, 'error');
        }
      };

      body.querySelector('#pkg-dec-btn').onclick = async () => {
        const pw = body.querySelector('#pkg-dec-pw').value;
        if (!pw) return window.KasaOS.showToast('Paket parolasını girin.', 'warning');
        const files = await window.kasaAPI.dialog.pickFiles({ title: 'Çözülecek .kasa Paketini Seç' });
        if (!files || !files.length) return;
        try {
          const node = await window.kasaAPI.pkg.decryptToVault({ packagePath: files[0], sharePassword: pw, targetFolderId: 'downloads' });
          body.querySelector('#pkg-dec-pw').value = '';
          window.KasaOS.State.emit('vfs:changed');
          window.KasaOS.showToast(`"${node.name}" şifreli /İndirilenler klasörüne çözüldü!`, 'success');
        } catch (err) {
          window.KasaOS.showToast(err.message, 'error');
        }
      };
    }

    function renderShred() {
      body.innerHTML = `
        <div class="card-box" style="border-color:rgba(239,68,68,0.5);background:rgba(239,68,68,0.06);display:flex;flex-direction:column;gap:12px">
          <h3 style="color:#fca5a5">🔥 3 Geçişli Güvenli Dosya Öğütücü (Crypto-Shredder)</h3>
          <p style="font-size:12.5px;color:var(--text-secondary);line-height:1.5">
            Ana Windows diskinizde kalan hassas dosyaları (ör. kimlik taraması, sözleşme, dekont) Geri Dönüşüm Kutusu'na atmadan
            <strong>3 kez kriptografik rastgele veriyle üzerine yazarak</strong> veri kurtarma yazılımlarıyla geri getirilemez biçimde yok eder.
          </p>
          <button class="btn btn-danger" id="shred-pick" style="align-self:flex-start">🔥 Kalıcı Olarak Öğütülecek Dosyaları Seç</button>
          <div id="shred-out" style="font-size:12.5px;color:var(--text-secondary)"></div>
        </div>
      `;

      body.querySelector('#shred-pick').onclick = async () => {
        const files = await window.kasaAPI.dialog.pickFiles({ title: 'KALICI OLARAK YOK EDİLECEK DOSYALARI SEÇ' });
        if (!files || !files.length) return;
        const ok = confirm(`DİKKAT: Seçilen ${files.length} dosya 3 geçişli rastgele veriyle ezilerek KALICI OLARAK yok edilecek ve geri getirilemeyecek!\n\nOnaylıyor musunuz?`);
        if (!ok) return;
        try {
          const res = await window.kasaAPI.security.shredHostFiles(files);
          body.querySelector('#shred-out').innerHTML = `<span style="color:#6ee7b7">✅ ${res.count} dosya kalıcı olarak öğütüldü: ${esc(res.files.join(', '))}</span>`;
          window.KasaOS.showToast(`${res.count} dosya iz bırakmadan yok edildi.`, 'success');
        } catch (err) {
          window.KasaOS.showToast(err.message, 'error');
        }
      };
    }

    function render() {
      if (activeTab === 'exif') renderExif();
      else if (activeTab === 'watermark') renderWatermark();
      else if (activeTab === 'share') renderShare();
      else renderShred();
    }

    render();
  });
})();
