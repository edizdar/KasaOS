window.KasaOS = window.KasaOS || {};

(function () {
  let clockInterval = null;
  let idleTimer = null;
  let telemetryInterval = null;

  function applyThemeAndWallpaper() {
    const v = window.KasaOS.State.vault;
    if (!v) return;
    const s = v.settings || {};
    document.body.className = `theme-${s.theme || 'midnight'}${s.blurEnabled === false ? ' no-blur' : ''}`;
    if (s.accentColor) {
      document.documentElement.style.setProperty('--accent', s.accentColor);
    }
    const shell = document.getElementById('desktop-shell');
    const wpLayer = document.getElementById('desktop-wallpaper-layer');
    shell.dataset.wallpaper = s.wallpaper || 'aurora';
    if (s.customWallpaperFileId) {
      wpLayer.style.backgroundImage = `url("kasa-media://file/${encodeURIComponent(s.customWallpaperFileId)}")`;
    } else {
      wpLayer.style.backgroundImage = '';
    }

    const privBtn = document.getElementById('tb-privacy-btn');
    if (privBtn) {
      privBtn.style.opacity = s.contentProtection !== false ? '1' : '0.45';
      privBtn.title =
        s.contentProtection !== false
          ? 'Ekran Görüntüsü Koruması: AÇIK'
          : 'Ekran Görüntüsü Koruması: KAPALI';
    }
  }

  async function renderDesktopIcons() {
    const grid = document.getElementById('desktop-icons');
    if (!grid || !window.KasaOS.State.vault) return;
    grid.innerHTML = '';

    const esc = window.KasaOS.escapeHtml;
    const addIcon = (glyph, label, onOpen, onCtx = null) => {
      const el = document.createElement('div');
      el.className = 'desktop-icon';
      el.innerHTML = `<div class="desktop-icon-glyph">${glyph}</div><div class="desktop-icon-label">${esc(label)}</div>`;
      el.ondblclick = onOpen;
      el.onclick = () => {
        grid.querySelectorAll('.desktop-icon').forEach((i) => i.classList.remove('selected'));
        el.classList.add('selected');
      };
      if (onCtx) el.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); onCtx(e); };
      grid.appendChild(el);
    };

    // Built-in desktop apps
    for (const app of Object.values(window.KasaOS.Apps)) {
      if (app.desktop) {
        addIcon(app.icon, app.title, () => window.KasaOS.WindowManager.open(app.id));
      }
    }

    // Encrypted /Masaüstü VFS items
    try {
      const dir = await window.kasaAPI.vfs.listDir('desktop');
      for (const node of dir.items || []) {
        addIcon(
          window.KasaOS.getFileIcon(node),
          node.name,
          () => window.KasaOS.openEncryptedNode(node),
          (e) => showNodeContextMenu(e.clientX, e.clientY, node)
        );
      }
    } catch {}
  }

  function showNodeContextMenu(x, y, node) {
    const items = [
      { label: 'Aç', icon: '📂', action: () => window.KasaOS.openEncryptedNode(node) },
      ...(node.type === 'file'
        ? [
            {
              label: 'Windows Uygulaması ile Aç',
              icon: '🪟',
              action: async () => {
                try {
                  const res = await window.kasaAPI.vfs.openWithWindows(node.id);
                  window.KasaOS.showToast(`${res.name} Windows'ta açıldı. Düzenlemeler kasaya geri şifrelenir.`, 'info');
                } catch (err) {
                  window.KasaOS.showToast(err.message, 'error');
                }
              }
            }
          ]
        : []),
      {
        label: 'Yeniden Adlandır',
        icon: '✏️',
        action: async () => {
          const nn = prompt('Yeni ad:', node.name);
          if (nn && nn.trim()) {
            await window.kasaAPI.vfs.rename(node.id, nn.trim());
            renderDesktopIcons();
          }
        }
      },
      {
        label: 'Çöp Kutusuna Taşı',
        icon: '🗑️',
        action: async () => {
          await window.kasaAPI.vfs.delete(node.id, false);
          renderDesktopIcons();
        }
      }
    ];
    showContextMenu(x, y, items);
  }

  function showContextMenu(x, y, items) {
    const menu = document.getElementById('context-menu');
    menu.innerHTML = '';
    for (const item of items) {
      if (item.sep) {
        const sep = document.createElement('div');
        sep.className = 'ctx-sep';
        menu.appendChild(sep);
        continue;
      }
      const btn = document.createElement('button');
      btn.className = 'ctx-item';
      btn.innerHTML = `<span>${item.icon || ''}</span><span>${window.KasaOS.escapeHtml(item.label)}</span>`;
      btn.onclick = () => {
        hidePopups();
        item.action();
      };
      menu.appendChild(btn);
    }
    menu.style.left = `${Math.min(x, window.innerWidth - 230)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - 260)}px`;
    menu.classList.remove('hidden');
  }

  async function renderWidgets() {
    const container = document.getElementById('desktop-widgets');
    const v = window.KasaOS.State.vault;
    if (!container || !v) return;
    const widgetsCfg = v.desktopLayout?.widgets || { clock: true, telemetry: true, sticky: true };
    container.innerHTML = '';

    if (widgetsCfg.clock) {
      const c = document.createElement('div');
      c.className = 'widget-card';
      const now = new Date();
      c.innerHTML = `
        <div id="wg-time" class="widget-clock-time">${now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</div>
        <div id="wg-date" class="widget-clock-date">${now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      `;
      container.appendChild(c);
    }

    if (widgetsCfg.telemetry) {
      const t = document.createElement('div');
      t.className = 'widget-card';
      t.id = 'wg-telemetry-card';
      t.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <span style="font-weight:600;font-size:12.5px">🔐 Kasa & Sistem</span>
          <span class="badge">${window.KasaOS.escapeHtml((v.kdfAlgorithm || 'argon2id').toUpperCase())}</span>
        </div>
        <div id="wg-sys-metrics" style="font-size:12px;color:var(--text-secondary);line-height:1.6">
          Yükleniyor...
        </div>
      `;
      container.appendChild(t);
      refreshWidgetTelemetry();
    }

    if (widgetsCfg.sticky) {
      const note = (v.stickyNotes && v.stickyNotes[0]) || { id: 'default', title: 'Hızlı Not', content: '' };
      const s = document.createElement('div');
      s.className = 'widget-card';
      s.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span style="font-weight:600;font-size:12.5px">📌 Şifreli Hızlı Not</span>
          <span style="font-size:11px;color:var(--text-muted)">AES-256</span>
        </div>
        <textarea id="wg-sticky-input" class="widget-sticky-ta" placeholder="Hızlı şifreli notunuz...">${window.KasaOS.escapeHtml(note.content || '')}</textarea>
      `;
      container.appendChild(s);
      let saveT = null;
      s.querySelector('#wg-sticky-input').addEventListener('input', (e) => {
        clearTimeout(saveT);
        saveT = setTimeout(async () => {
          const notes = window.KasaOS.State.vault.stickyNotes || [note];
          notes[0] = { ...note, content: e.target.value, updatedAt: new Date().toISOString() };
          await window.KasaOS.State.saveSection('stickyNotes', notes);
        }, 500);
      });
    }
  }

  async function refreshWidgetTelemetry() {
    const el = document.getElementById('wg-sys-metrics');
    if (!el || !window.KasaOS.State.vault) return;
    try {
      const st = await window.kasaAPI.system.stats();
      const v = window.KasaOS.State.vault;
      el.innerHTML = `
        CPU: <strong>${st.cpuPercent}%</strong> · RAM: <strong>${st.memPercent}%</strong><br/>
        Kasa: <strong>${window.KasaOS.escapeHtml(v.vaultName)}</strong><br/>
        Şifreli Dosyalar: <strong>${v.fileCount || 0}</strong> · AES-256-GCM
      `;
    } catch {}
  }

  function updateClocks() {
    const now = new Date();
    const t = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    const d = now.toLocaleDateString('tr-TR');
    const tbTime = document.getElementById('tb-time');
    const tbDate = document.getElementById('tb-date');
    if (tbTime) tbTime.textContent = t;
    if (tbDate) tbDate.textContent = d;

    const wgTime = document.getElementById('wg-time');
    const wgDate = document.getElementById('wg-date');
    if (wgTime) wgTime.textContent = t;
    if (wgDate) wgDate.textContent = now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function hidePopups() {
    document.getElementById('start-menu')?.classList.add('hidden');
    document.getElementById('global-search-modal')?.classList.add('hidden');
    document.getElementById('calendar-flyout')?.classList.add('hidden');
    document.getElementById('system-flyout')?.classList.add('hidden');
    document.getElementById('context-menu')?.classList.add('hidden');
  }

  function toggleStartMenu() {
    const menu = document.getElementById('start-menu');
    const wasHidden = menu.classList.contains('hidden');
    hidePopups();
    if (!wasHidden) return;

    const esc = window.KasaOS.escapeHtml;
    const v = window.KasaOS.State.vault;
    const apps = Object.values(window.KasaOS.Apps);

    menu.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div>
          <div style="font-weight:700;font-size:15px">🔐 ${esc(v?.vaultName || 'KasaOS')}</div>
          <div style="font-size:11.5px;color:var(--text-secondary)">${esc(v?.vaultDir || '')}</div>
        </div>
        <span class="badge">${esc((v?.kdfAlgorithm || 'argon2id').toUpperCase())}</span>
      </div>
      <input type="text" id="start-filter-input" placeholder="Uygulama veya kasa dosyası ara..." />
      <div class="start-apps-grid" id="start-apps-grid">
        ${apps
          .map(
            (a) => `
          <button class="start-app-tile" data-appid="${a.id}">
            <span style="font-size:24px">${a.icon}</span>
            <span>${esc(a.title)}</span>
          </button>`
          )
          .join('')}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--border);padding-top:12px">
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm" id="start-save-sess">💾 Oturumu Kaydet</button>
          <button class="btn btn-sm" id="start-open-settings">⚙️ Ayarlar</button>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-danger btn-sm" id="start-lock-btn" title="Oturumu şifreler ve kilit ekranına döner">🔒 Kilitle</button>
          <button class="btn btn-sm" id="start-quit-btn" title="Oturumu şifreler, temizler ve KasaOS'u kapatır">⏻ Çıkış</button>
        </div>
      </div>
    `;

    menu.classList.remove('hidden');
    const inp = document.getElementById('start-filter-input');
    inp.focus();

    const bindTiles = () => {
      menu.querySelectorAll('.start-app-tile').forEach((t) => {
        t.onclick = () => {
          hidePopups();
          window.KasaOS.WindowManager.open(t.dataset.appid);
        };
      });
    };
    bindTiles();

    inp.addEventListener('input', () => {
      const q = inp.value.trim().toLowerCase();
      const grid = document.getElementById('start-apps-grid');
      const filtered = apps.filter((a) => a.title.toLowerCase().includes(q));
      grid.innerHTML = filtered
        .map(
          (a) => `
          <button class="start-app-tile" data-appid="${a.id}">
            <span style="font-size:24px">${a.icon}</span>
            <span>${esc(a.title)}</span>
          </button>`
        )
        .join('');
      bindTiles();
    });

    document.getElementById('start-save-sess').onclick = () => { hidePopups(); saveSessionNow(); };
    document.getElementById('start-open-settings').onclick = () => { hidePopups(); window.KasaOS.WindowManager.open('settings'); };
    document.getElementById('start-lock-btn').onclick = () => { hidePopups(); lockNow(); };
    document.getElementById('start-quit-btn').onclick = () => window.kasaAPI.vault.quit();
  }

  async function openGlobalSearch() {
    const modal = document.getElementById('global-search-modal');
    hidePopups();
    modal.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
        <span>🔍</span>
        <input type="text" id="gs-input" style="flex:1;font-size:15px" placeholder="Dosya, uygulama, şifre, yer imi veya Windows programı ara..." autofocus />
        <button class="btn btn-sm" id="gs-close">ESC</button>
      </div>
      <div id="gs-results" style="max-height:360px;overflow-y:auto;display:flex;flex-direction:column;gap:6px"></div>
    `;
    modal.classList.remove('hidden');
    const inp = document.getElementById('gs-input');
    const resBox = document.getElementById('gs-results');
    document.getElementById('gs-close').onclick = hidePopups;
    inp.focus();

    const runSearch = async () => {
      const q = inp.value.trim().toLowerCase();
      const esc = window.KasaOS.escapeHtml;
      const rows = [];

      // Apps
      for (const app of Object.values(window.KasaOS.Apps)) {
        if (!q || app.title.toLowerCase().includes(q)) {
          rows.push({
            icon: app.icon,
            title: app.title,
            sub: 'KasaOS Uygulaması',
            action: () => window.KasaOS.WindowManager.open(app.id)
          });
        }
      }

      if (q.length >= 1) {
        // Encrypted files
        try {
          const files = await window.kasaAPI.vfs.search(q);
          for (const f of files.slice(0, 12)) {
            rows.push({
              icon: window.KasaOS.getFileIcon(f),
              title: f.name,
              sub: `Şifreli Dosya • ${f.pathText}`,
              action: () => window.KasaOS.openEncryptedNode(f)
            });
          }
        } catch {}

        // Passwords
        for (const p of window.KasaOS.State.vault?.passwords || []) {
          if ((p.title || '').toLowerCase().includes(q) || (p.username || '').toLowerCase().includes(q)) {
            rows.push({
              icon: '🔑',
              title: p.title,
              sub: `Şifre Kasası • ${p.username || ''}`,
              action: () => window.KasaOS.WindowManager.open('passvault')
            });
          }
        }

        // Bookmarks
        for (const bm of window.KasaOS.State.vault?.browser?.bookmarks || []) {
          if ((bm.title || '').toLowerCase().includes(q) || (bm.url || '').toLowerCase().includes(q)) {
            rows.push({
              icon: '🌐',
              title: bm.title,
              sub: bm.url,
              action: () => window.KasaOS.WindowManager.open('browser', { openUrl: bm.url })
            });
          }
        }
      }

      resBox.innerHTML = rows.length
        ? rows
            .slice(0, 24)
            .map(
              (r, idx) => `
          <button class="sidebar-btn gs-row" data-idx="${idx}" style="justify-content:space-between;background:rgba(30,41,59,0.45)">
            <span style="display:flex;align-items:center;gap:10px">
              <span style="font-size:18px">${r.icon}</span>
              <span>
                <div style="font-weight:600;color:var(--text-primary)">${esc(r.title)}</div>
                <div style="font-size:11px;color:var(--text-secondary)">${esc(r.sub)}</div>
              </span>
            </span>
            <span style="font-size:11px;color:var(--text-muted)">Aç →</span>
          </button>`
            )
            .join('')
        : '<div style="color:var(--text-secondary);padding:12px">Eşleşen sonuç bulunamadı.</div>';

      resBox.querySelectorAll('.gs-row').forEach((btn) => {
        btn.onclick = () => {
          const item = rows[Number(btn.dataset.idx)];
          hidePopups();
          if (item) item.action();
        };
      });
    };

    inp.addEventListener('input', runSearch);
    runSearch();
  }

  async function saveSessionNow() {
    const label = document.getElementById('tb-session-label');
    if (label) label.textContent = 'Şifreleniyor...';
    try {
      const res = await window.kasaAPI.browser.saveSession();
      if (label) label.textContent = 'Oturum Kaydedildi';
      window.KasaOS.showToast(
        `Tarayıcı oturumu (${res?.cookieCount || 0} çerez, ${res?.fileCount || 0} profil dosyası) kasaya şifrelendi.`,
        'success'
      );
    } catch (err) {
      if (label) label.textContent = 'Oturum Hatası';
      window.KasaOS.showToast(err.message || 'Oturum kaydedilemedi.', 'error');
    }
  }

  async function lockNow() {
    window.KasaOS.showToast('Oturum şifreleniyor ve kasa kilitleniyor...', 'info', 1800);
    await window.kasaAPI.vault.lock();
  }

  function resetIdleTimer() {
    clearTimeout(idleTimer);
    const mins = Number(window.KasaOS.State.vault?.settings?.autoLockMinutes || 0);
    if (mins > 0 && window.KasaOS.State.vault) {
      idleTimer = setTimeout(() => {
        if (window.KasaOS.State.vault) {
          lockNow();
        }
      }, mins * 60 * 1000);
    }
  }

  function bindGlobalEvents() {
    document.getElementById('btn-start').onclick = (e) => { e.stopPropagation(); toggleStartMenu(); };
    document.getElementById('btn-global-search').onclick = (e) => { e.stopPropagation(); openGlobalSearch(); };
    document.getElementById('tb-session-btn').onclick = () => saveSessionNow();
    document.getElementById('tb-lock-btn').onclick = () => lockNow();
    document.getElementById('tb-clip-btn').onclick = () => window.KasaOS.WindowManager.open('clipboard');
    document.getElementById('tb-sys-btn').onclick = () => window.KasaOS.WindowManager.open('monitor');
    document.getElementById('tb-clock-btn').onclick = () => window.KasaOS.WindowManager.open('calendar');

    document.getElementById('tb-privacy-btn').onclick = async () => {
      const s = { ...(window.KasaOS.State.vault.settings || {}) };
      s.contentProtection = s.contentProtection === false;
      await window.KasaOS.State.saveSection('settings', s);
      applyThemeAndWallpaper();
      window.KasaOS.showToast(
        s.contentProtection ? 'Ekran görüntüsü koruması açıldı.' : 'Ekran görüntüsü koruması kapatıldı.',
        'info'
      );
    };

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#start-menu, #btn-start, #global-search-modal, #btn-global-search, #context-menu')) {
        hidePopups();
      }
    });

    // Desktop right-click context menu
    const stage = document.getElementById('desktop-stage');
    stage.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.desktop-icon, .widget-card, .kasa-window')) return;
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, [
        { label: 'Yeni Şifreli Klasör', icon: '📁', action: async () => {
          const name = prompt('Klasör adı:', 'Yeni Klasör');
          if (name) { await window.kasaAPI.vfs.createFolder('desktop', name); renderDesktopIcons(); }
        }},
        { label: 'Yeni Şifreli Not', icon: '📝', action: async () => {
          const name = prompt('Dosya adı:', 'YeniNot.md');
          if (name) {
            const node = await window.kasaAPI.vfs.createFile('desktop', name, '# Yeni Not\n');
            renderDesktopIcons();
            window.KasaOS.openEncryptedNode(node);
          }
        }},
        { label: 'Windows\'tan Dosya Aktar', icon: '📥', action: async () => {
          const files = await window.kasaAPI.dialog.pickFiles({ title: 'Kasaya Şifrelenecek Dosyaları Seçin', multi: true });
          if (files.length) {
            await window.kasaAPI.vfs.importFiles(files, 'desktop', false);
            renderDesktopIcons();
            window.KasaOS.showToast(`${files.length} dosya şifreli masaüstüne aktarıldı.`, 'success');
          }
        }},
        { sep: true },
        { label: 'Güvenli Tarayıcıyı Aç', icon: '🌐', action: () => window.KasaOS.WindowManager.open('browser') },
        { label: 'Windows Terminali', icon: '💻', action: () => window.KasaOS.WindowManager.open('terminal') },
        { label: 'Masaüstü & Tema Ayarları', icon: '🎨', action: () => window.KasaOS.WindowManager.open('settings') },
        { sep: true },
        { label: 'Kasayı Kilitle (Ctrl+Shift+L)', icon: '🔒', action: () => lockNow() }
      ]);
    });

    // Drag & Drop files from Windows directly onto KasaOS Desktop
    const dropOverlay = document.getElementById('drop-overlay');
    const shell = document.getElementById('desktop-shell');
    let dragCounter = 0;
    shell.addEventListener('dragenter', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter++;
        dropOverlay.classList.remove('hidden');
      }
    });
    shell.addEventListener('dragleave', () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) dropOverlay.classList.add('hidden');
    });
    shell.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    });
    shell.addEventListener('drop', async (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragCounter = 0;
      dropOverlay.classList.add('hidden');
      const paths = Array.from(e.dataTransfer.files)
        .map((f) => window.kasaAPI.vfs.getPathForFile(f))
        .filter(Boolean);
      if (paths.length) {
        const imported = await window.kasaAPI.vfs.importFiles(paths, 'desktop', false);
        renderDesktopIcons();
        window.KasaOS.showToast(`${imported.length} öğe AES-256-GCM ile şifrelenip /Masaüstü dizinine eklendi.`, 'success');
        window.KasaOS.State.emit('vfs:changed');
      }
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      resetIdleTimer();
      if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
        e.preventDefault();
        openGlobalSearch();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        if (window.KasaOS.State.vault) lockNow();
      } else if (e.key === 'Escape') {
        hidePopups();
      } else if (e.altKey && e.key === 'ArrowLeft' && window.KasaOS.State.activeWinId) {
        e.preventDefault();
        window.KasaOS.WindowManager.snap(window.KasaOS.State.activeWinId, 'left');
      } else if (e.altKey && e.key === 'ArrowRight' && window.KasaOS.State.activeWinId) {
        e.preventDefault();
        window.KasaOS.WindowManager.snap(window.KasaOS.State.activeWinId, 'right');
      }
    });

    ['mousemove', 'mousedown', 'touchstart'].forEach((ev) => window.addEventListener(ev, resetIdleTimer, { passive: true }));
  }

  function startDesktopLoops() {
    updateClocks();
    if (!clockInterval) clockInterval = setInterval(updateClocks, 1000);
    if (!telemetryInterval) telemetryInterval = setInterval(refreshWidgetTelemetry, 3500);
    resetIdleTimer();
  }

  function stopDesktopLoops() {
    clearTimeout(idleTimer);
    clearInterval(telemetryInterval);
    telemetryInterval = null;
  }

  window.KasaOS.Desktop = {
    applyThemeAndWallpaper,
    renderDesktopIcons,
    renderWidgets,
    bindGlobalEvents,
    startDesktopLoops,
    stopDesktopLoops,
    saveSessionNow,
    lockNow
  };
})();
