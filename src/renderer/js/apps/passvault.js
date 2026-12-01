(function () {
  window.KasaOS.registerAppRenderer('passvault', (container, win) => {
    const esc = window.KasaOS.escapeHtml;
    const State = window.KasaOS.State;
    let selectedId = null;
    let totpTimer = null;

    function generateStrongPassword(len = 18) {
      const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_=+';
      const arr = new Uint32Array(len);
      crypto.getRandomValues(arr);
      return Array.from(arr, (n) => chars[n % chars.length]).join('');
    }

    container.innerHTML = `
      <div class="app-root">
        <div class="app-toolbar">
          <button class="btn btn-primary btn-sm" id="pv-add">+ Yeni Kayıt</button>
          <label class="btn btn-sm" style="cursor:pointer" title="Chrome / Edge / Bitwarden CSV içe aktar">
            📥 CSV İçe Aktar
            <input type="file" id="pv-csv-in" accept=".csv,text/csv" style="display:none" />
          </label>
          <button class="btn btn-sm" id="pv-health" title="Zayıf ve tekrar eden parolaları denetle">🛡️ Sağlık Denetimi</button>
          <input type="text" id="pv-search" style="flex:1" placeholder="Site, kullanıcı adı veya notlarda ara..." />
          <span class="badge">AES-256-GCM + TOTP 2FA</span>
        </div>
        <div class="app-split" style="flex:1">
          <aside class="app-sidebar" id="pv-list" style="width:260px"></aside>
          <div class="app-main" id="pv-detail"></div>
        </div>
      </div>
    `;

    const listEl = container.querySelector('#pv-list');
    const detailEl = container.querySelector('#pv-detail');
    const searchEl = container.querySelector('#pv-search');

    async function refreshTotpDisplay() {
      const box = detailEl.querySelector('#pv-totp-live');
      const items = State.vault.passwords || [];
      const item = items.find((x) => x.id === selectedId);
      if (!box || !item || !item.totpSecret) return;
      try {
        const res = await window.kasaAPI.crypto.totp(item.totpSecret);
        box.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);padding:10px 14px;border-radius:10px">
            <div>
              <div style="font-size:11px;color:var(--text-secondary)">2FA Doğrulama Kodu (${res.remaining} sn)</div>
              <div style="font-size:24px;font-weight:700;letter-spacing:3px;font-family:var(--font-mono);color:#6ee7b7">${esc(res.code)}</div>
            </div>
            <button class="btn btn-sm" id="pv-copy-totp">📋 Kopyala</button>
          </div>`;
        box.querySelector('#pv-copy-totp').onclick = () => {
          window.kasaAPI.clipboard.set(res.code, 20);
          window.KasaOS.showToast('2FA kodu kopyalandı (20 sn sonra panodan silinir).', 'success');
        };
      } catch {}
    }

    function renderList() {
      const q = searchEl.value.trim().toLowerCase();
      const items = (State.vault.passwords || []).filter(
        (p) => !q || (p.title || '').toLowerCase().includes(q) || (p.username || '').toLowerCase().includes(q) || (p.url || '').toLowerCase().includes(q)
      );
      listEl.innerHTML = items.length
        ? items
            .map(
              (p) => `
          <button class="sidebar-btn${p.id === selectedId ? ' active' : ''}" data-id="${p.id}" style="flex-direction:column;align-items:flex-start;gap:2px">
            <span style="font-weight:600;color:var(--text-primary)">🔑 ${esc(p.title)}</span>
            <span style="font-size:11px;color:var(--text-muted)">${esc(p.username || p.url || '')}</span>
          </button>`
            )
            .join('')
        : '<div style="padding:12px;color:var(--text-secondary);font-size:12px">Henüz kayıt yok. "+ Yeni Kayıt" ekleyin.</div>';

      listEl.querySelectorAll('.sidebar-btn').forEach((b) => {
        b.onclick = () => { selectedId = b.dataset.id; renderList(); renderDetail(); };
      });
    }

    function renderDetail(editMode = false) {
      const items = State.vault.passwords || [];
      const item = items.find((x) => x.id === selectedId);
      if (!item) {
        detailEl.innerHTML = `<div style="color:var(--text-secondary);padding:20px">Görüntülemek veya düzenlemek için soldan bir kayıt seçin ya da yeni kayıt ekleyin.</div>`;
        return;
      }

      if (editMode) {
        detailEl.innerHTML = `
          <div class="card-box" style="display:flex;flex-direction:column;gap:12px">
            <h3>Kaydı Düzenle</h3>
            <div class="form-group"><label>Başlık</label><input id="ed-title" value="${esc(item.title)}" /></div>
            <div class="form-group"><label>Web Adresi (URL)</label><input id="ed-url" value="${esc(item.url || '')}" placeholder="https://..." /></div>
            <div class="form-group"><label>Kullanıcı Adı / E-posta</label><input id="ed-user" value="${esc(item.username || '')}" /></div>
            <div class="form-group">
              <label>Parola</label>
              <div class="input-row">
                <input id="ed-pass" value="${esc(item.password || '')}" />
                <button class="btn btn-sm" id="ed-gen">🎲 Güçlü Üret</button>
              </div>
            </div>
            <div class="form-group"><label>2FA TOTP Gizli Anahtarı (Base32 - İsteğe Bağlı)</label><input id="ed-totp" value="${esc(item.totpSecret || '')}" placeholder="Örn: JBSWY3DPEHPK3PXP" /></div>
            <div class="form-group"><label>Notlar</label><textarea id="ed-notes" rows="3">${esc(item.notes || '')}</textarea></div>
            <div style="display:flex;gap:8px;justify-content:flex-end">
              <button class="btn" id="ed-cancel">İptal</button>
              <button class="btn btn-primary" id="ed-save">💾 Kaydet</button>
            </div>
          </div>`;

        detailEl.querySelector('#ed-gen').onclick = () => {
          detailEl.querySelector('#ed-pass').value = generateStrongPassword();
        };
        detailEl.querySelector('#ed-cancel').onclick = () => renderDetail(false);
        detailEl.querySelector('#ed-save').onclick = async () => {
          const updated = {
            ...item,
            title: detailEl.querySelector('#ed-title').value.trim() || 'Adsız Kayıt',
            url: detailEl.querySelector('#ed-url').value.trim(),
            username: detailEl.querySelector('#ed-user').value.trim(),
            password: detailEl.querySelector('#ed-pass').value,
            totpSecret: detailEl.querySelector('#ed-totp').value.trim(),
            notes: detailEl.querySelector('#ed-notes').value,
            updatedAt: new Date().toISOString()
          };
          const next = items.map((x) => (x.id === item.id ? updated : x));
          await State.saveSection('passwords', next);
          renderList();
          renderDetail(false);
          window.KasaOS.showToast('Şifre kaydı güncellendi.', 'success');
        };
        return;
      }

      detailEl.innerHTML = `
        <div class="card-box" style="display:flex;flex-direction:column;gap:14px">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <h2>${esc(item.title)}</h2>
              ${item.url ? `<div style="font-size:12px;color:var(--info)">${esc(item.url)}</div>` : ''}
            </div>
            <div style="display:flex;gap:6px">
              ${item.url ? `<button class="btn btn-sm" id="pv-open-br">🌐 Tarayıcıda Aç</button>` : ''}
              <button class="btn btn-sm" id="pv-edit">✏️ Düzenle</button>
              <button class="btn btn-danger btn-sm" id="pv-del">🗑️</button>
            </div>
          </div>

          <div class="form-group">
            <label>Kullanıcı Adı</label>
            <div class="input-row">
              <input readonly value="${esc(item.username || '')}" />
              <button class="btn btn-sm" id="pv-copy-user">📋 Kopyala</button>
            </div>
          </div>

          <div class="form-group">
            <label>Parola</label>
            <div class="input-row">
              <input id="pv-pass-field" type="password" readonly value="${esc(item.password || '')}" />
              <button class="btn btn-sm" id="pv-show-pass">👁️</button>
              <button class="btn btn-primary btn-sm" id="pv-copy-pass">📋 Kopyala (20sn)</button>
            </div>
          </div>

          ${item.totpSecret ? `<div id="pv-totp-live"></div>` : ''}

          ${item.notes ? `<div class="form-group"><label>Notlar</label><div class="card-box" style="background:rgba(15,23,42,0.5);white-space:pre-wrap">${esc(item.notes)}</div></div>` : ''}
        </div>`;

      detailEl.querySelector('#pv-edit').onclick = () => renderDetail(true);
      detailEl.querySelector('#pv-del').onclick = async () => {
        if (!confirm(`"${item.title}" kaydı silinsin mi?`)) return;
        const next = items.filter((x) => x.id !== item.id);
        selectedId = next[0]?.id || null;
        await State.saveSection('passwords', next);
        renderList();
        renderDetail(false);
      };
      detailEl.querySelector('#pv-open-br')?.addEventListener('click', () => {
        window.KasaOS.WindowManager.open('browser', { openUrl: item.url });
      });
      detailEl.querySelector('#pv-copy-user').onclick = () => {
        window.kasaAPI.clipboard.set(item.username || '', 0);
        window.KasaOS.showToast('Kullanıcı adı kopyalandı.', 'info');
      };
      detailEl.querySelector('#pv-show-pass').onclick = () => {
        const f = detailEl.querySelector('#pv-pass-field');
        f.type = f.type === 'password' ? 'text' : 'password';
      };
      detailEl.querySelector('#pv-copy-pass').onclick = () => {
        window.kasaAPI.clipboard.set(item.password || '', 20);
        window.KasaOS.showToast('Parola panoya kopyalandı (20 sn sonra otomatik temizlenir).', 'success');
      };

      if (item.totpSecret) refreshTotpDisplay();
    }

    container.querySelector('#pv-add').onclick = async () => {
      const id = 'pw-' + Date.now();
      const entry = {
        id,
        title: 'Yeni Hesap',
        url: '',
        username: '',
        password: generateStrongPassword(),
        totpSecret: '',
        notes: '',
        updatedAt: new Date().toISOString()
      };
      const next = [entry, ...(State.vault.passwords || [])];
      await State.saveSection('passwords', next);
      selectedId = id;
      renderList();
      renderDetail(true);
    };

    function parseCsvLine(line) {
      const out = [];
      let cur = '', inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = !inQ;
        } else if (ch === ',' && !inQ) {
          out.push(cur); cur = '';
        } else cur += ch;
      }
      out.push(cur);
      return out;
    }

    container.querySelector('#pv-csv-in').onchange = (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = async () => {
        const lines = String(reader.result || '').split(/\r?\n/).filter((l) => l.trim());
        if (lines.length < 2) return window.KasaOS.showToast('CSV dosyası boş veya geçersiz.', 'warning');
        const cols = parseCsvLine(lines[0]).map((c) => c.trim().toLowerCase());
        const iName = cols.findIndex((c) => c === 'name' || c === 'title' || c.includes('site'));
        const iUrl = cols.findIndex((c) => c === 'url' || c.includes('uri'));
        const iUser = cols.findIndex((c) => c.includes('user') || c.includes('login'));
        const iPass = cols.findIndex((c) => c.includes('pass'));
        const imported = [];
        for (let r = 1; r < lines.length; r++) {
          const vals = parseCsvLine(lines[r]);
          const pw = iPass >= 0 ? (vals[iPass] || '') : '';
          const url = iUrl >= 0 ? (vals[iUrl] || '') : '';
          const title = (iName >= 0 && vals[iName]) ? vals[iName] : (url ? url.replace(/^https?:\/\//, '').split('/')[0] : `Kayıt ${r}`);
          const username = iUser >= 0 ? (vals[iUser] || '') : '';
          if (!pw && !username) continue;
          imported.push({
            id: 'pw-' + Date.now() + '-' + r,
            title, url, username, password: pw, totpSecret: '', notes: 'CSV içe aktarıldı',
            updatedAt: new Date().toISOString()
          });
        }
        if (imported.length === 0) return window.KasaOS.showToast('Aktarılacak geçerli parola bulunamadı.', 'warning');
        const next = [...imported, ...(State.vault.passwords || [])];
        await State.saveSection('passwords', next);
        selectedId = imported[0].id;
        renderList();
        renderDetail(false);
        window.KasaOS.showToast(`${imported.length} parola şifreli kasaya aktarıldı!`, 'success');
      };
      reader.readAsText(f, 'utf-8');
      e.target.value = '';
    };

    container.querySelector('#pv-health').onclick = () => {
      const items = State.vault.passwords || [];
      const weak = items.filter((p) => !p.password || p.password.length < 10);
      const map = new Map();
      for (const p of items) {
        if (!p.password) continue;
        map.set(p.password, (map.get(p.password) || 0) + 1);
      }
      const reused = items.filter((p) => p.password && map.get(p.password) > 1);
      const with2fa = items.filter((p) => Boolean(p.totpSecret)).length;
      detailEl.innerHTML = `
        <div class="card-box" style="display:flex;flex-direction:column;gap:12px">
          <h3>🛡️ Parola Sağlık & Güvenlik Raporu</h3>
          <div class="grid-3">
            <div class="card-box"><strong>Toplam Kayıt</strong><div style="font-size:22px;margin-top:4px">${items.length}</div></div>
            <div class="card-box" style="border-color:${weak.length ? 'var(--danger)' : 'var(--accent)'}"><strong>Zayıf (&lt;10 krk)</strong><div style="font-size:22px;margin-top:4px;color:${weak.length ? '#fca5a5' : '#6ee7b7'}">${weak.length}</div></div>
            <div class="card-box" style="border-color:${reused.length ? '#f59e0b' : 'var(--accent)'}"><strong>Tekrar Kullanılan</strong><div style="font-size:22px;margin-top:4px;color:${reused.length ? '#fcd34d' : '#6ee7b7'}">${reused.length}</div></div>
          </div>
          <div style="font-size:12.5px;color:var(--text-secondary)">2FA (TOTP) korumalı hesap sayısı: <strong>${with2fa} / ${items.length}</strong></div>
          ${weak.length ? `<div><strong>Zayıf Parolalar:</strong> ${weak.map((x) => esc(x.title)).join(', ')}</div>` : ''}
          ${reused.length ? `<div><strong>Aynı Parolayı Paylaşanlar:</strong> ${reused.map((x) => esc(x.title)).join(', ')}</div>` : ''}
        </div>`;
    };

    searchEl.addEventListener('input', renderList);
    totpTimer = setInterval(refreshTotpDisplay, 1000);
    win.onDestroy = () => clearInterval(totpTimer);

    selectedId = State.vault.passwords?.[0]?.id || null;
    renderList();
    renderDetail(false);
  });
})();
