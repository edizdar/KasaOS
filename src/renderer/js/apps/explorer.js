(function () {
  window.KasaOS.registerAppRenderer('explorer', (container, win, initArgs = {}) => {
    const esc = window.KasaOS.escapeHtml;
    let currentFolderId = initArgs.folderId || 'root';
    let viewMode = 'grid';
    let selectedId = null;
    let clipboardNode = null; // { id, mode: 'copy'|'cut' }
    let shredOnImport = false;
    let searchQuery = '';

    const SIDEBAR_FOLDERS = [
      { id: 'root', icon: '🔐', label: 'Kasa Kökü' },
      { id: 'desktop', icon: '🖥️', label: 'Masaüstü' },
      { id: 'documents', icon: '📄', label: 'Belgeler' },
      { id: 'downloads', icon: '⬇️', label: 'İndirilenler' },
      { id: 'pictures', icon: '🖼️', label: 'Resimler' },
      { id: 'videos', icon: '🎬', label: 'Videolar' },
      { id: 'music', icon: '🎵', label: 'Müzik' },
      { id: 'notes', icon: '📝', label: 'Notlar' },
      { id: 'trash', icon: '🗑️', label: 'Çöp Kutusu' }
    ];

    container.innerHTML = `
      <div class="app-root">
        <div class="app-toolbar">
          <button class="btn btn-sm" id="exp-new-folder">📁+ Klasör</button>
          <button class="btn btn-sm" id="exp-new-file">📄+ Dosya</button>
          <button class="btn btn-sm btn-primary" id="exp-import">📥 Windows'tan Aktar</button>
          <label style="display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--text-secondary);cursor:pointer">
            <input type="checkbox" id="exp-shred-chk" /> Orijinali Sil
          </label>
          <input type="text" id="exp-search" style="flex:1;min-width:140px" placeholder="Kasa içinde ara..." />
          <button class="btn btn-sm" id="exp-paste" disabled>📋 Yapıştır</button>
          <button class="btn btn-sm" id="exp-view-toggle">☰ Görünüm</button>
        </div>

        <div id="exp-ext-bar" class="hidden" style="background:rgba(16,185,129,0.12);border-bottom:1px solid rgba(16,185,129,0.3);padding:6px 12px;font-size:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap"></div>

        <div class="app-split">
          <aside class="app-sidebar" id="exp-sidebar"></aside>
          <div class="app-main" id="exp-main" style="display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <div id="exp-breadcrumbs" style="display:flex;align-items:center;gap:6px;font-size:12.5px;flex-wrap:wrap"></div>
              <div id="exp-trash-actions"></div>
            </div>
            <div id="exp-items" style="flex:1;overflow-y:auto"></div>
          </div>
        </div>
      </div>
    `;

    const sidebarEl = container.querySelector('#exp-sidebar');
    const breadcrumbsEl = container.querySelector('#exp-breadcrumbs');
    const itemsEl = container.querySelector('#exp-items');
    const extBar = container.querySelector('#exp-ext-bar');
    const pasteBtn = container.querySelector('#exp-paste');
    const trashActionsEl = container.querySelector('#exp-trash-actions');

    container.querySelector('#exp-shred-chk').onchange = (e) => {
      shredOnImport = e.target.checked;
    };

    async function refreshExtBar() {
      const active = await window.kasaAPI.vfs.listExternal();
      if (!active || active.length === 0) {
        extBar.classList.add('hidden');
        extBar.innerHTML = '';
        return;
      }
      extBar.classList.remove('hidden');
      extBar.innerHTML = `<strong>🪟 Windows'ta Açık Şifreli Dosyalar:</strong>` + active
        .map(
          (a) => `
        <span class="badge" style="gap:6px">
          ${esc(a.name)}
          <button class="btn btn-sm ext-sync" data-tok="${a.token}" style="padding:1px 6px">↻ Senkronize Et</button>
          <button class="btn btn-sm ext-close" data-tok="${a.token}" style="padding:1px 6px">🧹 Kapat & Temizle</button>
        </span>`
        )
        .join('');
      extBar.querySelectorAll('.ext-sync').forEach((b) => {
        b.onclick = async () => {
          await window.kasaAPI.vfs.syncExternal(b.dataset.tok);
          window.KasaOS.showToast('Değişiklikler şifreli kasaya yazıldı.', 'success');
          refresh();
        };
      });
      extBar.querySelectorAll('.ext-close').forEach((b) => {
        b.onclick = async () => {
          await window.kasaAPI.vfs.closeExternal(b.dataset.tok);
          window.KasaOS.showToast('Geçici kopya güvenli şekilde silindi.', 'info');
          refreshExtBar();
          refresh();
        };
      });
    }

    function renderSidebar() {
      sidebarEl.innerHTML = SIDEBAR_FOLDERS.map(
        (f) => `
        <button class="sidebar-btn${currentFolderId === f.id && !searchQuery ? ' active' : ''}" data-fid="${f.id}">
          <span>${f.icon}</span>
          <span>${esc(f.label)}</span>
        </button>`
      ).join('');
      sidebarEl.querySelectorAll('.sidebar-btn').forEach((btn) => {
        btn.onclick = () => {
          searchQuery = '';
          container.querySelector('#exp-search').value = '';
          currentFolderId = btn.dataset.fid;
          selectedId = null;
          refresh();
        };
      });
    }

    function showItemActions(node) {
      if (currentFolderId === 'trash' || node.inTrash) {
        window.KasaOS.WindowManager.focus(win.id);
        return;
      }
      window.KasaOS.openEncryptedNode(node);
    }

    async function handleAction(action, node) {
      try {
        if (action === 'open') showItemActions(node);
        else if (action === 'winopen') {
          const info = await window.kasaAPI.vfs.openWithWindows(node.id);
          window.KasaOS.showToast(`${info.name} Windows uygulamasıyla açıldı.`, 'info');
          refreshExtBar();
        } else if (action === 'export') {
          const dest = await window.kasaAPI.dialog.saveFile({ title: 'Şifresini Çözüp Windows\'a Kaydet', defaultPath: node.name });
          if (dest) {
            await window.kasaAPI.vfs.exportFile(node.id, dest);
            window.KasaOS.showToast('Dosya dışa aktarıldı.', 'success');
          }
        } else if (action === 'rename') {
          const nn = prompt('Yeni ad:', node.name);
          if (nn && nn.trim()) {
            await window.kasaAPI.vfs.rename(node.id, nn.trim());
            refresh();
            window.KasaOS.Desktop.renderDesktopIcons();
          }
        } else if (action === 'copy') {
          clipboardNode = { id: node.id, mode: 'copy' };
          pasteBtn.disabled = false;
        } else if (action === 'cut') {
          clipboardNode = { id: node.id, mode: 'cut' };
          pasteBtn.disabled = false;
        } else if (action === 'delete') {
          await window.kasaAPI.vfs.delete(node.id, currentFolderId === 'trash');
          refresh();
          window.KasaOS.Desktop.renderDesktopIcons();
        } else if (action === 'restore') {
          await window.kasaAPI.vfs.restore(node.id);
          refresh();
          window.KasaOS.Desktop.renderDesktopIcons();
        }
      } catch (err) {
        window.KasaOS.showToast(err.message, 'error');
      }
    }

    async function refresh() {
      renderSidebar();
      pasteBtn.disabled = !clipboardNode || currentFolderId === 'trash';

      let items = [];
      let breadcrumbs = [];

      if (searchQuery) {
        items = await window.kasaAPI.vfs.search(searchQuery);
        breadcrumbs = [{ id: 'root', name: `Arama: "${searchQuery}"` }];
        trashActionsEl.innerHTML = '';
      } else {
        const listing = await window.kasaAPI.vfs.listDir(currentFolderId);
        items = listing.items || [];
        breadcrumbs = listing.breadcrumbs || [];
        trashActionsEl.innerHTML =
          currentFolderId === 'trash' && items.length > 0
            ? `<button class="btn btn-danger btn-sm" id="btn-empty-trash">🔥 Çöp Kutusunu Boşalt</button>`
            : '';
        trashActionsEl.querySelector('#btn-empty-trash')?.addEventListener('click', async () => {
          if (confirm('Çöp kutusundaki tüm dosyalar kalıcı olarak parçalanıp silinsin mi?')) {
            await window.kasaAPI.vfs.emptyTrash();
            refresh();
          }
        });
      }

      breadcrumbsEl.innerHTML = breadcrumbs
        .map(
          (b, i) => `
          ${i > 0 ? '<span style="color:var(--text-muted)">/</span>' : ''}
          <button class="btn btn-sm bc-btn" data-fid="${b.id}" style="padding:3px 8px">${esc(b.name)}</button>`
        )
        .join('');
      breadcrumbsEl.querySelectorAll('.bc-btn').forEach((b) => {
        b.onclick = () => {
          searchQuery = '';
          currentFolderId = b.dataset.fid;
          refresh();
        };
      });

      if (items.length === 0) {
        itemsEl.innerHTML = `<div style="padding:40px;text-align:center;color:var(--text-secondary)">Bu klasör boş. Windows'tan dosya sürükleyip bırakabilir veya "+ Dosya" ekleyebilirsiniz.</div>`;
        return;
      }

      if (viewMode === 'grid') {
        itemsEl.innerHTML = `<div class="explorer-grid">
          ${items
            .map(
              (it) => `
            <div class="explorer-card${selectedId === it.id ? ' selected' : ''}" data-id="${it.id}">
              <div style="font-size:32px">${window.KasaOS.getFileIcon(it)}</div>
              <div style="font-size:12px;word-break:break-word">${esc(it.name)}</div>
              <div style="font-size:10.5px;color:var(--text-muted)">${it.type === 'folder' ? 'Klasör' : window.KasaOS.formatBytes(it.size)}</div>
            </div>`
            )
            .join('')}
        </div>`;
      } else {
        itemsEl.innerHTML = `<table class="data-table">
          <thead><tr><th>Ad</th><th>Boyut</th><th>Değiştirilme</th><th>İşlem</th></tr></thead>
          <tbody>
            ${items
              .map(
                (it) => `
              <tr class="exp-row" data-id="${it.id}">
                <td>${window.KasaOS.getFileIcon(it)} ${esc(it.name)}</td>
                <td>${it.type === 'folder' ? '—' : window.KasaOS.formatBytes(it.size)}</td>
                <td>${new Date(it.updatedAt || it.deletedAt).toLocaleString('tr-TR')}</td>
                <td style="display:flex;gap:4px">
                  ${currentFolderId === 'trash'
                    ? `<button class="btn btn-sm row-act" data-act="restore" data-id="${it.id}">↩️ Geri Al</button>`
                    : `<button class="btn btn-sm row-act" data-act="open" data-id="${it.id}">Aç</button>
                       ${it.type === 'file' ? `<button class="btn btn-sm row-act" data-act="winopen" data-id="${it.id}">🪟</button>` : ''}`}
                  <button class="btn btn-danger btn-sm row-act" data-act="delete" data-id="${it.id}">🗑️</button>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`;
      }

      const byId = new Map(items.map((i) => [i.id, i]));

      itemsEl.querySelectorAll('.explorer-card, .exp-row').forEach((el) => {
        const node = byId.get(el.dataset.id);
        el.onclick = () => {
          selectedId = node.id;
          itemsEl.querySelectorAll('.selected').forEach((s) => s.classList.remove('selected'));
          el.classList.add('selected');
        };
        el.ondblclick = () => handleAction(currentFolderId === 'trash' ? 'restore' : 'open', node);
        el.oncontextmenu = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const acts =
            currentFolderId === 'trash'
              ? [
                  { label: 'Geri Yükle', icon: '↩️', action: () => handleAction('restore', node) },
                  { label: 'Kalıcı Olarak Sil (Parçala)', icon: '🔥', action: () => handleAction('delete', node) }
                ]
              : [
                  { label: 'Aç', icon: '📂', action: () => handleAction('open', node) },
                  ...(node.type === 'file'
                    ? [
                        { label: 'Windows Uygulaması ile Aç', icon: '🪟', action: () => handleAction('winopen', node) },
                        { label: 'Windows\'a Dışa Aktar', icon: '📤', action: () => handleAction('export', node) }
                      ]
                    : []),
                  { sep: true },
                  { label: 'Kopyala', icon: '📄', action: () => handleAction('copy', node) },
                  { label: 'Kes', icon: '✂️', action: () => handleAction('cut', node) },
                  ...(!node.system
                    ? [
                        { label: 'Yeniden Adlandır', icon: '✏️', action: () => handleAction('rename', node) },
                        { label: 'Çöp Kutusuna At', icon: '🗑️', action: () => handleAction('delete', node) }
                      ]
                    : [])
                ];
          // Reuse global context menu via custom event or simple inline menu
          const menu = document.getElementById('context-menu');
          menu.innerHTML = '';
          for (const item of acts) {
            if (item.sep) { const s = document.createElement('div'); s.className = 'ctx-sep'; menu.appendChild(s); continue; }
            const b = document.createElement('button');
            b.className = 'ctx-item';
            b.innerHTML = `<span>${item.icon}</span><span>${esc(item.label)}</span>`;
            b.onclick = () => { menu.classList.add('hidden'); item.action(); };
            menu.appendChild(b);
          }
          menu.style.left = `${Math.min(e.clientX, window.innerWidth - 220)}px`;
          menu.style.top = `${Math.min(e.clientY, window.innerHeight - 260)}px`;
          menu.classList.remove('hidden');
        };
      });

      itemsEl.querySelectorAll('.row-act').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          handleAction(btn.dataset.act, byId.get(btn.dataset.id));
        };
      });
    }

    container.querySelector('#exp-new-folder').onclick = async () => {
      if (currentFolderId === 'trash') return;
      const name = prompt('Yeni klasör adı:', 'Yeni Klasör');
      if (name && name.trim()) {
        await window.kasaAPI.vfs.createFolder(currentFolderId, name.trim());
        refresh();
        if (currentFolderId === 'desktop') window.KasaOS.Desktop.renderDesktopIcons();
      }
    };

    container.querySelector('#exp-new-file').onclick = async () => {
      if (currentFolderId === 'trash') return;
      const name = prompt('Yeni dosya adı:', 'Not.txt');
      if (name && name.trim()) {
        const node = await window.kasaAPI.vfs.createFile(currentFolderId, name.trim(), '');
        refresh();
        window.KasaOS.openEncryptedNode(node);
      }
    };

    container.querySelector('#exp-import').onclick = async () => {
      const target = currentFolderId === 'trash' ? 'documents' : currentFolderId;
      const files = await window.kasaAPI.dialog.pickFiles({ title: 'Kasaya Şifrelenecek Dosyaları Seçin', multi: true });
      if (files.length) {
        await window.kasaAPI.vfs.importFiles(files, target, shredOnImport);
        window.KasaOS.showToast(`${files.length} dosya kasaya şifrelendi.`, 'success');
        refresh();
        window.KasaOS.Desktop.renderDesktopIcons();
      }
    };

    pasteBtn.onclick = async () => {
      if (!clipboardNode || currentFolderId === 'trash') return;
      try {
        if (clipboardNode.mode === 'copy') {
          await window.kasaAPI.vfs.copy(clipboardNode.id, currentFolderId);
        } else {
          await window.kasaAPI.vfs.move(clipboardNode.id, currentFolderId);
          clipboardNode = null;
        }
        refresh();
        window.KasaOS.Desktop.renderDesktopIcons();
      } catch (err) {
        window.KasaOS.showToast(err.message, 'error');
      }
    };

    container.querySelector('#exp-view-toggle').onclick = () => {
      viewMode = viewMode === 'grid' ? 'list' : 'grid';
      refresh();
    };

    container.querySelector('#exp-search').addEventListener('input', (e) => {
      searchQuery = e.target.value.trim();
      refresh();
    });

    // Drop files directly into current folder
    const mainArea = container.querySelector('#exp-main');
    mainArea.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); e.stopPropagation(); }
    });
    mainArea.addEventListener('drop', async (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      e.stopPropagation();
      const target = currentFolderId === 'trash' ? 'documents' : currentFolderId;
      const paths = Array.from(e.dataTransfer.files).map((f) => window.kasaAPI.vfs.getPathForFile(f)).filter(Boolean);
      if (paths.length) {
        await window.kasaAPI.vfs.importFiles(paths, target, shredOnImport);
        window.KasaOS.showToast(`${paths.length} dosya şifrelendi.`, 'success');
        refresh();
        window.KasaOS.Desktop.renderDesktopIcons();
      }
    });

    const unsub = window.KasaOS.State.on('vfs:changed', () => refresh());
    win.onDestroy = () => unsub();

    refresh();
    refreshExtBar();
  });
})();
