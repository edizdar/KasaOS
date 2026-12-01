(function () {
  window.KasaOS.registerAppRenderer('browser', (container, win, initArgs = {}) => {
    const esc = window.KasaOS.escapeHtml;
    const State = window.KasaOS.State;
    const partition = State.browserPartition;

    let bState = JSON.parse(JSON.stringify(State.vault.browser || {
      adBlockEnabled: true,
      searchEngine: 'https://www.google.com/search?q=',
      bookmarks: [],
      history: [],
      tabs: [{ id: 'tab-home', title: 'Yeni Sekme', url: 'kasa://home' }],
      activeTabId: 'tab-home'
    }));

    if (!Array.isArray(bState.tabs) || bState.tabs.length === 0) {
      bState.tabs = [{ id: 'tab-home', title: 'Yeni Sekme', url: 'kasa://home' }];
      bState.activeTabId = 'tab-home';
    }

    const webviews = new Map(); // tabId -> <webview>

    function persistBrowserState() {
      const clean = JSON.parse(JSON.stringify(bState));
      clean.tabs = (clean.tabs || []).filter((t) => !t.incognito);
      if (clean.tabs.length === 0) clean.tabs = [{ id: 'tab-home', title: 'Yeni Sekme', url: 'kasa://home' }];
      State.saveSection('browser', clean).catch(() => {});
    }

    function normalizeUrl(raw) {
      const s = String(raw || '').trim();
      if (!s || s === 'kasa://home') return 'kasa://home';
      if (/^https?:\/\//i.test(s) || /^kasa:\/\//i.test(s)) return s;
      if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(s)) return 'https://' + s;
      return (bState.searchEngine || 'https://www.google.com/search?q=') + encodeURIComponent(s);
    }

    function activeTab() {
      return bState.tabs.find((t) => t.id === bState.activeTabId) || bState.tabs[0];
    }

    container.innerHTML = `
      <div class="app-root">
        <div class="browser-tabs" id="br-tabs"></div>
        <div class="app-toolbar" style="padding:6px 10px">
          <button class="btn btn-sm" id="br-back" title="Geri">◀</button>
          <button class="btn btn-sm" id="br-fwd" title="İleri">▶</button>
          <button class="btn btn-sm" id="br-reload" title="Yenile">↻</button>
          <button class="btn btn-sm" id="br-home" title="Ana Sayfa">🏠</button>
          <input type="text" id="br-url" style="flex:1" placeholder="Web adresi girin veya Google'da arayın..." />
          <button class="btn btn-sm" id="br-passfill" title="Bu site için kayıtlı şifreleri göster">🔑</button>
          <button class="btn btn-sm" id="br-bm-toggle" title="Yer İmlerine Ekle">⭐</button>
          <button class="btn btn-sm" id="br-adblock" title="Reklam & İzleyici Engelleyici">🛡️</button>
          <button class="btn btn-sm" id="br-history-btn" title="Geçmiş">🕒</button>
          <button class="btn btn-sm" id="br-devtools" title="Geliştirici Araçları">🛠️</button>
          <button class="btn btn-primary btn-sm" id="br-save-sess" title="Oturum & Çerezleri Kasaya Şifrele">💾 Oturumu Kaydet</button>
        </div>
        <div class="browser-bookmarks-bar" id="br-bm-bar"></div>
        <div class="browser-viewport" id="br-viewport">
          <div class="browser-home hidden" id="br-home-view"></div>
        </div>
      </div>
    `;

    const tabsEl = container.querySelector('#br-tabs');
    const urlInput = container.querySelector('#br-url');
    const bmBar = container.querySelector('#br-bm-bar');
    const viewport = container.querySelector('#br-viewport');
    const homeView = container.querySelector('#br-home-view');
    const adblockBtn = container.querySelector('#br-adblock');

    container.querySelector('#br-passfill').onclick = () => {
      const cur = activeTab();
      let host = '';
      try { host = new URL(cur.url).hostname.replace(/^www\./, '').toLowerCase(); } catch {}
      const list = (State.vault.passwords || []).filter((p) => {
        if (!host) return true;
        return (p.url || '').toLowerCase().includes(host) || (p.title || '').toLowerCase().includes(host.split('.')[0]);
      });
      if (list.length === 0) {
        window.KasaOS.showToast(host ? `${host} için kayıtlı şifre yok.` : 'Şifre kasası boş.', 'info');
        return;
      }
      const pick = list[0];
      window.kasaAPI.clipboard.set(pick.password || '', 20);
      window.KasaOS.showToast(`🔑 ${pick.title} (${pick.username}) parolası kopyalandı (20 sn sonra silinir).`, 'success');
    };

    const adCountTimer = setInterval(async () => {
      try {
        const r = await window.kasaAPI.browser.getBlockedCount();
        if (bState.adBlockEnabled && r && r.count > 0) {
          adblockBtn.textContent = `🛡️ Engellenen: ${r.count}`;
        }
      } catch {}
    }, 4000);
    const prevDestroy = win.onDestroy;
    win.onDestroy = () => { clearInterval(adCountTimer); if (prevDestroy) prevDestroy(); };

    function updateAdblockBtn() {
      adblockBtn.style.background = bState.adBlockEnabled ? 'var(--accent-soft)' : '';
      adblockBtn.style.borderColor = bState.adBlockEnabled ? 'var(--accent)' : '';
      adblockBtn.textContent = bState.adBlockEnabled ? '🛡️ Reklam Engelleme: AÇIK' : '🛡️ Engelleme: KAPALI';
    }

    function renderBookmarksBar() {
      bmBar.innerHTML = '';
      for (const bm of bState.bookmarks || []) {
        const chip = document.createElement('button');
        chip.className = 'bm-chip';
        chip.textContent = `⭐ ${bm.title}`;
        chip.title = bm.url;
        chip.onclick = () => navigateActive(bm.url);
        chip.oncontextmenu = (e) => {
          e.preventDefault();
          if (confirm(`"${bm.title}" yer imi silinsin mi?`)) {
            bState.bookmarks = bState.bookmarks.filter((x) => x.id !== bm.id);
            persistBrowserState();
            renderBookmarksBar();
          }
        };
        bmBar.appendChild(chip);
      }
    }

    function renderHomeView() {
      homeView.innerHTML = `
        <div style="font-size:38px;margin-bottom:6px">🌐</div>
        <h2 style="font-size:24px">KasaOS Güvenli Tarayıcı</h2>
        <p style="color:var(--text-secondary);margin-top:4px;font-size:13px">
          Tüm çerezleriniz ve açık oturumlarınız kasada AES-256-GCM ile şifrelenerek saklanır.
        </p>
        <div style="display:flex;gap:8px;width:100%;max-width:540px;margin-top:20px">
          <input type="text" id="br-home-search" style="flex:1;padding:11px 14px;font-size:14px" placeholder="Google'da ara veya URL yaz..." />
          <button class="btn btn-primary" id="br-home-go">Git</button>
        </div>
        <div class="speed-dial-grid">
          ${(bState.bookmarks || [])
            .map(
              (bm) => `
            <div class="speed-dial-card" data-url="${esc(bm.url)}">
              <div style="font-size:24px;margin-bottom:6px">🔗</div>
              <div style="font-weight:600;font-size:13px">${esc(bm.title)}</div>
              <div style="font-size:11px;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis">${esc(bm.url.replace(/^https?:\/\//, ''))}</div>
            </div>`
            )
            .join('')}
        </div>
      `;
      const hs = homeView.querySelector('#br-home-search');
      const go = () => navigateActive(hs.value);
      homeView.querySelector('#br-home-go').onclick = go;
      hs.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      homeView.querySelectorAll('.speed-dial-card').forEach((card) => {
        card.onclick = () => navigateActive(card.dataset.url);
      });
    }

    function ensureWebview(tab) {
      if (tab.url === 'kasa://home') return null;
      if (webviews.has(tab.id)) return webviews.get(tab.id);

      const wv = document.createElement('webview');
      wv.className = 'browser-webview hidden';
      wv.setAttribute('partition', tab.incognito ? `temp-kasa-ghost-${tab.id}` : partition);
      wv.setAttribute('allowpopups', '');
      wv.src = tab.url;

      wv.addEventListener('page-title-updated', (e) => {
        tab.title = e.title || tab.url;
        renderTabs();
        if (bState.activeTabId === tab.id) win.setTitle(`Tarayıcı — ${tab.title}`);
        persistBrowserState();
      });

      wv.addEventListener('did-navigate', (e) => {
        tab.url = e.url;
        if (bState.activeTabId === tab.id) urlInput.value = e.url;
        bState.history = [{ title: tab.title || e.url, url: e.url, time: new Date().toISOString() }, ...(bState.history || [])].slice(0, 150);
        persistBrowserState();
      });

      wv.addEventListener('did-navigate-in-page', (e) => {
        if (e.isMainFrame) {
          tab.url = e.url;
          if (bState.activeTabId === tab.id) urlInput.value = e.url;
          persistBrowserState();
        }
      });

      viewport.appendChild(wv);
      webviews.set(tab.id, wv);
      return wv;
    }

    function syncViewport() {
      const cur = activeTab();
      for (const [id, wv] of webviews.entries()) {
        wv.classList.toggle('hidden', id !== cur.id || cur.url === 'kasa://home');
      }
      if (cur.url === 'kasa://home') {
        homeView.classList.remove('hidden');
        urlInput.value = '';
        win.setTitle('Güvenli Tarayıcı');
        renderHomeView();
      } else {
        homeView.classList.add('hidden');
        const wv = ensureWebview(cur);
        if (wv) wv.classList.remove('hidden');
        urlInput.value = cur.url;
        win.setTitle(`Tarayıcı — ${cur.title || cur.url}`);
      }
    }

    function renderTabs() {
      tabsEl.innerHTML = '';
      for (const tab of bState.tabs) {
        const el = document.createElement('div');
        el.className = `browser-tab${tab.id === bState.activeTabId ? ' active' : ''}`;
        el.innerHTML = `
          <span class="browser-tab-title">${esc(tab.title || 'Sekme')}</span>
          <button class="btn-close-tab" style="font-size:11px;opacity:0.7" title="Sekmeyi Kapat">✕</button>
        `;
        el.onclick = (e) => {
          if (e.target.closest('.btn-close-tab')) return;
          bState.activeTabId = tab.id;
          renderTabs();
          syncViewport();
          persistBrowserState();
        };
        el.querySelector('.btn-close-tab').onclick = (e) => {
          e.stopPropagation();
          closeTab(tab.id);
        };
        tabsEl.appendChild(el);
      }
      const addBtn = document.createElement('button');
      addBtn.className = 'btn btn-sm';
      addBtn.textContent = '+';
      addBtn.title = 'Yeni Sekme';
      addBtn.style.marginBottom = '4px';
      addBtn.onclick = () => openNewTab('kasa://home');
      tabsEl.appendChild(addBtn);

      const ghostBtn = document.createElement('button');
      ghostBtn.className = 'btn btn-sm';
      ghostBtn.textContent = '👻';
      ghostBtn.title = 'Hayalet Sekme (Kapanınca çerez ve geçmiş sıfırlanır)';
      ghostBtn.style.marginBottom = '4px';
      ghostBtn.onclick = () => openNewTab('https://duckduckgo.com', true);
      tabsEl.appendChild(ghostBtn);
    }

    function openNewTab(url = 'kasa://home', incognito = false) {
      const normalized = normalizeUrl(url);
      const tab = {
        id: 'tab-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
        title: incognito ? '👻 Hayalet Sekme' : (normalized === 'kasa://home' ? 'Yeni Sekme' : normalized),
        url: normalized,
        incognito
      };
      bState.tabs.push(tab);
      bState.activeTabId = tab.id;
      renderTabs();
      syncViewport();
      if (!incognito) persistBrowserState();
    }

    function closeTab(tabId) {
      const wv = webviews.get(tabId);
      if (wv) {
        wv.remove();
        webviews.delete(tabId);
      }
      bState.tabs = bState.tabs.filter((t) => t.id !== tabId);
      if (bState.tabs.length === 0) {
        bState.tabs.push({ id: 'tab-' + Date.now(), title: 'Yeni Sekme', url: 'kasa://home' });
      }
      if (!bState.tabs.some((t) => t.id === bState.activeTabId)) {
        bState.activeTabId = bState.tabs[bState.tabs.length - 1].id;
      }
      renderTabs();
      syncViewport();
      persistBrowserState();
    }

    function navigateActive(raw) {
      const target = normalizeUrl(raw);
      const cur = activeTab();
      cur.url = target;
      if (target === 'kasa://home') {
        cur.title = 'Yeni Sekme';
      } else {
        const wv = ensureWebview(cur);
        if (wv && wv.src !== target) {
          try { wv.loadURL(target); } catch { wv.src = target; }
        }
      }
      renderTabs();
      syncViewport();
      persistBrowserState();
    }

    container.querySelector('#br-back').onclick = () => {
      const wv = webviews.get(bState.activeTabId);
      if (wv && wv.canGoBack()) wv.goBack();
    };
    container.querySelector('#br-fwd').onclick = () => {
      const wv = webviews.get(bState.activeTabId);
      if (wv && wv.canGoForward()) wv.goForward();
    };
    container.querySelector('#br-reload').onclick = () => {
      const wv = webviews.get(bState.activeTabId);
      if (wv) wv.reload();
    };
    container.querySelector('#br-home').onclick = () => navigateActive('kasa://home');
    urlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') navigateActive(urlInput.value);
    });

    container.querySelector('#br-bm-toggle').onclick = () => {
      const cur = activeTab();
      if (!cur.url || cur.url === 'kasa://home') return;
      const exists = (bState.bookmarks || []).some((b) => b.url === cur.url);
      if (exists) {
        bState.bookmarks = bState.bookmarks.filter((b) => b.url !== cur.url);
        window.KasaOS.showToast('Yer imlerinden kaldırıldı.', 'info');
      } else {
        bState.bookmarks.push({ id: 'bm-' + Date.now(), title: cur.title || cur.url, url: cur.url });
        window.KasaOS.showToast('Yer imlerine eklendi.', 'success');
      }
      persistBrowserState();
      renderBookmarksBar();
    };

    adblockBtn.onclick = () => {
      bState.adBlockEnabled = !bState.adBlockEnabled;
      updateAdblockBtn();
      persistBrowserState();
    };

    container.querySelector('#br-devtools').onclick = () => {
      const wv = webviews.get(bState.activeTabId);
      if (wv) wv.openDevTools();
    };

    container.querySelector('#br-save-sess').onclick = () => window.KasaOS.Desktop.saveSessionNow();

    container.querySelector('#br-history-btn').onclick = () => {
      const modal = document.createElement('div');
      modal.style.cssText = 'position:absolute;inset:48px 24px 24px;z-index:50;background:var(--bg-surface-solid);border:1px solid var(--border-strong);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px;';
      modal.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h3>🕒 Tarayıcı Geçmişi (Şifreli)</h3>
          <div style="display:flex;gap:8px">
            <button class="btn btn-danger btn-sm" id="hist-clear">Geçmişi Temizle</button>
            <button class="btn btn-sm" id="hist-close">Kapat</button>
          </div>
        </div>
        <div style="flex:1;overflow-y:auto">
          ${(bState.history || [])
            .map(
              (h) => `
            <div class="sidebar-btn hist-item" data-url="${esc(h.url)}" style="justify-content:space-between">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(h.title || h.url)} <small style="color:var(--text-muted)">(${esc(h.url)})</small></span>
              <span style="font-size:11px;color:var(--text-muted)">${new Date(h.time).toLocaleTimeString('tr-TR')}</span>
            </div>`
            )
            .join('') || '<p style="color:var(--text-secondary)">Geçmiş boş.</p>'}
        </div>
      `;
      viewport.appendChild(modal);
      modal.querySelector('#hist-close').onclick = () => modal.remove();
      modal.querySelector('#hist-clear').onclick = () => {
        bState.history = [];
        persistBrowserState();
        modal.remove();
      };
      modal.querySelectorAll('.hist-item').forEach((it) => {
        it.onclick = () => {
          modal.remove();
          navigateActive(it.dataset.url);
        };
      });
    };

    win.onOpenArgs = (args) => {
      if (args?.openUrl) openNewTab(args.openUrl);
    };

    win.onDestroy = () => {
      for (const wv of webviews.values()) {
        try { wv.remove(); } catch {}
      }
      webviews.clear();
    };

    updateAdblockBtn();
    renderBookmarksBar();
    renderTabs();
    syncViewport();

    if (initArgs?.openUrl) {
      openNewTab(initArgs.openUrl);
    }
  });
})();
